/**
 * Everything needed to build a custom Siteping store adapter, published —
 * `@siteping/core` is an internal (unpublished) package, so this kit is the
 * supported dependency for third-party adapters.
 *
 * Two ways to implement a store:
 *
 * 1. **Snapshot backends** (KV, flat file, IndexedDB, …): hand
 *    {@link createCollectionStore} a `load`/`persist`/`generateId` trio and
 *    every store semantic (clientId dedup, serialized mutations, filtering,
 *    pagination, error contract) comes built-in — an adapter is ~20 lines
 *    plus its storage specifics.
 * 2. **Query backends** (SQL, ORMs): implement {@link SitepingStore}
 *    directly; {@link buildFeedbackRecord} / {@link buildAnnotationRecord} /
 *    {@link buildCommentRecord} handle input→record construction, and the
 *    JSDoc on `SitepingStore` documents the exact error contract — a
 *    repeated `clientId` makes `createFeedback` throw `StoreDuplicateError`.
 *
 * Either way, verify with the conformance suite from
 * `@siteping/adapter-kit/testing`:
 *
 * @example
 * ```ts
 * import { testSitepingStore } from "@siteping/adapter-kit/testing";
 * import { MyStore } from "../src/index.js";
 *
 * testSitepingStore(() => new MyStore());
 * ```
 */

// The store contract and its data model
// Building blocks — record construction, the shared filter pipeline, and
// the full collection-store engine
export type {
  AnchorData,
  AnnotationCreateInput,
  AnnotationPayload,
  AnnotationRecord,
  AnnotationResponse,
  ClosedFeedbackStatus,
  CollectionStore,
  CollectionStoreBackend,
  CommentAttachment,
  CommentAttachmentInput,
  CommentAuthorRole,
  CommentCreateInput,
  CommentCreateOutcome,
  CommentRecord,
  CommentResponse,
  ConsoleDiagnosticEntry,
  ConsoleDiagnosticLevel,
  DiagnosticsSnapshot,
  FeedbackCreateInput,
  FeedbackCreateOutcome,
  FeedbackListPermissions,
  FeedbackPage,
  FeedbackPayload,
  FeedbackPermissions,
  FeedbackQuery,
  FeedbackRecord,
  FeedbackResponse,
  FeedbackResponseList,
  FeedbackStatus,
  FeedbackType,
  FeedbackUpdateInput,
  FilterResult,
  NetworkDiagnosticEntry,
  OpenFeedbackStatus,
  Pagination,
  RectData,
  ScreenshotRegion,
  ScreenshotStorage,
  Serialized,
  SitepingCapabilities,
  SitepingStore,
  StoreLimit,
} from "@siteping/core";
// Status/type constants + helpers
// Store errors — throw these from adapter implementations
// Text normalization — for SQL backends that refuse NUL or an unpaired surrogate
export {
  applyFeedbackFilters,
  buildAnnotationRecord,
  buildCommentRecord,
  buildFeedbackRecord,
  CLOSED_FEEDBACK_STATUSES,
  COMMENT_ATTACHMENT_MAX_LENGTH,
  COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH,
  COMMENT_AUTHOR_ROLES,
  CONSOLE_DIAGNOSTIC_LEVELS,
  clampPagination,
  createCollectionStore,
  DEFAULT_PAGE_LIMIT,
  FEEDBACK_STATUSES,
  FEEDBACK_TYPES,
  flattenAnnotation,
  isClosedStatus,
  isStoreDuplicate,
  isStoreLimit,
  isStoreNotFound,
  isStorePersistence,
  isStoreValueTooLong,
  isUnreachableOffset,
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  MAX_COMMENT_ATTACHMENTS,
  MAX_COMMENTS_PER_FEEDBACK,
  MAX_PAGE_LIMIT,
  OPEN_FEEDBACK_STATUSES,
  StoreDuplicateError,
  StoreLimitError,
  StoreNotFoundError,
  StorePersistenceError,
  StoreValueTooLongError,
  toFeedbackUpdate,
  toStorableText,
  toStorableValue,
} from "@siteping/core";
