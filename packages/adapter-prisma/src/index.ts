import {
  type CommentAttachment,
  type CommentCreateInput,
  type CommentCreateOutcome,
  type CommentRecord,
  clampPagination,
  type FeedbackCreateInput,
  type FeedbackPage,
  type FeedbackQuery,
  type FeedbackRecord,
  type FeedbackStatus,
  type FeedbackType,
  type FeedbackUpdateInput,
  hasOwn,
  isStoreDuplicate,
  isStoreNotFound,
  isUnreachableOffset,
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  MAX_COMMENTS_PER_FEEDBACK,
  SCREENSHOT_DELETE_CONCURRENCY,
  type ScreenshotStorage,
  SitepingConfigError,
  type SitepingLogger,
  type SitepingStore,
  type SitepingWarnLogger,
  StoreDuplicateError,
  StoreLimitError,
  StoreNotFoundError,
  StorePersistenceError,
  StoreValueTooLongError,
  screenshotMimeType,
  settleWithConcurrencyLimit,
  toStorableText,
  toStorableValue,
  warnSafely,
} from "@siteping/core";
import {
  createSitepingHandler as createServerHandler,
  type SitepingAccessHandlerOptions,
  type SitepingApiKeyHandlerOptions,
  type SitepingHandler,
  type SitepingPrincipal,
} from "@siteping/server";

export type {
  CommentCreateInput,
  CommentCreateOutcome,
  CommentPayload,
  FeedbackCreateInput,
  FeedbackPayload,
  FeedbackRecord,
  ScreenshotStorage,
  SitepingStore,
  SitepingWarnLogger,
} from "@siteping/core";
export {
  flattenAnnotation,
  isStoreDuplicate,
  isStoreLimit,
  isStoreNotFound,
  isStorePersistence,
  isStoreValueTooLong,
  StoreDuplicateError,
  StoreLimitError,
  StoreNotFoundError,
  StorePersistenceError,
  StoreValueTooLongError,
} from "@siteping/core";
// The server's option and request types, so a strict linker (pnpm, Bun's isolated
// installs) never needs @siteping/server as a direct dependency to type them.
export type {
  DiscordWebhookPayload,
  FeedbackDeleteInput,
  FeedbackPatchInput,
  GenericWebhookCommentPayload,
  GenericWebhookDeletionPayload,
  GenericWebhookEventMap,
  GenericWebhookPayload,
  GetQueryInput,
  SitepingAccessControl,
  SitepingAction,
  SitepingAuthorizationContext,
  SitepingConfigErrorCode,
  SitepingCreatedComment,
  SitepingDeletionTarget,
  SitepingHandler,
  SitepingHandlerBaseOptions,
  SitepingHttpMethod,
  SitepingLifecycleHooks,
  SitepingLogger,
  SitepingPrincipal,
  SitepingProjectContext,
  SitepingRequestContext,
  SlackWebhookPayload,
  WebhookConfig,
  WebhookDeliveryInfo,
  WebhookEvent,
  WebhookPayloadMap,
  WebhookType,
} from "@siteping/server";
export { dispatchWebhook, dispatchWebhooks, isSitepingConfigError, WEBHOOK_EVENTS } from "@siteping/server";

// ---------------------------------------------------------------------------
// Minimal PrismaClient shape expected by this adapter
// ---------------------------------------------------------------------------

/**
 * Structural type for a Prisma model delegate (`prisma.sitepingFeedback`).
 *
 * Arguments are kept `unknown` so any Prisma version's generated client
 * satisfies the constraint; the adapter assembles type-safe payloads
 * internally before forwarding them.
 *
 * Members use **method syntax** (`create(args)`) rather than function-property
 * syntax (`create: (args) => ...`) on purpose: under `strictFunctionTypes`,
 * function-property parameters are checked *contravariantly*, so a real
 * generated delegate — whose `create(args: SpecificArgs)` takes a type narrower
 * than `unknown` — would fail to assign to `PrismaModelDelegate`. Method
 * signatures are checked *bivariantly* on parameters, which is exactly what we
 * want for structurally matching a third-party generated client (#99).
 */
export interface PrismaModelDelegate {
  create(args: unknown): Promise<unknown>;
  findMany(args: unknown): Promise<unknown[]>;
  findUnique(args: unknown): Promise<unknown>;
  update(args: unknown): Promise<unknown>;
  delete(args: unknown): Promise<unknown>;
  deleteMany(args: unknown): Promise<unknown>;
  count(args: unknown): Promise<number>;
}

/**
 * Compile-time regression guard for #99 — intentionally in `src/` because the
 * package's `check` script (`tsc --noEmit`) only type-checks `src/`, and
 * vitest transpiles tests without type-checking.
 *
 * `GeneratedDelegateProbe` mirrors a real generated client: every method
 * declares args NARROWER than `unknown`. With method syntax the conditional
 * below resolves to `true`; if `PrismaModelDelegate` ever regresses to
 * function-property syntax (contravariant under `strictFunctionTypes`), it
 * resolves to `false` and the `AssertTrue` constraint fails the build.
 */
type AssertTrue<T extends true> = T;
interface GeneratedDelegateProbe {
  create(args: { data: unknown; include?: unknown }): Promise<{ id: string }>;
  findMany(args: { where?: unknown; include?: unknown }): Promise<{ id: string }[]>;
  findUnique(args: { where: unknown }): Promise<{ id: string } | null>;
  update(args: { where: unknown; data: unknown }): Promise<{ id: string }>;
  delete(args: { where: unknown }): Promise<{ id: string }>;
  deleteMany(args: { where?: unknown }): Promise<{ count: number }>;
  count(args: { where?: unknown }): Promise<number>;
}
type _AssertDelegateBivariance = AssertTrue<GeneratedDelegateProbe extends PrismaModelDelegate ? true : false>;

/**
 * Minimal Prisma client shape expected by this adapter.
 * Consumers pass their own `PrismaClient` instance at runtime — this interface
 * defines the subset of methods the adapter actually uses, so it can be
 * referenced in handler option types without importing `@prisma/client`.
 */
