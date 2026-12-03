import { type CommentRecord, type FeedbackRecord, UNSTORABLE_CODE_UNITS } from "@siteping/core";
import type { SitepingPrismaClient } from "../src/index.js";

/**
 * In-memory stand-in for the `prisma.sitepingFeedback` and
 * `prisma.sitepingComment` delegates, faithful to the Prisma semantics the
 * adapter relies on: a unique `clientId` (`P2002` on duplicate), `P2025` on
 * update/delete of a missing row and on a `connect` to one, `contains`
 * (case-sensitive, like Postgres `LIKE`), `{ in }` and `{ not }` filters,
 * `orderBy` (one clause or a list), `skip`/`take`, `select`, the comment
 * relation (read only when `include`d, deleted with its feedback like
 * `onDelete: Cascade`), relations read in reverse insertion order unless the
 * `include` orders them, Prisma's rejection of a `skip` outside a signed
 * 64-bit integer, of a NULL filter on a JSON column (real Prisma wants
 * `Prisma.DbNull`, which the adapter cannot import), and of the
 * `SitepingComment.attachments` column on a client generated before it, and
 * PostgreSQL's refusal of text it cannot store. Ids are zero-padded so they sort in creation order, like
 * the roughly time-ordered cuids the schema defaults to. Lets the published
 * conformance suite run against `PrismaStore` without a database.
 */

/** First `skip` past a signed 64-bit integer — Prisma rejects it and above. */
const PRISMA_SKIP_EXCLUSIVE_MAX = 2 ** 63;

type Where = Record<string, unknown>;

interface CreateArgs {
  data: Record<string, unknown> & { annotations?: { create: Record<string, unknown>[] } };
}

type OrderBy = Partial<Record<"createdAt" | "id", "asc" | "desc">>;

/** What a feedback read asks for besides its own columns. */
interface Include {
  annotations?: true | { orderBy?: OrderBy | OrderBy[] };
  comments?: { orderBy?: OrderBy | OrderBy[]; select?: Record<string, boolean> };
}

/**
 * A relation as a read returns it: in the order the `include` asks for, or in
 * reverse insertion order without one, since a real database guarantees no
 * order either and a read that forgets its `orderBy` must fail here too.
 */
function ordered<Row extends Record<keyof OrderBy, unknown>>(
  rows: Row[],
  orderBy: OrderBy | OrderBy[] | undefined,
): Row[] {
  if (!orderBy) return [...rows].reverse();
  const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => compareRows(a, b, clauses));
}

interface FindManyArgs {
  where: Where;
  include?: Include;
  orderBy?: OrderBy | OrderBy[];
  skip?: number;
  take?: number;
  select?: Record<string, boolean>;
  /** Rows whose values of these fields repeat an earlier row's are dropped, compared exactly, as Prisma does in memory. */
  distinct?: (keyof FeedbackRecord)[];
}

/** Compare two rows clause by clause, like SQL `ORDER BY a, b`; 0 on a full tie. */
function compareRows<Row extends Record<keyof OrderBy, unknown>>(a: Row, b: Row, clauses: OrderBy[]): number {
  for (const clause of clauses) {
    for (const [key, direction] of Object.entries(clause) as [keyof OrderBy, "asc" | "desc"][]) {
      const x = a[key] as Date | string;
      const y = b[key] as Date | string;
      const cmp = x instanceof Date && y instanceof Date ? x.getTime() - y.getTime() : x < y ? -1 : x > y ? 1 : 0;
      if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
    }
  }
  return 0;
}

function prismaError(code: string): Error & { code: string } {
  return Object.assign(new Error(`Prisma ${code}`), { code });
}

/** Not global, so `test` keeps no `lastIndex` between calls. */
const UNSTORABLE = new RegExp(UNSTORABLE_CODE_UNITS.source);

/**
 * PostgreSQL refuses NUL in `text` and `jsonb`, and an unpaired surrogate in
 * `jsonb` (its driver turns one in `text` into U+FFFD). The double refuses
 * both in every value and key of a query — the strictest reading — so a
 * store that forwards such text fails here as it would there.
 */
function refuseUnstorableText(value: unknown): void {
  if (typeof value === "string") {
    if (UNSTORABLE.test(value)) throw new Error('invalid byte sequence for encoding "UTF8": 0x00');
  } else if (Array.isArray(value)) {
    for (const item of value) refuseUnstorableText(item);
  } else if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [key, item] of Object.entries(value)) {
      refuseUnstorableText(key);
      refuseUnstorableText(item);
    }
  }
}

