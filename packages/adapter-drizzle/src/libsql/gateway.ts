import { and, count, eq, getTableColumns, inArray, isNotNull, type SQL, sql } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { INLINE_SCREENSHOT_URL_LIKE_PATTERN } from "../constants/screenshots.js";
import { CASE_INSENSITIVE_LIKE_OPERATOR } from "../constants/search.js";
import { GREATEST_VALUE_FUNCTION } from "../constants/sql.js";
import { guardedCommentInsert, sharedAttachmentGateway } from "../shared/comments.js";
import { deletedFeedbackColumns, toDeletedFeedbacks, uploadedAttachmentUrls } from "../shared/deletes.js";
import { feedbackRecordColumns, newestFeedbackFirst } from "../shared/feedbacks.js";
import { buildFeedbackWhere, withSearchableMessage } from "../shared/filters.js";
import type { FeedbackFilter, SitepingSqlGateway } from "../shared/gateway.js";
import { recordColumns, selectValues } from "../shared/rows.js";
import { monotonicUpdatedAt } from "../shared/timestamps.js";
import type { SitepingSqliteTables } from "./tables.js";

/** Any Drizzle libSQL database — Turso (remote / embedded replica) or a local libSQL/SQLite file. */
// biome-ignore lint/suspicious/noExplicitAny: accepts every schema generic.
export type AnyLibSQLDatabase = LibSQLDatabase<any>;