export interface SitepingPrismaClient {
  sitepingFeedback: PrismaModelDelegate;
  /**
   * Generated once the schema declares the `SitepingComment` model
   * (`npx @siteping/cli sync`). Optional, so a client generated from an older
   * schema keeps type-checking: `PrismaStore` then has no threads and the
   * handler answers comment writes with 501.
   */
  sitepingComment?: PrismaModelDelegate | undefined;
}

// ---------------------------------------------------------------------------
// PrismaStore — SitepingStore implementation backed by Prisma
// ---------------------------------------------------------------------------

/**
 * Oldest first, `id` breaking `createdAt` ties: SQL returns a relation's rows
 * in no particular order. For annotations that is submission order, which the
 * other stores keep and readers rely on (`annotations[0]` is the primary
 * anchor): the nested create inserts them in array order, and the
 * time-ordered cuids it draws sort the same way.
 */
const OLDEST_FIRST = [{ createdAt: "asc" }, { id: "asc" }] as const;
const INCLUDE_ANNOTATIONS = { annotations: { orderBy: OLDEST_FIRST } } as const;
/** Read shape once the client has the `SitepingComment` model: the thread too, oldest first. */
const INCLUDE_ANNOTATIONS_AND_COMMENTS = {
  annotations: { orderBy: OLDEST_FIRST },
  comments: { orderBy: OLDEST_FIRST },
} as const;

/**
 * Prisma datasource providers whose generated client exposes `mode?: QueryMode`
 * on string filters. Verified against Prisma 6.x by inspecting the generated
 * `StringFilter` type per provider:
 *   - postgresql, mongodb, cockroachdb → emit `mode?: QueryMode`
 *   - mysql, sqlite, sqlserver → no `mode` field; passing it raises
 *     `PrismaClientValidationError: Unknown argument 'mode'` at runtime.
 * `postgres` is kept as a defensive alias in case `_activeProvider` ever
 * surfaces the legacy spelling.
 */
const PROVIDERS_SUPPORTING_INSENSITIVE_MODE: ReadonlySet<string> = new Set([
  "postgresql",
  "postgres",
  "mongodb",
  "cockroachdb",
]);

/** Internal shape used to probe `PrismaClient` for the active provider. */
interface PrismaClientProbe {
  _activeProvider?: unknown;
  _engineConfig?: { activeProvider?: unknown };
  _engine?: { config?: { activeProvider?: unknown } };
}

/**
 * Best-effort detection of the active Prisma provider for a runtime client.
 *
 * The provider is not part of any public API on `PrismaClient`. We probe a
 * few known internal locations across Prisma 5.x and 6.x and fall back to
 * `null` (treated as "unknown — assume default Postgres-style behaviour")
 * when none match.
 */
function detectActiveProvider(prisma: unknown): string | null {
  try {
    const candidate = prisma as PrismaClientProbe | null | undefined;
    const fromActive = candidate?._activeProvider;
    if (typeof fromActive === "string") return fromActive;
    const fromEngineConfig = candidate?._engineConfig?.activeProvider;
    if (typeof fromEngineConfig === "string") return fromEngineConfig;
    const fromEngine = candidate?._engine?.config?.activeProvider;
    if (typeof fromEngine === "string") return fromEngine;
    return null;
  } catch {
    return null;
  }
}

/** Internal shape used to probe `PrismaClient` for its data model. */
interface PrismaDataModelProbe {
  _runtimeDataModel?: { models?: Record<string, { fields?: ReadonlyArray<{ name?: unknown }> } | undefined> };
}

/**
 * Whether the generated client knows `SitepingComment.attachments` — a
 * client generated before `npx @siteping/cli sync` added the column would
 * refuse it. Reads the runtime data model every Prisma 5–7 client carries,
 * which is no public API: `false` when it cannot tell.
 */
function detectCommentAttachments(prisma: unknown): boolean {
  try {
    const fields = (prisma as PrismaDataModelProbe | null | undefined)?._runtimeDataModel?.models?.SitepingComment
      ?.fields;
    return Array.isArray(fields) && fields.some((field) => field?.name === "attachments");
  } catch {
    return false;
  }
}

/** The `url`s of a stored `attachments` JSON value — `[]` for NULL or anything unexpected. */
function attachmentUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => (hasOwn(item, "url") && typeof item.url === "string" ? [item.url] : []));
}

/**
 * Options accepted by `PrismaStore`.
 */
export interface PrismaStoreOptions {
  /**
   * When `true`, the `?search=` filter is built with `mode: "insensitive"`
   * (case-insensitive across all letters, including non-ASCII).
   *
   * When `false`, the filter is built without `mode` — uses each database's
   * default `LIKE` semantics (case-insensitive ASCII on SQLite by default;
   * case-sensitive on PostgreSQL with the standard `LIKE` operator;
   * collation-driven on MySQL and SQL Server).
   *
   * When omitted, the value is auto-detected from the Prisma client's active
   * provider: providers whose generated client exposes `mode?: QueryMode`
   * (`postgresql`, `mongodb`, `cockroachdb`) get `true`; others (`mysql`,
   * `sqlite`, `sqlserver`) get `false`. Unknown / undetectable providers
   * default to `false` — `contains` without `mode` works on every provider;
   * `mode: "insensitive"` throws on MySQL/SQLite/SQL Server, so the safer
   * default is to omit it.
   */
  caseInsensitiveSearch?: boolean;
  /**
   * Optional storage backend for screenshots. Without it, the data URL is
   * persisted inline on `Feedback.screenshotUrl` with a one-time warn.
   */
  screenshotStorage?: ScreenshotStorage | undefined;
  /**
   * Whether replies keep their images (`SitepingStore.commentAttachments`),
   * in the `SitepingComment.attachments` column. When omitted, detected from
   * the generated client: on once it was generated from a schema `npx
   * @siteping/cli sync` gave the column, off otherwise — the store then never
   * reads nor writes it, so an older schema keeps working. Pass `true` when
   * the client hides its data model (some `$extends` wrappers), `false` to
   * turn them off. Images go through `screenshotStorage` like screenshots,
   * inline without one.
   */
  commentAttachments?: boolean | undefined;
  /**
   * Where degraded-but-handled situations are reported — a failed screenshot
   * upload or cleanup, screenshots stored inline. Defaults to `console`; a
   * logger that throws or rejects never fails the store.
   */
  logger?: SitepingWarnLogger | undefined;
}