/**
 * How MySQL's `utf8mb4_unicode_ci`, the collation Prisma gives its tables,
 * compares two names: regardless of case, accents and trailing spaces.
 */
export function foldLikeMysql(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ +$/, "");
}

/** The JSON columns of the Siteping models. */
const JSON_FIELDS: ReadonlySet<string> = new Set(["screenshotRegion", "diagnostics", "attachments"]);

/**
 * Prisma refuses a plain `null` — bare, `{ not: null }` or `{ equals: null }`
 * — on a JSON column: it takes `Prisma.DbNull` / `Prisma.JsonNull` only.
 */
function refuseJsonNullFilter(where: Where): void {
  for (const [key, cond] of Object.entries(where)) {
    if (!JSON_FIELDS.has(key)) continue;
    const isNullFilter =
      cond === null ||
      (typeof cond === "object" &&
        (("not" in cond && cond.not === null) || ("equals" in cond && cond.equals === null)));
    if (isNullFilter) {
      throw new Error(`PrismaClientValidationError: Argument \`${key}\` must not be null — use Prisma.DbNull`);
    }
  }
}

/** `fold` compares `projectName` the way a collation would, rather than exactly. */
function matches(row: object, where: Where, fold?: (name: string) => string): boolean {
  return Object.entries(where).every(([key, cond]) => {
    const value = (row as unknown as Record<string, unknown>)[key];
    if (fold && key === "projectName" && typeof cond === "string" && typeof value === "string") {
      return fold(value) === fold(cond);
    }
    if (typeof cond === "object" && cond !== null) {
      if ("contains" in cond) return String(value).includes(String((cond as { contains: string }).contains));
      if ("in" in cond) return (cond as { in: unknown[] }).in.includes(value);
      if ("not" in cond) return value !== (cond as { not: unknown }).not;
    }
    return value === cond;
  });
}

function pick(row: object, select: Record<string, boolean> | undefined): unknown {
  if (!select) return structuredClone(row);
  return structuredClone(
    Object.fromEntries(
      Object.entries(select)
        .filter(([, on]) => on)
        .map(([key]) => [key, (row as Record<string, unknown>)[key]]),
    ),
  );
}

/**
 * The `sitepingComment` delegate. Rows come back in reverse insertion order
 * unless the read orders them — a real database guarantees no order either,
 * so a query that forgets its `orderBy` fails here too.
 */
export class FakeCommentDelegate {
  rows: CommentRecord[] = [];
  private seq = 0;

  /**
   * `attachments`: whether the model has the `attachments` column — a client
   * generated before it refuses the key in a write or a `select`.
   */
  constructor(
    private readonly feedbackExists: (id: string) => boolean,
    readonly attachments = true,
  ) {}

  /** Prisma's refusal of a field the generated client does not know. */
  private refuseUnknown(fields: object | undefined): void {
    if (!this.attachments && fields && "attachments" in fields) {
      throw new Error("PrismaClientValidationError: Unknown argument `attachments`");
    }
  }

  async create({
    data: { feedback, ...data },
  }: {
    data: Omit<CommentRecord, "id" | "feedbackId" | "createdAt"> & { feedback: { connect: { id: string } } };
  }): Promise<CommentRecord> {
    refuseUnstorableText({ feedback, ...data });
    this.refuseUnknown(data);
    const feedbackId = feedback.connect.id;
    if (!this.feedbackExists(feedbackId)) throw prismaError("P2025");
    if (this.rows.some((r) => r.clientId === data.clientId)) throw prismaError("P2002");
    const row: CommentRecord = {
      ...data,
      // A column without a value reads NULL.
      ...(this.attachments && { attachments: data.attachments ?? null }),
      id: `cm-${String(++this.seq).padStart(6, "0")}`,
      feedbackId,
      createdAt: new Date(),
    };
    this.rows.push(row);
    return structuredClone(row);
  }