/** The libSQL SQL behind `createLibSQLSitepingStore`. */
export function createLibSQLGateway(
  db: AnyLibSQLDatabase,
  { sitepingFeedbacks, sitepingAnnotations, sitepingComments }: SitepingSqliteTables,
): SitepingSqlGateway {
  const whereClause = (filter: FeedbackFilter) =>
    buildFeedbackWhere(sitepingFeedbacks, filter, CASE_INSENSITIVE_LIKE_OPERATOR.sqlite);
  const feedbackColumns = feedbackRecordColumns(getTableColumns(sitepingFeedbacks));
  const commentColumns = recordColumns(getTableColumns(sitepingComments));
  /** Number of feedback rows matching a where clause — the page `total`. */
  const countMatching = async (where: ReturnType<typeof whereClause>): Promise<number> => {
    const [totals] = await db.select({ total: count() }).from(sitepingFeedbacks).where(where);
    return totals?.total ?? 0;
  };
  // SQLite's implicit rowid is the insertion ordinal: the database assigns it on
  // every insert — the store's, or the host application's through the exported
  // table — under its single-writer lock, above every existing row's rowid
  // (without AUTOINCREMENT a deleted maximum may be reused, which still ranks
  // the new row after every row that remains).
  const insertionOrder = sql`${sitepingFeedbacks}.rowid`;
  const attachmentsArray = sql`CASE WHEN json_valid(${sitepingComments.attachments}) THEN (CASE WHEN json_type(${sitepingComments.attachments}) = 'array' THEN ${sitepingComments.attachments} END) END`;
  // JSON text of `attachments` only when at least one image is uploaded (inline-only rows yield NULL).
  const uploadedAttachments = sql<
    string | null
  >`CASE WHEN EXISTS (SELECT 1 FROM json_each(${attachmentsArray}) WHERE CASE WHEN type = 'object' THEN json_extract(value, '$.url') END NOT LIKE ${INLINE_SCREENSHOT_URL_LIKE_PATTERN}) THEN ${sitepingComments.attachments} END`;
  const selectUploadedAttachments = (where: SQL) =>
    db
      .select({ attachments: uploadedAttachments })
      .from(sitepingComments)
      .where(and(where, isNotNull(sitepingComments.attachments)));

  const attachment = sql.identifier("siteping_attachment");
  const shared = sharedAttachmentGateway(
    db,
    { feedbacks: sitepingFeedbacks, comments: sitepingComments },
    {
      uploadedAttachments,
      attachmentUrl: sql<
        string | null
      >`CASE WHEN ${attachment}.type = 'object' THEN json_extract(${attachment}.value, '$.url') END`,
      fromAttachments: sql`${sitepingComments}, json_each(${attachmentsArray}) AS ${attachment}`,
    },
  );

  // Multi-statement writes go through `db.batch`, never an interactive
  // `db.transaction`: libSQL runs a batch as one transaction without yielding
  // between its statements, so no write lock is held across an `await` and
  // the host application's own writes on the same database never hit
  // SQLITE_BUSY because of the store.
  return {
    ...shared,
    async insertFeedback(feedback, annotations) {
      const insertFeedbackRow = db
        .insert(sitepingFeedbacks)
        .values(withSearchableMessage(feedback))
        .onConflictDoNothing({ target: sitepingFeedbacks.clientId })
        .returning({ id: sitepingFeedbacks.id });
      if (annotations.length === 0) return (await insertFeedbackRow).length > 0;

      // The feedback id is fresh, so it exists only when this batch inserted it.
      const [inserted] = await db.batch([
        insertFeedbackRow,
        db.insert(sitepingAnnotations).select(
          selectValues(
            sitepingAnnotations,
            annotations.map((annotation, position) => ({ ...annotation, position })),
            sql`EXISTS (SELECT 1 FROM ${sitepingFeedbacks} WHERE ${sitepingFeedbacks.id} = ${feedback.id})`,
          ),
        ),
      ]);
      return inserted.length > 0;
    },
    async findFeedbacks(filter, { limit, offset }) {
      const where = whereClause(filter);
      const [rows, total] = await Promise.all([
        db
          .select(feedbackColumns)
          .from(sitepingFeedbacks)
          .where(where)
          .orderBy(...newestFeedbackFirst(sitepingFeedbacks.createdAt, insertionOrder))
          .limit(limit)
          .offset(offset),
        countMatching(where),
      ]);
      return { rows, total };
    },
    async countFeedbacks(filter) {
      return countMatching(whereClause(filter));
    },
    async findAnnotations(feedbackIds) {
      return db
        .select(recordColumns(getTableColumns(sitepingAnnotations)))
        .from(sitepingAnnotations)
        .where(inArray(sitepingAnnotations.feedbackId, [...feedbackIds]))
        .orderBy(sitepingAnnotations.createdAt, sitepingAnnotations.position);
    },
    async findComments(feedbackIds) {
      return db
        .select(commentColumns)
        .from(sitepingComments)
        .where(inArray(sitepingComments.feedbackId, [...feedbackIds]))
        .orderBy(sitepingComments.createdAt, sitepingComments.position);
    },
    async findCommentByClientId(clientId) {
      const [row] = await db
        .select(commentColumns)
        .from(sitepingComments)
        .where(eq(sitepingComments.clientId, clientId))
        .limit(1);
      return row ?? null;
    },
    async insertComment(comment, caps) {
      const { values, condition } = guardedCommentInsert(
        { feedbacks: sitepingFeedbacks, comments: sitepingComments },
        comment,
        caps,
      );
      const inserted = await db
        .insert(sitepingComments)
        .select(selectValues(sitepingComments, [values], condition))
        .onConflictDoNothing({ target: sitepingComments.clientId })
        .returning({ id: sitepingComments.id });
      return inserted.length > 0;
    },
    async findByClientId(clientId) {
      const [row] = await db
        .select(feedbackColumns)
        .from(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.clientId, clientId))
        .limit(1);
      return row ?? null;
    },
    async findProjectName(id) {
      const [row] = await db
        .select({ projectName: sitepingFeedbacks.projectName })
        .from(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.id, id))
        .limit(1);
      return row?.projectName ?? null;
    },
    async updateStatus(id, { status, resolvedAt, updatedAt }) {
      const [row] = await db
        .update(sitepingFeedbacks)
        .set({
          status,
          resolvedAt,
          updatedAt: monotonicUpdatedAt(sitepingFeedbacks, updatedAt, GREATEST_VALUE_FUNCTION.sqlite),
        })
        .where(eq(sitepingFeedbacks.id, id))
        .returning(feedbackColumns);
      return row ?? null;
    },
    async deleteById(id, options) {
      // Annotations and comments cascade only with `PRAGMA foreign_keys = ON`,
      // which libSQL does not guarantee — delete them explicitly in the same batch.
      const deleteRows = [
        db.delete(sitepingAnnotations).where(eq(sitepingAnnotations.feedbackId, id)),
        db.delete(sitepingComments).where(eq(sitepingComments.feedbackId, id)),
        db
          .delete(sitepingFeedbacks)
          .where(eq(sitepingFeedbacks.id, id))
          .returning(deletedFeedbackColumns(sitepingFeedbacks, options)),
      ] as const;
      if (!options.collectScreenshotUrls) {
        const [, , deleted] = await db.batch(deleteRows);
        return deleted.length > 0 ? toDeletedFeedbacks(deleted) : null;
      }
      const [attachments, , , deleted] = await db.batch([
        selectUploadedAttachments(eq(sitepingComments.feedbackId, id)),
        ...deleteRows,
      ]);
      return deleted.length > 0
        ? toDeletedFeedbacks(deleted, uploadedAttachmentUrls(attachments.map((r) => r.attachments)))
        : null;
    },
    async deleteByProject(projectName) {
      const projectFeedbackIds = db
        .select({ id: sitepingFeedbacks.id })
        .from(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.projectName, projectName));
      await db.batch([
        db.delete(sitepingAnnotations).where(inArray(sitepingAnnotations.feedbackId, projectFeedbackIds)),
        db.delete(sitepingComments).where(inArray(sitepingComments.feedbackId, projectFeedbackIds)),
        db.delete(sitepingFeedbacks).where(eq(sitepingFeedbacks.projectName, projectName)),
      ]);
    },
    async deleteProjectChunk(projectName, chunkSize) {
      // Ordered by the primary key, every statement of the batch picks the same
      // rows: nothing else writes the feedback table between them.
      const chunkIds = db
        .select({ id: sitepingFeedbacks.id })
        .from(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.projectName, projectName))
        .orderBy(sitepingFeedbacks.id)
        .limit(chunkSize);
      const [attachments, , , deleted] = await db.batch([
        selectUploadedAttachments(inArray(sitepingComments.feedbackId, chunkIds)),
        db.delete(sitepingAnnotations).where(inArray(sitepingAnnotations.feedbackId, chunkIds)),
        db.delete(sitepingComments).where(inArray(sitepingComments.feedbackId, chunkIds)),
        db
          .delete(sitepingFeedbacks)
          .where(inArray(sitepingFeedbacks.id, chunkIds))
          .returning(deletedFeedbackColumns(sitepingFeedbacks, { collectScreenshotUrls: true })),
      ]);
      return toDeletedFeedbacks(deleted, uploadedAttachmentUrls(attachments.map((row) => row.attachments)));
    },
  };
}