/** `where` filter shape passed to `findMany` / `count`. Each field maps to a typed Prisma filter. */
interface FeedbackWhereInput {
  projectName: string;
  type?: FeedbackType;
  // Exact match (`status`) or bucket match (`{ in: [...] }` from `statuses`).
  status?: FeedbackStatus | { in: FeedbackStatus[] };
  url?: string;
  urlPattern?: string;
  message?: { contains: string; mode?: "insensitive" };
}

/** PostgreSQL's `program_limit_exceeded`. */
const PROGRAM_LIMIT_EXCEEDED = "54000";

/**
 * The SQLSTATE of a PostgreSQL error Prisma has no code of its own for. A
 * driver adapter (`@prisma/adapter-pg`, Neon) passes it in
 * `meta.driverAdapterError.cause`; the Rust query engine of Prisma 5 and 6
 * raises an unknown request error that names it in its message only.
 */
function postgresSqlState(error: unknown): string | undefined {
  const adapterError =
    hasOwn(error, "meta") && hasOwn(error.meta, "driverAdapterError") && error.meta.driverAdapterError;
  if (hasOwn(adapterError, "cause")) {
    const { cause } = adapterError;
    return hasOwn(cause, "kind") && cause.kind === "postgres" && hasOwn(cause, "originalCode")
      ? String(cause.originalCode)
      : undefined;
  }
  if (!(error instanceof Error) || error.name !== "PrismaClientUnknownRequestError") return undefined;
  return /QueryError\(PostgresError \{ code: "(\w+)"/.exec(error.message)?.[1];
}

/**
 * Translate Prisma's coded errors into the store contract's classes (the
 * handler layer and the dashboard are ORM-agnostic and only know these).
 * Anything else — connection failures, validation errors — passes through.
 */
function toStoreError(error: unknown): unknown {
  if (error instanceof StoreNotFoundError || error instanceof StoreDuplicateError) return error;
  if (isStoreNotFound(error)) return new StoreNotFoundError(undefined, { cause: error });
  if (isStoreDuplicate(error)) return new StoreDuplicateError(undefined, { cause: error });
  // P2000: longer than its column — on a MySQL schema `sync` has not widened
  // yet, a plain `String` is still Prisma's `VARCHAR(191)`.
  if (hasOwn(error, "code") && error.code === "P2000") return new StoreValueTooLongError(undefined, { cause: error });
  // A value past one of PostgreSQL's size limits, which Prisma does not code:
  // the `(projectName, url)` btree index holds 2704 bytes an entry, so a URL
  // of a thousand non-ASCII characters, which the HTTP caps accept, fails the
  // insert. The same payload fails every time, so it is no server error.
  if (postgresSqlState(error) === PROGRAM_LIMIT_EXCEEDED) {
    return new StoreValueTooLongError(undefined, { cause: error });
  }
  return error;
}

/**
 * Most rows one statement of `deleteAllFeedbacks` deletes by id, when it has
 * to: bounds the bound parameters on every database, and the screenshot URLs
 * held between a chunk and their cleanup, however large the project.
 */
const PROJECT_DELETE_CHUNK_SIZE = 500;

/**
 * Whether a persisted `screenshotUrl` points at an object a `ScreenshotStorage`
 * owns — inline `data:` URLs were never uploaded, so there is nothing to delete.
 */
function isStoredScreenshotUrl(url: unknown): url is string {
  return typeof url === "string" && url.length > 0 && !url.startsWith("data:");
}

/**
 * Prisma-backed implementation of `SitepingStore`.
 *
 * Wraps a PrismaClient to satisfy the abstract store interface.
 *
 * Pass `screenshotStorage` to externalise screenshots (S3, R2, B2, …) — the
 * widget's data URL is uploaded and only the returned URL is persisted, so
 * the database stays small. Without `screenshotStorage`, the data URL is
 * persisted inline (logged once on first use as a heads-up). The images of
 * a reply take the same path once the schema has
 * `SitepingComment.attachments` (see `PrismaStoreOptions.commentAttachments`).
 *
 * Text a database may refuse — NUL, an unpaired surrogate — is replaced by
 * U+FFFD in everything the store writes or looks up (`toStorableText`), as
 * PostgreSQL rejects it: such a submission is stored instead of failing, and
 * a lookup holding the same characters finds it.
 */
export class PrismaStore implements SitepingStore {
  /** @internal */
  private prisma: SitepingPrismaClient;
  private readonly screenshotStorage: ScreenshotStorage | undefined;
  private readonly logger: SitepingWarnLogger;
  /** Module-level flag would leak across PrismaStore instances in tests; use per-instance. */
  private inlineFallbackWarned = false;
  /** @internal */
  private caseInsensitiveSearch: boolean;
  /** Read shape of every feedback query — with the thread once the client has the comment model. */
  private readonly include: typeof INCLUDE_ANNOTATIONS | typeof INCLUDE_ANNOTATIONS_AND_COMMENTS;

  /**
   * Add a comment to a feedback's thread — defined only when the client has
   * the `SitepingComment` delegate, unless a subclass defines its own. Without
   * it the store has no threads, and the handler answers comment writes with
   * 501 instead of every post failing with a Prisma error. Declared, not a
   * field: a field would set it on every instance, hiding a subclass's method.
   */
  declare readonly addComment?: (feedbackId: string, data: CommentCreateInput) => Promise<CommentRecord>;
  /**
   * {@link addComment} reporting whether this call inserted the comment —
   * defined under the same condition, unless a subclass overrides
   * `addComment` alone. The `clientId` unique constraint arbitrates races: a
   * concurrent insert that loses reports `created: false`.
   */
  declare readonly addCommentIfAbsent?: (feedbackId: string, data: CommentCreateInput) => Promise<CommentCreateOutcome>;
  /** Delete one comment from a feedback's thread — defined under the same condition as {@link addComment}. */
  declare readonly deleteComment?: (feedbackId: string, commentId: string) => Promise<void>;
  /**
   * Whether replies keep their images — with the comment model, when the
   * client has the `attachments` column (or `PrismaStoreOptions.commentAttachments`
   * says so) and this store's own insert is the write path: a subclass's own
   * `addComment` is not known to keep them.
   */
  readonly commentAttachments: boolean;
  /**
   * Whether the comment model has the `attachments` column — what the
   * deletes read to clean up stored images. Kept apart from
   * `commentAttachments`: an operator who turns new images off still has the
   * old ones deleted with their comments.
   */
  private readonly hasAttachmentsColumn: boolean;

  constructor(prisma: SitepingPrismaClient, options: PrismaStoreOptions = {}) {
    this.prisma = prisma;
    this.screenshotStorage = options.screenshotStorage;
    this.logger = options.logger ?? console;
    const comments = prisma.sitepingComment;
    this.include = comments ? INCLUDE_ANNOTATIONS_AND_COMMENTS : INCLUDE_ANNOTATIONS;
    if (comments) {
      // A subclass that overrides `addComment` alone keeps it as the write
      // path: an `addCommentIfAbsent` derived beside it would bypass it. One
      // that overrides `addCommentIfAbsent` gets an `addComment` built on it.
      const ownWritePath = !this.addComment && !this.addCommentIfAbsent;
      if (!this.addComment) this.addCommentIfAbsent ??= (id, data) => this.insertComment(comments, id, data);
      const addCommentIfAbsent = this.addCommentIfAbsent;
      if (addCommentIfAbsent) this.addComment ??= async (id, data) => (await addCommentIfAbsent(id, data)).comment;
      this.deleteComment ??= (feedbackId, commentId) => this.removeComment(comments, feedbackId, commentId);
      this.hasAttachmentsColumn = options.commentAttachments === true || detectCommentAttachments(prisma);
      this.commentAttachments = ownWritePath && this.hasAttachmentsColumn && options.commentAttachments !== false;
    } else {
      this.hasAttachmentsColumn = false;
      this.commentAttachments = false;
    }
    if (typeof options.caseInsensitiveSearch === "boolean") {
      this.caseInsensitiveSearch = options.caseInsensitiveSearch;
    } else {
      const provider = detectActiveProvider(prisma);
      // When the provider can't be detected, default to `false`: `contains`
      // without `mode` works on every Prisma provider; `mode: "insensitive"`
      // throws on MySQL/SQLite/SQL Server. Trades non-ASCII case-insensitivity
      // on undetectable Postgres clients (rare — _activeProvider is set on
      // every real Prisma 5/6 client) for not crashing on the others.
      this.caseInsensitiveSearch = provider !== null && PROVIDERS_SUPPORTING_INSENSITIVE_MODE.has(provider);
    }
  }

  /**
   * With a `screenshotStorage`, the row is inserted first and the screenshot
   * attached once uploaded: the storage then receives the id the record is
   * stored under (see `ScreenshotStorage.upload`) — the database draws it,
   * so the `id` tie-break of `getFeedbacks` keeps following creation order —
   * and a replay of a stored `clientId`, refused by the insert, uploads
   * nothing. Without one, the data URL is stored inline in the same insert.
   */
  async createFeedback(data: FeedbackCreateInput): Promise<FeedbackRecord> {
    const storable = toStorableValue(data);
    const dataUrl = storable.screenshotDataUrl || null;
    const storage = this.screenshotStorage;
    let record: FeedbackRecord;
    try {
      record = await this.insertFeedback(storable, storage ? null : this.inlineScreenshot(dataUrl));
    } catch (error) {
      throw toStoreError(error);
    }
    if (!storage || !dataUrl) return record;

    const context = { clientId: storable.clientId, feedbackId: record.id };
    const url = await this.uploadScreenshot(storage, dataUrl, context);
    if (url === null) return record;
    try {
      return (await this.prisma.sitepingFeedback.update({
        where: { id: record.id },
        data: { screenshotUrl: url },
        include: this.include,
      })) as FeedbackRecord;
    } catch (error) {
      // As after a failed upload, the feedback stays without its screenshot;
      // the object was uploaded for this row alone, so nothing else loses it.
      warnSafely(
        this.logger,
        "[siteping] PrismaStore: could not attach the uploaded screenshot — feedback saved without it",
        {
          ...context,
          error,
        },
      );
      await this.discardScreenshots([url]);
      return record;
    }
  }

  private async insertFeedback(data: FeedbackCreateInput, screenshotUrl: string | null): Promise<FeedbackRecord> {
    return (await this.prisma.sitepingFeedback.create({
      data: {
        projectName: data.projectName,
        type: data.type,
        message: data.message,
        status: data.status,
        url: data.url,
        urlPattern: data.urlPattern ?? null,
        screenshotUrl,
        // Persisted as JSON when the model has a `screenshotRegion Json?`
        // column — same omit-when-null contract as `diagnostics` below, so
        // hosts that haven't run `npx siteping sync` keep working.
        ...(data.screenshotRegion ? { screenshotRegion: data.screenshotRegion } : {}),
        // Persisted as JSON when the model has a `diagnostics Json?` column.
        // Hosts that haven't run `npx siteping sync` keep their schema as-is
        // and Prisma will throw if we pass an unknown column, so omit the
        // key entirely when diagnostics is null.
        ...(data.diagnostics ? { diagnostics: data.diagnostics } : {}),
        viewport: data.viewport,
        userAgent: data.userAgent,
        authorName: data.authorName,
        authorEmail: data.authorEmail,
        clientId: data.clientId,
        annotations: {
          create: data.annotations.map((ann) => ({
            cssSelector: ann.cssSelector,
            xpath: ann.xpath,
            textSnippet: ann.textSnippet,
            elementTag: ann.elementTag,
            elementId: ann.elementId,
            textPrefix: ann.textPrefix,
            textSuffix: ann.textSuffix,
            fingerprint: ann.fingerprint,
            neighborText: ann.neighborText,
            anchorKey: ann.anchorKey ?? null,
            xPct: ann.xPct,
            yPct: ann.yPct,
            wPct: ann.wPct,
            hPct: ann.hPct,
            scrollX: ann.scrollX,
            scrollY: ann.scrollY,
            viewportW: ann.viewportW,
            viewportH: ann.viewportH,
            devicePixelRatio: ann.devicePixelRatio,
          })),
        },
      },
      include: this.include,
    })) as FeedbackRecord;
  }

  /**
   * The screenshot URL to attach to a stored feedback: the storage's, or
   * `null` when the upload fails — the screenshot is dropped rather than
   * silently inlined, since an inline fallback would bloat the database
   * unnoticed during a multi-minute storage outage. The feedback itself is
   * kept; the warning surfaces the missing screenshot. Operators who prefer
   * inlining on failure can wrap their `upload` and return the data URL: the
   * store treats whatever it returns as final.
   */
  private async uploadScreenshot(
    storage: ScreenshotStorage,
    dataUrl: string,
    context: { clientId: string; feedbackId: string },
  ): Promise<string | null> {
    try {
      const { url } = await storage.upload(dataUrl, {
        feedbackId: context.feedbackId,
        mimeType: screenshotMimeType(dataUrl),
      });
      return url;
    } catch (error) {
      warnSafely(
        this.logger,
        "[siteping] PrismaStore: screenshotStorage.upload failed — feedback saved without a screenshot. Wrap your storage's upload to handle this differently.",
        { ...context, error },
      );
      return null;
    }
  }

  /** The data URL itself, without a storage — with a one-time warning so production operators notice. */
  private inlineScreenshot(dataUrl: string | null): string | null {
    if (dataUrl && !this.inlineFallbackWarned) {
      this.inlineFallbackWarned = true;
      warnSafely(
        this.logger,
        "[siteping] PrismaStore: no `screenshotStorage` configured — base64 data URLs are persisted inline on Feedback.screenshotUrl (and SitepingComment.attachments). Configure a ScreenshotStorage (S3/R2/…) for production.",
        {},
      );
    }
    return dataUrl;
  }

  /**
   * Best-effort cleanup of stored screenshots through `ScreenshotStorage.delete`
   * — the hook the interface documents for feedback deletion. Failures are
   * logged and swallowed: an orphaned object is preferable to a delete that
   * reports failure after the row is already gone. Inline `data:` URLs and
   * stores without a `delete` hook are skipped.
   *
   * Deletes run through a pool of at most {@link SCREENSHOT_DELETE_CONCURRENCY}
   * concurrent calls: a project delete may free thousands of objects, and one
   * socket each at once would exhaust the file descriptors of a serverless
   * function, orphaning most of them.
   */
  private async discardScreenshots(urls: ReadonlyArray<unknown>): Promise<void> {
    const remove = this.screenshotStorage?.delete?.bind(this.screenshotStorage);
    if (!remove) return;
    const stored = urls.filter(isStoredScreenshotUrl);
    if (stored.length === 0) return;

    const results = await settleWithConcurrencyLimit(stored, SCREENSHOT_DELETE_CONCURRENCY, async (url) => remove(url));
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        warnSafely(this.logger, "[siteping] PrismaStore: screenshotStorage.delete failed — object left in place", {
          url: stored[index],
          error: result.reason,
        });
      }
    });
  }

  /**
   * URLs of the stored screenshots in `projectName`, and of its comments'
   * images — only fetched when a `delete` hook can use them.
   */
  private async storedProjectUrls(projectName: string): Promise<string[]> {
    if (!this.screenshotStorage?.delete) return [];
    if (!this.hasAttachmentsColumn) {
      const rows = (await this.prisma.sitepingFeedback.findMany({
        where: { projectName, screenshotUrl: { not: null } },
        select: { screenshotUrl: true },
      })) as ReadonlyArray<{ screenshotUrl: string | null }>;
      return rows.map((row) => row.screenshotUrl).filter(isStoredScreenshotUrl);
    }
    const rows = (await this.prisma.sitepingFeedback.findMany({
      where: { projectName },
      select: { id: true, screenshotUrl: true },
    })) as ReadonlyArray<{ id: string; screenshotUrl: string | null }>;
    const images = await this.storedCommentImageUrls(rows.map((row) => row.id));
    return [...rows.map((row) => row.screenshotUrl).filter(isStoredScreenshotUrl), ...images];
  }

  /**
   * URLs of the uploaded images in the threads of `feedbackIds`, read
   * {@link PROJECT_DELETE_CHUNK_SIZE} feedbacks at a time — only when a
   * `delete` hook can use them. Every comment's `attachments` is read and
   * sifted here: a JSON column filters on NULL only through `Prisma.DbNull`,
   * which this package cannot import.
   */
  private async storedCommentImageUrls(feedbackIds: readonly string[]): Promise<string[]> {
    const comments = this.prisma.sitepingComment;
    if (!comments || !this.hasAttachmentsColumn || !this.screenshotStorage?.delete) return [];
    const urls: string[] = [];
    for (let start = 0; start < feedbackIds.length; start += PROJECT_DELETE_CHUNK_SIZE) {
      const rows = (await comments.findMany({
        where: { feedbackId: { in: feedbackIds.slice(start, start + PROJECT_DELETE_CHUNK_SIZE) } },
        select: { attachments: true },
      })) as ReadonlyArray<{ attachments?: unknown }>;
      for (const row of rows) urls.push(...attachmentUrls(row.attachments).filter(isStoredScreenshotUrl));
    }
    return urls;
  }

  async findByClientId(clientId: string): Promise<FeedbackRecord | null> {
    return (await this.prisma.sitepingFeedback.findUnique({
      where: { clientId: toStorableText(clientId) },
      include: this.include,
    })) as FeedbackRecord | null;
  }

  async getFeedbacks(query: FeedbackQuery): Promise<FeedbackPage> {
    const storable = toStorableValue(query);
    const { projectName, type, status, statuses, search, url, urlPattern } = storable;
    // Same clamp as the in-memory pipeline: the HTTP schema already bounds
    // page/limit, but direct callers reach the store without it.
    const { limit, skip } = clampPagination(storable);

    const where: FeedbackWhereInput = { projectName };
    if (type) where.type = type;
    // Bucket filter (`statuses`) wins over the exact `status` filter; an empty
    // array is treated as absent so no status constraint is applied.
    if (statuses && statuses.length > 0) {
      where.status = { in: [...statuses] };
    } else if (status) {
      where.status = status;
    }
    if (url) where.url = url;
    if (urlPattern) where.urlPattern = urlPattern;
    if (search) {
      where.message = this.caseInsensitiveSearch ? { contains: search, mode: "insensitive" } : { contains: search };
    }

    // A huge `page` from a direct caller yields a `skip` Prisma rejects
    // (non-integer or past 64 bits): answer the empty page the in-memory
    // stores return, with the real total, without issuing `findMany`.
    if (isUnreachableOffset(skip)) {
      return { feedbacks: [], total: await this.prisma.sitepingFeedback.count({ where }) };
    }

    const [feedbacks, total] = await Promise.all([
      this.prisma.sitepingFeedback.findMany({
        where,
        include: this.include,
        // `id` breaks createdAt ties: SQL leaves equal rows unordered, so
        // OFFSET pages could otherwise repeat one row and skip another.
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: limit,
      }),
      this.prisma.sitepingFeedback.count({ where }),
    ]);

    return { feedbacks: feedbacks as FeedbackRecord[], total };
  }

  async updateFeedback(id: string, data: FeedbackUpdateInput): Promise<FeedbackRecord> {
    try {
      return (await this.prisma.sitepingFeedback.update({
        where: { id: toStorableText(id) },
        data: {
          status: data.status,
          resolvedAt: data.resolvedAt,
        },
        include: this.include,
      })) as FeedbackRecord;
    } catch (error) {
      throw toStoreError(error);
    }
  }

  /**
   * Insert a comment. A replayed `clientId` returns the stored comment, looked
   * up first so a replay never runs into the thread cap — nor uploads its
   * images again; a concurrent replay that wins the insert race surfaces as
   * P2002 and is read back the same way. The `connect` turns a missing
   * feedback into Prisma's P2025 on every provider, rather than each
   * database's own foreign-key error. The cap on `client` comments is a count
   * before the insert, so posts racing for the last free slot may overshoot
   * it; a `team` comment skips it.
   *
   * A reply with images (`commentAttachments`) is checked before any upload
   * — its feedback exists, the thread has room — then each image is uploaded
   * and the comment inserted with their URLs. An image that cannot be stored
   * fails the reply whole: never a comment without the images it was sent.
   */
  private async insertComment(
    comments: PrismaModelDelegate,
    submittedFeedbackId: string,
    submitted: CommentCreateInput,
  ): Promise<CommentCreateOutcome> {
    const feedbackId = toStorableText(submittedFeedbackId);
    const data = toStorableValue(submitted);
    const replayed = await this.findComment(comments, data.clientId);
    if (replayed) return { comment: replayed, created: false };
    if (
      data.authorRole === "client" &&
      (await comments.count({ where: { feedbackId, authorRole: "client" } })) >= MAX_COMMENTS_PER_FEEDBACK
    ) {
      throw new StoreLimitError(`A thread holds at most ${MAX_COMMENTS_PER_FEEDBACK} client comments`);
    }

    const images = this.commentAttachments ? (data.attachments ?? []) : [];
    let urls: string[] | null = null;
    if (images.length > 0) {
      await this.admitImages(comments, feedbackId, data);
      urls = await this.storeImages(
        images.map((image) => image.dataUrl),
        feedbackId,
      );
    }

    try {
      const comment = (await comments.create({
        data: {
          feedback: { connect: { id: feedbackId } },
          body: data.body,
          authorName: data.authorName,
          authorEmail: data.authorEmail,
          authorRole: data.authorRole,
          clientId: data.clientId,
          // Only with images: a client generated before the column refuses the key.
          ...(urls && { attachments: urls.map((url): CommentAttachment => ({ url })) }),
        },
      })) as CommentRecord;
      return { comment, created: true };
    } catch (error) {
      // The stored comment of this clientId, if any: a racing post's — or this
      // very insert's, when it committed although the driver reported a
      // failure (a connection dropped after the commit).
      let stored: CommentRecord | null = null;
      try {
        stored = isStoreDuplicate(error) || urls ? await this.findComment(comments, data.clientId) : null;
      } catch (lookupError) {
        // Unknown whether the row exists: keep the uploads — an orphan is
        // acceptable, a stored comment pointing at deleted images is not.
        warnSafely(
          this.logger,
          urls
            ? "[siteping] PrismaStore: comment images kept — the insert's outcome is unknown"
            : "[siteping] PrismaStore: could not read back the comment of a failed insert",
          { clientId: data.clientId, error: lookupError },
        );
        throw toStoreError(error);
      }
      // This attempt's uploads belong to no row — unless the stored comment
      // (this insert's own, or one of a storage that broke URL ownership)
      // references them.
      if (urls) {
        const kept = new Set(attachmentUrls(stored?.attachments));
        await this.discardScreenshots(urls.filter((url) => !kept.has(url)));
      }
      if (stored && isStoreDuplicate(error)) return { comment: stored, created: false };
      throw toStoreError(error);
    }
  }

  /**
   * Refuse a reply with images before anything is uploaded: its feedback
   * must exist, and a `client` one must find the thread holding fewer than
   * {@link MAX_ATTACHED_COMMENTS_PER_FEEDBACK} `client` comments with images
   * — counted here, as a JSON column filters on NULL only through
   * `Prisma.DbNull`. Like the comment cap, racing posts may overshoot it.
   */
  private async admitImages(
    comments: PrismaModelDelegate,
    feedbackId: string,
    data: CommentCreateInput,
  ): Promise<void> {
    const feedback = await this.prisma.sitepingFeedback.findUnique({
      where: { id: feedbackId },
      select: { id: true },
    });
    if (!feedback) throw new StoreNotFoundError();
    if (data.authorRole !== "client") return;
    const thread = (await comments.findMany({
      where: { feedbackId, authorRole: "client" },
      select: { attachments: true },
    })) as ReadonlyArray<{ attachments?: unknown }>;
    if (
      thread.filter((row) => attachmentUrls(row.attachments).length > 0).length >= MAX_ATTACHED_COMMENTS_PER_FEEDBACK
    ) {
      throw new StoreLimitError(
        `A thread holds at most ${MAX_ATTACHED_COMMENTS_PER_FEEDBACK} client comments with attachments`,
        { limit: "attachedComments" },
      );
    }
  }

  /**
   * The URLs to store a reply's images under: uploaded concurrently through
   * the `screenshotStorage`, or the data URLs themselves without one. A failed
   * upload discards the others and throws `StorePersistenceError`.
   */
  private async storeImages(dataUrls: string[], feedbackId: string): Promise<string[]> {
    const storage = this.screenshotStorage;
    if (!storage) {
      this.inlineScreenshot(dataUrls[0] ?? null);
      return dataUrls;
    }
    // Each upload in its own promise: a hook that throws synchronously settles like a rejection.
    const results = await Promise.allSettled(
      dataUrls.map(
        async (dataUrl) => (await storage.upload(dataUrl, { feedbackId, mimeType: screenshotMimeType(dataUrl) })).url,
      ),
    );
    const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    const uploaded = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    if (failure) {
      await this.discardScreenshots(uploaded);
      throw new StorePersistenceError("Could not store a comment image — the comment was not saved", {
        cause: failure.reason,
      });
    }
    return uploaded;
  }

  private async findComment(comments: PrismaModelDelegate, clientId: string): Promise<CommentRecord | null> {
    return (await comments.findUnique({ where: { clientId } })) as CommentRecord | null;
  }

  /**
   * Delete one comment. Both ids go in one `deleteMany`, so a comment of
   * another thread and an unknown one are the same zero-row miss. Its
   * uploaded images are read first and discarded once the row is gone.
   */
  private async removeComment(comments: PrismaModelDelegate, feedbackId: string, commentId: string): Promise<void> {
    const where = { id: toStorableText(commentId), feedbackId: toStorableText(feedbackId) };
    const images =
      this.hasAttachmentsColumn && this.screenshotStorage?.delete
        ? (
            (await comments.findMany({ where, select: { attachments: true } })) as ReadonlyArray<{
              attachments?: unknown;
            }>
          ).flatMap((row) => attachmentUrls(row.attachments))
        : [];
    const { count } = (await comments.deleteMany({ where })) as { count: number };
    if (count === 0) throw new StoreNotFoundError();
    await this.discardScreenshots(images);
  }

  async deleteFeedback(id: string): Promise<void> {
    let deleted: { screenshotUrl?: string | null; comments?: ReadonlyArray<{ attachments?: unknown }> } | null;
    try {
      // Prisma returns the deleted row — the only chance to learn which
      // screenshot object the feedback owned, and the images of its thread.
      const images = this.hasAttachmentsColumn && Boolean(this.screenshotStorage?.delete);
      deleted = (await this.prisma.sitepingFeedback.delete({
        where: { id: toStorableText(id) },
        ...(images && { include: { comments: { select: { attachments: true } } } }),
      })) as typeof deleted;
    } catch (error) {
      throw toStoreError(error);
    }
    await this.discardScreenshots([
      deleted?.screenshotUrl,
      ...(deleted?.comments ?? []).flatMap((comment) => attachmentUrls(comment.attachments)),
    ]);
  }

  /**
   * Delete every feedback of exactly `projectName`, with its stored
   * screenshots and comment images. A `projectName` filter compares with the
   * column's collation, and the one Prisma gives MySQL tables
   * (`utf8mb4_unicode_ci`) ignores case, accents and trailing spaces: `ACME `
   * and `Acmé` would go with `acme`. So the names the filter finds come first; Prisma applies
   * `distinct` in memory, comparing exactly. When the very name is the only
   * one, as always on PostgreSQL and SQLite, the project goes in one atomic
   * `deleteMany`, as it always did. Otherwise only the rows holding the very
   * name are deleted, by id, {@link PROJECT_DELETE_CHUNK_SIZE} at a time: not
   * atomic past one batch, and deleting again removes the rest.
   */
  async deleteAllFeedbacks(projectName: string): Promise<void> {
    const storableName = toStorableText(projectName);
    const names = (await this.prisma.sitepingFeedback.findMany({
      where: { projectName: storableName },
      select: { projectName: true },
      distinct: ["projectName"],
    })) as ReadonlyArray<{ projectName: string }>;
    // Rows first, storage second: a failed storage cleanup leaves orphaned
    // objects (acceptable), the reverse would leave rows pointing at deleted
    // screenshots.
    if (names.every((row) => row.projectName === storableName)) {
      const storedUrls = await this.storedProjectUrls(storableName);
      await this.prisma.sitepingFeedback.deleteMany({ where: { projectName: storableName } });
      await this.discardScreenshots(storedUrls);
      return;
    }
    const screenshots = Boolean(this.screenshotStorage?.delete);
    const rows = (await this.prisma.sitepingFeedback.findMany({
      where: { projectName: storableName },
      select: { id: true, projectName: true, ...(screenshots ? { screenshotUrl: true } : {}) },
    })) as ReadonlyArray<{ id: string; projectName: string; screenshotUrl?: string | null }>;
    const own = rows.filter((row) => row.projectName === storableName);
    for (let start = 0; start < own.length; start += PROJECT_DELETE_CHUNK_SIZE) {
      const chunk = own.slice(start, start + PROJECT_DELETE_CHUNK_SIZE);
      const ids = chunk.map((row) => row.id);
      const images = await this.storedCommentImageUrls(ids);
      await this.prisma.sitepingFeedback.deleteMany({ where: { id: { in: ids } } });
      await this.discardScreenshots([...chunk.map((row) => row.screenshotUrl), ...images]);
    }
  }

  /**
   * Verify that a feedback record with `id` belongs to `projectName`.
   * Returns `true` when the record exists and matches, `false` otherwise.
   */
  async verifyProjectOwnership(id: string, projectName: string): Promise<boolean> {
    const record = (await this.prisma.sitepingFeedback.findUnique({
      where: { id: toStorableText(id) },
      // Only need projectName for the check — not the annotations, nor an
      // inline screenshot data URL or the diagnostics JSON
      select: { projectName: true },
    })) as { projectName: string } | null;
    return record !== null && record.projectName === toStorableText(projectName);
  }
}