  async findMany({
    where,
    orderBy,
    select,
    take,
  }: {
    where: Where;
    orderBy?: OrderBy | OrderBy[];
    select?: Record<string, boolean>;
    take?: number;
  }): Promise<unknown[]> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    this.refuseUnknown(where);
    this.refuseUnknown(select);
    let found = this.rows.filter((r) => matches(r, where));
    if (!orderBy) found.reverse();
    else {
      const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
      found.sort((a, b) => compareRows(a, b, clauses));
    }
    if (take !== undefined) found = found.slice(0, take);
    return found.map((row) => pick(row, select));
  }

  async findUnique({ where }: { where: { clientId: string } }): Promise<CommentRecord | null> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    const row = this.rows.find((r) => r.clientId === where.clientId);
    return row ? structuredClone(row) : null;
  }

  async update(): Promise<never> {
    throw new Error("PrismaStore never updates a comment");
  }

  async delete(): Promise<never> {
    throw new Error("PrismaStore deletes comments with deleteMany");
  }

  async deleteMany({ where }: { where: Where }): Promise<{ count: number }> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !matches(r, where));
    return { count: before - this.rows.length };
  }

  async count({ where }: { where: Where }): Promise<number> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    return this.rows.filter((r) => matches(r, where)).length;
  }
}

export class FakeFeedbackDelegate {
  private rows: FeedbackRecord[] = [];
  private seq = 0;
  /** Set by {@link fakePrisma} when the client has the comment model. */
  comments: FakeCommentDelegate | undefined;
  /** Set by {@link fakePrisma} to compare `projectName` like a collation (MySQL's). */
  foldProjectName: ((name: string) => string) | undefined;

  /** The row as Prisma returns it: the thread only when `include`d, like any relation. */
  private async read(row: FeedbackRecord, include: Include | undefined): Promise<FeedbackRecord> {
    const { comments: _, ...stored } = structuredClone(row);
    const annotationOrder = typeof include?.annotations === "object" ? include.annotations.orderBy : undefined;
    const record = { ...stored, annotations: ordered(stored.annotations, annotationOrder) };
    if (!include?.comments || !this.comments) return record;
    const { orderBy, select } = include.comments;
    return {
      ...record,
      comments: (await this.comments.findMany({
        where: { feedbackId: row.id },
        ...(orderBy ? { orderBy } : {}),
        ...(select ? { select } : {}),
      })) as CommentRecord[],
    };
  }

  /** `onDelete: Cascade` — a feedback's comments go with it. */
  private async cascade(feedbackIds: readonly string[]): Promise<void> {
    await this.comments?.deleteMany({ where: { feedbackId: { in: [...feedbackIds] } } });
  }

  exists(id: string): boolean {
    return this.rows.some((r) => r.id === id);
  }

  async create({ data, include }: CreateArgs & { include?: Include }): Promise<FeedbackRecord> {
    refuseUnstorableText(data);
    if (this.rows.some((r) => r.clientId === data.clientId)) throw prismaError("P2002");
    const now = new Date();
    const id = `fb-${String(++this.seq).padStart(6, "0")}`;
    const annotations = (data.annotations?.create ?? []).map((a) => ({
      ...(a as unknown as FeedbackRecord["annotations"][number]),
      id: `ann-${String(++this.seq).padStart(6, "0")}`,
      feedbackId: id,
      elementId: (a.elementId as string | undefined) ?? null,
      anchorKey: (a.anchorKey as string | null | undefined) ?? null,
      createdAt: now,
    }));
    const row: FeedbackRecord = {
      ...(data as unknown as FeedbackRecord),
      id,
      urlPattern: (data.urlPattern as string | null | undefined) ?? null,
      screenshotUrl: (data.screenshotUrl as string | null | undefined) ?? null,
      screenshotRegion: (data.screenshotRegion as FeedbackRecord["screenshotRegion"]) ?? null,
      diagnostics: (data.diagnostics as FeedbackRecord["diagnostics"]) ?? null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
      annotations,
    };
    this.rows.push(row);
    return this.read(row, include);
  }

