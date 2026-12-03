import type {
  AssertEqual,
  CommentDeletePayload,
  CommentPayload,
  FeedbackPayload,
  FeedbackStatus,
  FeedbackType,
  Prettify,
} from "@siteping/core";
import {
  ANCHOR_ELEMENT_ID_MAX,
  ANCHOR_ELEMENT_TAG_MAX,
  CLIENT_ID_MAX_LENGTH,
  COMMENT_ATTACHMENT_MAX_LENGTH,
  COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH,
  COMMENT_AUTHOR_ROLES,
  COMMENT_BODY_MAX_LENGTH,
  CONSOLE_DIAGNOSTIC_LEVELS,
  EMAIL_PATTERN,
  FEEDBACK_STATUSES,
  FEEDBACK_TYPES,
  IDENTITY_FIELD_MAX_LENGTH,
  MAX_COMMENT_ATTACHMENTS,
  PROJECT_NAME_MAX_LENGTH,
} from "@siteping/core";
import * as zod from "zod";
import { MAX_VALIDATION_ISSUES } from "./constants.js";

// Namespace import required: Zod publishes dual CJS/ESM, and bundlers (tsup, vitest) may
// resolve the CJS entry where `import { z } from "zod"` fails because CJS wraps
// the entire module under a default/namespace key. This workaround normalizes access
// regardless of which entry point the bundler resolves.
// See: https://github.com/colinhacks/zod/issues/2697
const z: typeof zod.z = ("z" in zod ? zod.z : zod) as typeof zod.z;

/**
 * An array of at most `max` elements, refused on its length before any
 * element is parsed. zod checks every element before `.max()`, so an
 * oversized array would cost a parse of each element and one issue per
 * invalid field: a public POST of 0.6 MB answered with a 120 MB 400.
 */
function boundedArray<Element extends zod.z.ZodType>(element: Element, max: number) {
  return z.array(z.unknown()).max(max).pipe(z.array(element));
}

const anchorSchema = z.object({
  cssSelector: z.string().min(1).max(2000),
  xpath: z.string().min(1).max(2000),
  textSnippet: z.string().max(500),
  elementTag: z.string().min(1).max(ANCHOR_ELEMENT_TAG_MAX),
  // A resolver hint: an over-long id is dropped, as the widget now does,
  // rather than failing the whole payload — earlier widgets send it unbounded.
  elementId: z
    .string()
    .transform((id) => (id.length <= ANCHOR_ELEMENT_ID_MAX ? id : undefined))
    .optional(),
  textPrefix: z.string().max(200),
  textSuffix: z.string().max(200),
  fingerprint: z.string().max(200),
  neighborText: z.string().max(500),
  // Optional semantic anchor identifier from `data-feedback-anchor`.
  // Null when no semantic ancestor exists; widget always sends this field.
  anchorKey: z.string().max(200).nullable().optional(),
});

const rectSchema = z.object({
  xPct: z.number().min(0).max(1),
  yPct: z.number().min(0).max(1),
  wPct: z.number().min(0).max(1),
  hPct: z.number().min(0).max(1),
});

const annotationSchema = z.object({
  anchor: anchorSchema,
  rect: rectSchema,
  // Raw `window.scrollX/Y` — no lower bound: scrollX is negative on a
  // scrolled `dir="rtl"` page. `z.number()` already rejects NaN/±Infinity.
  scrollX: z.number(),
  scrollY: z.number(),
  // Upper bound = the `Int` (INT4) column max, so oversized input is a 400
  // here rather than a database error at insert time.
  viewportW: z.number().int().positive().max(2_147_483_647),
  viewportH: z.number().int().positive().max(2_147_483_647),
  devicePixelRatio: z.number().positive().default(1),
});