// ---------------------------------------------------------------------------
// Handler — @siteping/server behind the Prisma store
// ---------------------------------------------------------------------------

/** The handler's data from your Prisma client, through a built-in `PrismaStore`. */
export interface PrismaHandlerPrismaSource {
  /** Prisma client, wrapped in a `PrismaStore` internally. */
  prisma: SitepingPrismaClient;
  /**
   * Optional storage backend for screenshots. Without one, the data URL is
   * persisted inline on `Feedback.screenshotUrl` with a one-time warn.
   */
  screenshotStorage?: ScreenshotStorage;
  /**
   * Override case-insensitive search behaviour for the built-in `PrismaStore`.
   * See `PrismaStoreOptions.caseInsensitiveSearch` for details on
   * auto-detection and per-provider semantics.
   */
  caseInsensitiveSearch?: boolean;
  /** Pass either `prisma` or `store`, never both. */
  store?: never;
}

/** The handler's data from any store — which owns its screenshot strategy and search semantics. */
export interface PrismaHandlerStoreSource {
  /** Abstract store, used as is. */
  store: SitepingStore;
  /** Pass either `prisma` or `store`, never both. */
  prisma?: never;
  /** `prisma` only: a custom store handles its own screenshots. */
  screenshotStorage?: never;
  /** `prisma` only: a custom store owns its search semantics. */
  caseInsensitiveSearch?: never;
}