  async findMany({ where, include, orderBy, skip = 0, take, select, distinct }: FindManyArgs): Promise<unknown[]> {
    // Prisma's query engine reads `skip` as a signed 64-bit integer: it
    // rejects negatives, non-integers, `Infinity` (serialised as `null`) and
    // values past 2^63 - 1 — where JavaScript's `slice` would silently accept
    // them and mask an adapter that forwards an unchecked offset.
    if (skip < 0 || !Number.isInteger(skip) || skip >= PRISMA_SKIP_EXCLUSIVE_MAX) {
      throw new Error(`PrismaClientValidationError: Invalid value for argument \`skip\`: ${skip}`);
    }
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    let result = this.rows.map((r, index) => ({ r, index })).filter(({ r }) => matches(r, where, this.foldProjectName));
    if (orderBy) {
      const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
      // Full ties broken by insertion order desc — the most favourable
      // reading of a real database's unspecified tie order.
      result.sort((a, b) => compareRows(a.r, b.r, clauses) || b.index - a.index);
    }
    if (distinct) {
      const seen = new Set<string>();
      result = result.filter(({ r }) => {
        const key = JSON.stringify(distinct.map((field) => r[field]));
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    result = result.slice(skip, take === undefined ? undefined : skip + take);
    return Promise.all(result.map(({ r }) => (select ? pick(r, select) : this.read(r, include))));
  }

  async findUnique({
    where,
    include,
    select,
  }: {
    where: { id?: string; clientId?: string };
    include?: Include;
    select?: Record<string, boolean>;
  }): Promise<unknown> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    const row = this.rows.find((r) => (where.id !== undefined ? r.id === where.id : r.clientId === where.clientId));
    if (!row) return null;
    return select ? pick(row, select) : this.read(row, include);
  }

  async update({
    where,
    data,
    include,
  }: {
    where: { id: string };
    data: Partial<FeedbackRecord>;
    include?: Include;
  }): Promise<FeedbackRecord> {
    refuseUnstorableText({ where, data });
    const row = this.rows.find((r) => r.id === where.id);
    if (!row) throw prismaError("P2025");
    Object.assign(row, data, { updatedAt: new Date() });
    return this.read(row, include);
  }

  /** Like Prisma, an `include` is read before the row and its cascade go. */
  async delete({ where, include }: { where: { id: string }; include?: Include }): Promise<FeedbackRecord> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    const index = this.rows.findIndex((r) => r.id === where.id);
    if (index === -1) throw prismaError("P2025");
    const deleted = include ? await this.read(this.rows[index] as FeedbackRecord, include) : undefined;
    const [row] = this.rows.splice(index, 1);
    await this.cascade([where.id]);
    return deleted ?? structuredClone(row as FeedbackRecord);
  }

  async deleteMany({ where }: { where: Where }): Promise<{ count: number }> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    const doomed = this.rows.filter((r) => matches(r, where, this.foldProjectName));
    this.rows = this.rows.filter((r) => !matches(r, where, this.foldProjectName));
    await this.cascade(doomed.map((r) => r.id));
    return { count: doomed.length };
  }

  async count({ where }: { where: Where }): Promise<number> {
    refuseUnstorableText(where);
    refuseJsonNullFilter(where);
    return this.rows.filter((r) => matches(r, where, this.foldProjectName)).length;
  }
}

/** The part of Prisma's runtime data model `PrismaStore` reads: the fields of each model. */
interface FakeRuntimeDataModel {
  models: Record<string, { fields: { name: string }[] }>;
}

/**
 * A `SitepingPrismaClient` backed by fresh fake delegates — without the
 * comment model when `comments: false`, like a client generated from a schema
 * synced before threads, without the comment `attachments` column when
 * `commentAttachments: false` (synced before images), without the runtime
 * data model a store detects that column from when `dataModel: false`, and
 * comparing project names like MySQL with `mysqlCollation: true`.
 */
export function fakePrisma({
  comments = true,
  commentAttachments = true,
  dataModel = true,
  mysqlCollation = false,
}: {
  comments?: boolean;
  commentAttachments?: boolean;
  dataModel?: boolean;
  mysqlCollation?: boolean;
} = {}): SitepingPrismaClient & {
  sitepingFeedback: FakeFeedbackDelegate;
  sitepingComment?: FakeCommentDelegate;
  _runtimeDataModel?: FakeRuntimeDataModel;
} {
  const sitepingFeedback = new FakeFeedbackDelegate();
  if (mysqlCollation) sitepingFeedback.foldProjectName = foldLikeMysql;
  if (!comments) return { sitepingFeedback };
  const sitepingComment = new FakeCommentDelegate((id) => sitepingFeedback.exists(id), commentAttachments);
  sitepingFeedback.comments = sitepingComment;
  const commentFields = [
    "id",
    "feedbackId",
    "body",
    "authorName",
    "authorEmail",
    "authorRole",
    "clientId",
    "createdAt",
  ];
  if (commentAttachments) commentFields.push("attachments");
  return {
    sitepingFeedback,
    sitepingComment,
    ...(dataModel && {
      _runtimeDataModel: { models: { SitepingComment: { fields: commentFields.map((name) => ({ name })) } } },
    }),
  };
}
