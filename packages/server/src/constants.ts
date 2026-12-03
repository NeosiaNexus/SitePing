import {
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  MAX_COMMENTS_PER_FEEDBACK,
  SITEPING_PROTOCOL_VERSION,
} from "@siteping/core";

/**
 * Names `SITEPING_PROTOCOL_VERSION` on every response of the handler: errors
 * and preflights too, so a client learns what the server speaks even where
 * it may not list (a widget without the `apiKey` gets a 401 on GET). A 1.x
 * client reads it before relying on what a later version added.
 */
export const PROTOCOL_HEADER = "X-Siteping-Protocol";

/** The value of {@link PROTOCOL_HEADER}. */
export const PROTOCOL_HEADER_VALUE = String(SITEPING_PROTOCOL_VERSION);

/** Most annotations accepted on one feedback (the create schema enforces it too). */
export const MAX_ANNOTATIONS_PER_FEEDBACK = 50;

/**
 * Default `maxBodyBytes`: about twice the largest submission the validation
 * accepts — a 1.5 MB screenshot, 50 annotations and full diagnostics come
 * to about 2 MB, and a reply's images to at most 2 MB of data URLs.
 */
export const DEFAULT_MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * Most issues a validation 400 lists. Fifty annotations of `{}` alone make a
 * thousand: listing them all would answer a small body with a large one.
 */
export const MAX_VALIDATION_ISSUES = 20;

/**
 * Most `authorize` dry runs of one response in flight at once. A page of 100
 * asks 401 of them, and a database policy's pool holds a handful of
 * connections: unbounded, they would queue there, time out, and read as refusals.
 */
export const DRY_RUN_CONCURRENCY = 8;

/**
 * `error` strings of the HTTP API. Informational, not part of the protocol
 * contract: clients branch on the status code (the widget and the dashboard
 * match no string). Kept stable where possible, but a minor may reword one.
 */
export const ERROR_MESSAGES = {
  invalidJson: "Invalid JSON",
  bodyTooLarge: "Request body too large",
  unauthorized: "Unauthorized",
  apiKeyRequiredForDestructive: "apiKey required for destructive operations",
  forbidden: "Forbidden",
  unsupportedMediaType: "Content-Type must be application/json",
  feedbackNotFound: "Feedback not found",
  commentNotFound: "Comment not found",
  clientIdUsedByAnotherProject: "clientId already used by another project",
  clientIdUsedByAnotherFeedback: "clientId already used on another feedback",
  commentsUnsupported: "Comments are not supported by this store",
  commentAttachmentsUnsupported: "Comment attachments are not accepted by this server",
  tooManyComments: `Too many client comments on this feedback (max ${MAX_COMMENTS_PER_FEEDBACK})`,
  tooManyAttachedComments: `Too many client comments with attachments on this feedback (max ${MAX_ATTACHED_COMMENTS_PER_FEEDBACK})`,
  tooManyAnnotations: `Too many annotations (max ${MAX_ANNOTATIONS_PER_FEEDBACK})`,
  valueTooLong: "A value is too long for this server's database",
  deletionAborted: "Deletion aborted: a linked resource could not be cleaned up",
  internalServerError: "Internal server error",
} as const;

/** Query parameters the list endpoint reads (everything else is ignored). */
export const LIST_QUERY_KEYS = [
  "projectName",
  "page",
  "limit",
  "type",
  "status",
  "statuses",
  "search",
  "url",
  "urlPattern",
] as const;