/**
 * How the handler reaches its data: a Prisma client XOR any store. Options
 * of the built-in `PrismaStore` exist on the `prisma` side only, so a store
 * passed with them — or with no source at all — is a type error rather than
 * options silently ignored.
 */
export type PrismaHandlerSource = PrismaHandlerPrismaSource | PrismaHandlerStoreSource;

/** Options of `createSitepingHandler` under the `apiKey` policy — every `@siteping/server` option. */
export type HandlerOptions = Omit<SitepingApiKeyHandlerOptions, "store"> & PrismaHandlerSource;

/** Options of `createSitepingHandler` under a custom `access` policy (see `@siteping/server`). */
export type PrismaAccessHandlerOptions<Principal extends SitepingPrincipal> = Omit<
  SitepingAccessHandlerOptions<Principal>,
  "store"
> &
  PrismaHandlerSource;

/** Whether a logger handed to the handler also takes warnings, for the `PrismaStore` it builds. */
function takesWarnings(logger: unknown): logger is SitepingWarnLogger {
  return typeof (logger as Partial<SitepingLogger> | undefined)?.warn === "function";
}

/**
 * Setup hint for Prisma's "table does not exist" error (P2021) — any SitePing
 * table: a client generated after `sync` also reads `SitepingComment`.
 */
