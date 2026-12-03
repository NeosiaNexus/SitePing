import {
  type CommentCreateInput,
  type CommentCreateOutcome,
  type CommentRecord,
  createCollectionStore,
  type FeedbackCreateInput,
  type FeedbackCreateOutcome,
  type FeedbackPage,
  type FeedbackQuery,
  type FeedbackRecord,
  type FeedbackUpdateInput,
  type SitepingStore,
} from "@siteping/core";

export type { SitepingStore } from "@siteping/core";
export {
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

/**
 * In-memory `SitepingStore` implementation.
 *
 * Zero dependencies, works in any JS environment (Node, Bun, Deno, browser,
 * Cloudflare Workers). Data lives in a plain array — lost on process restart.
 *
 * Use cases:
 * - **Testing** — fast, isolated store for unit/integration tests
 * - **Demos** — lightweight store that needs no database or localStorage
 * - **Reference** — simplest possible adapter for contributors to study
 *
 * All store semantics (clientId dedup, filtering, pagination, discussion
 * threads, error contract) come from core's `createCollectionStore` engine — this class
 * only supplies the storage primitives: an array, an id generator.
 *
 * @example
 * ```ts
 * import { MemoryStore } from '@siteping/adapter-memory'
 *
 * const store = new MemoryStore()
 * // Pass to createSitepingHandler({ store }) or initSiteping({ store })
 * ```
 */
export class MemoryStore implements SitepingStore {
  private feedbacks: FeedbackRecord[] = [];
  private idCounter = 1;

  private readonly engine = createCollectionStore({
    load: () => this.feedbacks,
    persist: (next) => {
      this.feedbacks = next;
    },
    generateId: () => `mem-${this.idCounter++}-${Date.now().toString(36)}`,
    // Records live in memory: comment dates stay Dates.
    comments: true,
    // Memory holds a reply's images inline.
    commentAttachments: true,
  });

  /** Replies keep their images, inline as data URLs. */
  readonly commentAttachments = true;

  /** Throws `StoreDuplicateError` when a feedback with the same `clientId` exists. */
  createFeedback(data: FeedbackCreateInput): Promise<FeedbackRecord> {
    return this.engine.createFeedback(data);
  }

  createFeedbackIfAbsent(data: FeedbackCreateInput): Promise<FeedbackCreateOutcome> {
    return this.engine.createFeedbackIfAbsent(data);
  }

  getFeedbacks(query: FeedbackQuery): Promise<FeedbackPage> {
    return this.engine.getFeedbacks(query);
  }

  findByClientId(clientId: string): Promise<FeedbackRecord | null> {
    return this.engine.findByClientId(clientId);
  }

  updateFeedback(id: string, data: FeedbackUpdateInput): Promise<FeedbackRecord> {
    return this.engine.updateFeedback(id, data);
  }

  deleteFeedback(id: string): Promise<void> {
    return this.engine.deleteFeedback(id);
  }

  deleteAllFeedbacks(projectName: string): Promise<void> {
    return this.engine.deleteAllFeedbacks(projectName);
  }

  verifyProjectOwnership(id: string, projectName: string): Promise<boolean> {
    return this.engine.verifyProjectOwnership(id, projectName);
  }

  addComment(feedbackId: string, data: CommentCreateInput): Promise<CommentRecord> {
    return this.engine.addComment(feedbackId, data);
  }

  addCommentIfAbsent(feedbackId: string, data: CommentCreateInput): Promise<CommentCreateOutcome> {
    return this.engine.addCommentIfAbsent(feedbackId, data);
  }

  deleteComment(feedbackId: string, commentId: string): Promise<void> {
    return this.engine.deleteComment(feedbackId, commentId);
  }

  /** Remove all data from this store instance. */
  clear(): void {
    this.feedbacks = [];
    this.idCounter = 1;
  }
}