// Diagnostics caps mirror the widget defaults — the widget never sends more
// than these, but the schema enforces it server-side too so a tampered
// client can't blow up the JSON column with megabytes of garbage.
const consoleEntrySchema = z.object({
  level: z.enum(CONSOLE_DIAGNOSTIC_LEVELS),
  timestamp: z.string().max(50),
  message: z.string().max(600),
});

const networkEntrySchema = z.object({
  url: z.string().max(2000),
  method: z.string().max(20),
  status: z.number().int().min(0).max(599),
  durationMs: z.number().min(0).max(600_000),
  timestamp: z.string().max(50),
});

const diagnosticsSchema = z.object({
  console: boundedArray(consoleEntrySchema, 50),
  network: boundedArray(networkEntrySchema, 20),
});

// Annotation rect position within the screenshot image, as fractions [0, 1]
// of the image dimensions (see `ScreenshotRegion` in core). An unknown key is
// dropped, as everywhere else in the payload: the JSON column holds the four
// fractions only, and a feedback from a later widget that adds one is kept.
export const screenshotRegionSchema = z.object({
  xPct: z.number().min(0).max(1),
  yPct: z.number().min(0).max(1),
  wPct: z.number().min(0).max(1),
  hPct: z.number().min(0).max(1),
});

// Restrict to URL-safe identifiers. The widget generates UUIDs (or a
// Date+Math.random fallback), both of which match. Anything outside this
// alphabet — `..`, `/`, NUL, etc. — would be a path-traversal vector wherever
// a custom store or storage puts the clientId in an object key or a local
// path (the bundled stores hand `screenshotStorage.upload` the stored id).
const clientIdSchema = z
  .string()
  .min(1)
  .max(CLIENT_ID_MAX_LENGTH)
  .regex(/^[a-zA-Z0-9_-]+$/, "clientId must be alphanumeric (a-z, A-Z, 0-9, _, -)");

export const feedbackCreateSchema = z.object({
  projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  type: z.enum(FEEDBACK_TYPES),
  message: z.string().min(1).max(5000),
  // Page-scope identifier the widget uses to group feedbacks. Defaults to
  // `window.location.pathname` ("/orders/42"), but hosts can override
  // `getPageScope()` to return a full URL, an opaque slug, anything they
  // want. We trim + require non-empty so whitespace-only payloads don't
  // leak into the DB; otherwise the value is opaque to the server and only
  // used as a literal Prisma equality filter, so the loose shape is safe.
  url: z.string().trim().min(1).max(2000),
  // Optional parameterized URL template (e.g. "/orders/:orderId") provided
  // by the host via `getPageScope()`. Null when host omits it.
  urlPattern: z.string().max(2000).nullable().optional(),
  viewport: z.string().min(1).max(50),
  userAgent: z.string().min(1).max(500),
  // The widget's identity modal validates against the same core pattern and
  // length cap, so an identity the modal accepts (and persists) is never a
  // 400 here.
  authorName: z.string().min(1).max(IDENTITY_FIELD_MAX_LENGTH),
  authorEmail: z.email({ pattern: EMAIL_PATTERN }).max(IDENTITY_FIELD_MAX_LENGTH),
  annotations: boundedArray(annotationSchema, 50),
  clientId: clientIdSchema,
  // Optional base64 JPEG data URL captured by the widget when
  // `enableScreenshot: true`. ~1.5 MB cap = roughly a 1.1 MB JPEG, well
  // above typical sizes (the widget downscales to 1200px). Rejects abuse
  // without truncating legitimate captures.
  screenshotDataUrl: z
    .string()
    .max(1_500_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,/, "screenshotDataUrl must be a data:image/* base64 URL")
    .nullable()
    .optional(),
  // Optional annotation-rect position within the screenshot. Sent by widgets
  // that capture context around the drawn rect; null + omitted are both
  // accepted so legacy clients (and captures without a screenshot) keep
  // working unchanged.
  screenshotRegion: screenshotRegionSchema.nullable().optional(),
  // Optional console + failed-network snapshot. The widget only attaches
  // this when `captureDiagnostics` is enabled; null + omitted are both
  // accepted so existing clients keep working unchanged.
  diagnostics: diagnosticsSchema.nullable().optional(),
});