function describePrismaError(error: unknown): string | undefined {
  if (hasOwn(error, "code") && error.code === "P2021") {
    return "A SitePing table is missing. Run 'npx prisma db push' (or apply your migrations) to create it.";
  }
  return undefined;
}

/**
 * Create request handlers for the Siteping API endpoint — `@siteping/server`'s
 * `createSitepingHandler` over a Prisma-backed store, with every server option.
 *
 * Takes either a `prisma` client, wrapped in a `PrismaStore`, or any `store` —
 * never both, and never neither (see `PrismaHandlerSource`).
 *
 * **Rate limiting** is not handled by this library. Apply rate limiting at the
 * framework or reverse-proxy level (e.g. Next.js middleware, Nginx, Cloudflare).
 * The POST endpoint in particular should be rate-limited to prevent abuse, since
 * the widget typically calls it from unauthenticated browser contexts.
 *
 * @example Next.js App Router — `app/api/siteping/route.ts`
 * ```ts
 * import { createSitepingHandler } from '@siteping/adapter-prisma'
 * import { prisma } from '@/lib/prisma'
 *
 * export const { GET, POST, PATCH, DELETE, OPTIONS } = createSitepingHandler({ prisma })
 * ```
 *
 * @example With abstract store
 * ```ts
 * import { createSitepingHandler, PrismaStore } from '@siteping/adapter-prisma'
 * import { prisma } from '@/lib/prisma'
 *
 * const store = new PrismaStore(prisma)
 * export const { GET, POST, PATCH, DELETE, OPTIONS } = createSitepingHandler({ store })
 * ```
 */
export function createSitepingHandler<Principal extends SitepingPrincipal>(
  options: PrismaAccessHandlerOptions<Principal>,
): SitepingHandler;
export function createSitepingHandler(options: HandlerOptions): SitepingHandler;
/** Options assembled at runtime, either policy. */
export function createSitepingHandler<Principal extends SitepingPrincipal>(
  options: HandlerOptions | PrismaAccessHandlerOptions<Principal>,
): SitepingHandler;
export function createSitepingHandler<Principal extends SitepingPrincipal>({
  prisma,
  store: providedStore,
  screenshotStorage,
  caseInsensitiveSearch,
  describeError,
  ...serverOptions
}: HandlerOptions | PrismaAccessHandlerOptions<Principal>): SitepingHandler {
  // The types rule out a missing source; a JavaScript caller still gets a
  // clear error rather than a store that fails on the first request. One
  // passing both keeps the historical precedence: `store` wins.
  if (!providedStore && !prisma) {
    throw new SitepingConfigError(
      "CONFIG_STORE_MISSING",
      "[siteping] createSitepingHandler requires either `store` or `prisma`.",
    );
  }

  // Safe: the throw above guarantees at least one is defined
  const { commentAttachments } = serverOptions;
  const store: SitepingStore =
    providedStore ??
    new PrismaStore(prisma as NonNullable<typeof prisma>, {
      screenshotStorage,
      ...(typeof caseInsensitiveSearch === "boolean" ? { caseInsensitiveSearch } : {}),
      // The server's switch for comment images is the built-in store's too:
      // `false` turns them off in both, `true` vouches for the column
      // when the client hides its data model.
      ...(typeof commentAttachments === "boolean" ? { commentAttachments } : {}),
      // The handler's logger reports the store's warnings too, when it takes them (console, winston…).
      ...(takesWarnings(serverOptions.logger) ? { logger: serverOptions.logger } : {}),
    });

  return createServerHandler({
    ...serverOptions,
    store,
    describeError: (error) => describeError?.(error) ?? describePrismaError(error),
  });
}