// The id of a record a request names: one the store generated (a cuid, a
// UUID, at most a MySQL VARCHAR(191) column) and the client read from a
// response. Bounded alike everywhere, so an oversized one is a 400 before
// the store is queried.
const recordIdSchema = z.string().min(1).max(200);

// An image attached to a reply: a base64 JPEG, PNG or WebP data URL, whole —
// the prefix and a base64 body, nothing else (the regex runs in linear time).
const commentAttachmentSchema = z.object({
  dataUrl: z
    .string()
    .max(COMMENT_ATTACHMENT_MAX_LENGTH)
    .regex(
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
      "dataUrl must be a base64 data:image/(jpeg|png|webp) URL",
    ),
});

// At most MAX_COMMENT_ATTACHMENTS images, refused on their count first, and
// together short enough that a reply with all of them fits the default body cap.
const commentAttachmentsSchema = boundedArray(commentAttachmentSchema, MAX_COMMENT_ATTACHMENTS).refine(
  (attachments) =>
    attachments.reduce((total, { dataUrl }) => total + dataUrl.length, 0) <= COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH,
  `attachments may total at most ${COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH} characters`,
);

// `feedbackId` names the thread — its presence is what routes a POST here
// rather than to `feedbackCreateSchema`.
export const commentCreateSchema = z.object({
  projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  feedbackId: recordIdSchema,
  // Trimmed, so a whitespace-only reply is a 400 rather than an empty bubble.
  body: z.string().trim().min(1).max(COMMENT_BODY_MAX_LENGTH),
  authorName: z.string().min(1).max(IDENTITY_FIELD_MAX_LENGTH),
  // The widget's reviewers always have an email; a dashboard user may have
  // none on file, sent as "". Anything else must be a real address.
  authorEmail: z.union([z.literal(""), z.email({ pattern: EMAIL_PATTERN }).max(IDENTITY_FIELD_MAX_LENGTH)]),
  // A claim, not a fact: the handler keeps "team" only when the access
  // policy vouches for the caller.
  authorRole: z.enum(COMMENT_AUTHOR_ROLES).default("client"),
  clientId: clientIdSchema,
  // Images to attach — kept only by a store that declares
  // `commentAttachments`; `[]` is the same as none.
  attachments: commentAttachmentsSchema.optional(),
});

export const commentDeleteSchema = z.object({
  projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  feedbackId: recordIdSchema,
  commentId: recordIdSchema,
});

export const feedbackPatchSchema = z.object({
  id: recordIdSchema,
  projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  status: z.enum(FEEDBACK_STATUSES),
});

export const feedbackDeleteSchema = z.union([
  z.object({ id: recordIdSchema, projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH) }),
  z.object({ projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH), deleteAll: z.literal(true) }),
]);

export const getQuerySchema = z.object({
  projectName: z.string().min(1).max(PROJECT_NAME_MAX_LENGTH),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  type: z.enum(FEEDBACK_TYPES).optional(),
  status: z.enum(FEEDBACK_STATUSES).optional(),
  // Bucket status filter serialized as CSV over the wire (e.g.
  // `statuses=open,in_progress`). Non-empty strings are split before each value
  // is validated against the known statuses; `statuses` wins over the exact
  // `status` filter downstream. Capped at 4 — the number of known statuses.
  statuses: z
    .preprocess(
      (val) => (typeof val === "string" && val.length > 0 ? val.split(",") : val),
      boundedArray(z.enum(FEEDBACK_STATUSES), 4),
    )
    .optional(),
  search: z.string().max(200).optional(),
  // Page scope filters — used by the panel's "this page / this type" controls
  url: z.string().max(2000).optional(),
  urlPattern: z.string().max(2000).optional(),
});

// ---------------------------------------------------------------------------
// Explicit public interfaces — decoupled from Zod to keep .d.ts clean.
//
// The create payloads need no local interface at all: the schemas validate
// core's `FeedbackPayload` / `CommentPayload` / `CommentDeletePayload` wire
// shapes, and the compile-time locks below keep them identical. Only the wire shapes that exist solely at this HTTP
// boundary (PATCH / DELETE / GET query) are declared here.
// ---------------------------------------------------------------------------

export interface FeedbackPatchInput {
  id: string;
  projectName: string;
  status: FeedbackStatus;
}

export interface FeedbackDeleteSingle {
  id: string;
  projectName: string;
}

export interface FeedbackDeleteAll {
  projectName: string;
  deleteAll: true;
}

export type FeedbackDeleteInput = FeedbackDeleteSingle | FeedbackDeleteAll;

export interface GetQueryInput {
  projectName: string;
  /** Set to 1 by schema default when omitted from raw input. */
  page: number;
  /** Set to 50 by schema default when omitted from raw input. */
  limit: number;
  type?: FeedbackType | undefined;
  status?: FeedbackStatus | undefined;
  statuses?: FeedbackStatus[] | undefined;
  search?: string | undefined;
  url?: string | undefined;
  urlPattern?: string | undefined;
}

// ---------------------------------------------------------------------------
// Type-level locks: the Zod schemas validate exactly the shapes the rest of
// the monorepo speaks.
//
// The create schema is locked against core's `FeedbackPayload` — the actual
// wire contract the widget sends — so schema drift from the real payload is
// a compile error, not a runtime 400. The boundary-only shapes (PATCH /
// DELETE / GET query) are locked against their local interfaces the same
// way. `Prettify<>` flattens the inferred shape so the equality check
// compares clean object types rather than intersection chains.
// ---------------------------------------------------------------------------

const _createSchemaMatchesPayload: AssertEqual<
  Prettify<zod.z.infer<typeof feedbackCreateSchema>>,
  FeedbackPayload
> = true;
void _createSchemaMatchesPayload;
const _commentSchemaMatchesPayload: AssertEqual<
  Prettify<zod.z.infer<typeof commentCreateSchema>>,
  CommentPayload
> = true;
void _commentSchemaMatchesPayload;
const _commentDeleteSchemaMatchesPayload: AssertEqual<
  Prettify<zod.z.infer<typeof commentDeleteSchema>>,
  CommentDeletePayload
> = true;
void _commentDeleteSchemaMatchesPayload;
const _patchSchemaMatchesInput: AssertEqual<
  Prettify<zod.z.infer<typeof feedbackPatchSchema>>,
  FeedbackPatchInput
> = true;
void _patchSchemaMatchesInput;
const _deleteSchemaMatchesInput: AssertEqual<
  Prettify<zod.z.infer<typeof feedbackDeleteSchema>>,
  FeedbackDeleteInput
> = true;
void _deleteSchemaMatchesInput;
const _querySchemaMatchesInput: AssertEqual<Prettify<zod.z.infer<typeof getQuerySchema>>, GetQueryInput> = true;
void _querySchemaMatchesInput;

/** Single validation issue extracted from a `ZodError`. */
export interface ValidationIssue {
  field: string;
  message: string;
}

/**
 * Map Zod errors to a flat array of `{ field, message }` objects — the first
 * `MAX_VALIDATION_ISSUES` of them.
 * Safe: does not leak input values or schema structure.
 */
export function formatValidationErrors(error: zod.z.ZodError): ValidationIssue[] {
  // Zod 4 types `issue.path` as PropertyKey[] (symbols possible in theory);
  // String() keeps the join total instead of throwing on non-string keys.
  return error.issues.slice(0, MAX_VALIDATION_ISSUES).map((issue) => ({
    field: issue.path.map(String).join("."),
    message: issue.message,
  }));
}
