import {
  and,
  type Column,
  count,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  type SQL,
  sql,
  type WithSubquery,
} from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { INLINE_SCREENSHOT_URL_LIKE_PATTERN } from "../constants/screenshots.js";
import { CASE_INSENSITIVE_LIKE_OPERATOR } from "../constants/search.js";
import {
  COMMENT_ATTACHMENT_ALIAS,
  GREATEST_VALUE_FUNCTION,
  INSERTED_ANNOTATIONS_CTE_ALIAS,
  INSERTED_FEEDBACK_CTE_ALIAS,
} from "../constants/sql.js";
import { clientCommentsOfThread, guardedCommentInsert } from "../shared/comments.js";
import {
  deletedCommentColumns,
  deletedFeedbackColumns,
  toDeletedFeedbacks,
  uploadedAttachmentUrls,
} from "../shared/deletes.js";
import { feedbackRecordColumns, newestFeedbackFirst } from "../shared/feedbacks.js";
import { buildFeedbackWhere, withSearchableMessage } from "../shared/filters.js";
import type { FeedbackFilter, SitepingSqlGateway } from "../shared/gateway.js";
import { recordColumns, selectValues } from "../shared/rows.js";
import { monotonicUpdatedAt } from "../shared/timestamps.js";
import type { SitepingPgTables } from "./tables.js";

/**
 * Any Drizzle PostgreSQL database — node-postgres, postgres.js, Neon
 * (serverless / HTTP), Vercel Postgres, Supabase, PGlite… The store never
 * opens an interactive `db.transaction`: every write is a single statement,
 * so drivers without interactive transactions (Neon HTTP) work too.
 */
// biome-ignore lint/suspicious/noExplicitAny: accepts every driver's query-result HKT and schema.
export type AnyPgDatabase = PgDatabase<PgQueryResultHKT, any, any>;

/**
 * Type a bound parameter as its target column: parameters inside a `VALUES`
 * list carry no type of their own in PostgreSQL.
 */
function castToColumnType(param: SQL, column: Column): SQL {
  return sql`CAST(${param} AS ${sql.raw(column.getSQLType())})`;
}

/** The PostgreSQL SQL behind `createPgSitepingStore`. */
export function createPgGateway(
  db: AnyPgDatabase,
  { sitepingFeedbacks, sitepingAnnotations, sitepingComments }: SitepingPgTables,
): SitepingSqlGateway {
  const whereClause = (filter: FeedbackFilter) =>
    buildFeedbackWhere(sitepingFeedbacks, filter, CASE_INSENSITIVE_LIKE_OPERATOR.postgres);
  const feedbackColumns = feedbackRecordColumns(getTableColumns(sitepingFeedbacks));
  const commentColumns = recordColumns(getTableColumns(sitepingComments));
  /** Number of feedback rows matching a where clause — the page `total`. */
  const countMatching = async (where: ReturnType<typeof whereClause>): Promise<number> => {
    const [totals] = await db.select({ total: count() }).from(sitepingFeedbacks).where(where);
    return totals?.total ?? 0;
  };
  // A comment's `attachments` as JSON text — never parsed by the driver — or
  // NULL when every image is inline: a row of data URLs alone is never read
  // back for cleanup. A row mixing both (a storage that inlines some images)
  // is, and its data URLs are sifted out in JS.
  const uploadedAttachments = sql<
    string | null
  >`CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${sitepingComments.attachments}) = 'array' THEN ${sitepingComments.attachments} END) AS image WHERE image->>'url' NOT LIKE ${INLINE_SCREENSHOT_URL_LIKE_PATTERN}) THEN NULL ELSE CAST(${sitepingComments.attachments} AS text) END`;
  /**
   * Uploaded image URLs of the comments of `feedbackIds`, grouped by feedback
   * — read before the feedbacks are deleted (the delete cascades to them).
   */
  const findAttachmentUrls = async (feedbackIds: readonly string[]): Promise<Map<string, string[]>> => {
    const rows = await db
      .select({ feedbackId: sitepingComments.feedbackId, attachments: uploadedAttachments })
      .from(sitepingComments)
      .where(and(inArray(sitepingComments.feedbackId, [...feedbackIds]), isNotNull(sitepingComments.attachments)));
    const byFeedback = new Map<string, string[]>();
    for (const row of rows) {
      const urls = uploadedAttachmentUrls([row.attachments]);
      byFeedback.set(row.feedbackId, [...(byFeedback.get(row.feedbackId) ?? []), ...urls]);
    }
    return byFeedback;
  };
  /** The attachment URLs of the feedbacks a delete actually removed (a concurrent delete may have taken some). */
  const attachmentUrlsOf = (
    byFeedback: Map<string, string[]>,
    deleted: ReadonlyArray<Record<string, unknown>>,
  ): string[] => deleted.flatMap((row) => (typeof row.id === "string" ? (byFeedback.get(row.id) ?? []) : []));

  return {
    /**
     * One statement, no interactive transaction (Neon HTTP has none): the
     * feedback insert is a CTE, and the annotation insert selects from it —
     * so annotations land only with the feedback row, atomically.
     */
    async insertFeedback(feedback, annotations) {
      const insertedFeedback = db
        .$with(INSERTED_FEEDBACK_CTE_ALIAS)
        .as(
          db
            .insert(sitepingFeedbacks)
            .values(withSearchableMessage(feedback))
            .onConflictDoNothing({ target: sitepingFeedbacks.clientId })
            .returning({ id: sitepingFeedbacks.id }),
        );
      const statements: WithSubquery[] = [insertedFeedback];
      if (annotations.length > 0) {
        // Data-modifying CTEs always run to completion, even unreferenced.
        statements.push(
          db.$with(INSERTED_ANNOTATIONS_CTE_ALIAS).as(
            db.insert(sitepingAnnotations).select(
              selectValues(
                sitepingAnnotations,
                annotations.map((annotation, position) => ({ ...annotation, position })),
                sql`EXISTS (SELECT 1 FROM ${insertedFeedback})`,
                castToColumnType,
              ),
            ),
          ),
        );
      }
      const inserted = await db
        .with(...statements)
        .select({ id: insertedFeedback.id })
        .from(insertedFeedback);
      return inserted.length > 0;
    },
    async findFeedbacks(filter, { limit, offset }) {
      const where = whereClause(filter);
      const [rows, total] = await Promise.all([
        db
          .select(feedbackColumns)
          .from(sitepingFeedbacks)
          .where(where)
          .orderBy(...newestFeedbackFirst(sitepingFeedbacks.createdAt, sitepingFeedbacks.creationSequence))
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
    async countClientComments(feedbackId) {
      const [counts] = await db
        .select({ comments: count(), attachedComments: count(sitepingComments.attachments) })
        .from(sitepingComments)
        .where(clientCommentsOfThread(sitepingComments, feedbackId));
      return { comments: counts?.comments ?? 0, attachedComments: counts?.attachedComments ?? 0 };
    },
    async insertComment(comment, caps) {
      const { values, condition } = guardedCommentInsert(
        { feedbacks: sitepingFeedbacks, comments: sitepingComments },
        comment,
        caps,
      );
      const inserted = await db
        .insert(sitepingComments)
        .select(selectValues(sitepingComments, [values], condition, castToColumnType))
        .onConflictDoNothing({ target: sitepingComments.clientId })
        .returning({ id: sitepingComments.id });
      return inserted.length > 0;
    },
    async deleteComment(feedbackId, commentId, options) {
      const [deleted] = await db
        .delete(sitepingComments)
        .where(and(eq(sitepingComments.id, commentId), eq(sitepingComments.feedbackId, feedbackId)))
        .returning(deletedCommentColumns(sitepingComments.id, uploadedAttachments, options));
      return deleted ? { attachmentUrls: uploadedAttachmentUrls([deleted.attachments]) } : null;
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
          updatedAt: monotonicUpdatedAt(sitepingFeedbacks, updatedAt, GREATEST_VALUE_FUNCTION.postgres),
        })
        .where(eq(sitepingFeedbacks.id, id))
        .returning(feedbackColumns);
      return row ?? null;
    },
    // The thread's images are read before the delete: a comment posted in between
    // goes with its feedback, its images left in the storage as orphans.
    async deleteById(id, options) {
      const attachmentUrls = options.collectScreenshotUrls ? await findAttachmentUrls([id]) : new Map();
      const rows = await db
        .delete(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.id, id))
        .returning(deletedFeedbackColumns(sitepingFeedbacks, options));
      return rows.length > 0 ? toDeletedFeedbacks(rows, attachmentUrlsOf(attachmentUrls, rows)) : null;
    },
    // Annotations and comments follow their feedback through the `ON DELETE CASCADE` foreign keys.
    async deleteByProject(projectName) {
      await db.delete(sitepingFeedbacks).where(eq(sitepingFeedbacks.projectName, projectName));
    },
    // The chunk and its threads' images are read first, then exactly those ids
    // deleted: rows a concurrent delete removed in between are skipped (and so
    // are their images), and a comment posted in between goes with its
    // feedback, its images left in the storage as orphans.
    async deleteProjectChunk(projectName, chunkSize) {
      const chunk = await db
        .select({ id: sitepingFeedbacks.id })
        .from(sitepingFeedbacks)
        .where(eq(sitepingFeedbacks.projectName, projectName))
        .orderBy(sitepingFeedbacks.id)
        .limit(chunkSize);
      const chunkIds = chunk.map((row) => row.id);
      const attachmentUrls = chunkIds.length > 0 ? await findAttachmentUrls(chunkIds) : new Map<string, string[]>();
      const rows = await db
        .delete(sitepingFeedbacks)
        .where(inArray(sitepingFeedbacks.id, chunkIds))
        .returning(deletedFeedbackColumns(sitepingFeedbacks, { collectScreenshotUrls: true }));
      return toDeletedFeedbacks(rows, attachmentUrlsOf(attachmentUrls, rows));
    },
    async findReferencedScreenshotUrls(screenshotUrls) {
      const attachment = sql.identifier(COMMENT_ATTACHMENT_ALIAS);
      const attachmentUrl = sql<string | null>`${attachment}.value->>'url'`;
      // A value that is not an array (a row the host application wrote) expands to nothing.
      const attachmentsArray = sql`CASE WHEN jsonb_typeof(${sitepingComments.attachments}) = 'array' THEN ${sitepingComments.attachments} END`;
      const [feedbackRows, commentRows] = await Promise.all([
        db
          .selectDistinct({ url: sitepingFeedbacks.screenshotUrl })
          .from(sitepingFeedbacks)
          .where(inArray(sitepingFeedbacks.screenshotUrl, [...screenshotUrls])),
        db
          .selectDistinct({ url: attachmentUrl })
          .from(sql`${sitepingComments} CROSS JOIN LATERAL jsonb_array_elements(${attachmentsArray}) AS ${attachment}`)
          .where(inArray(attachmentUrl, [...screenshotUrls])),
      ]);
      return new Set([...feedbackRows, ...commentRows].flatMap((row) => (row.url === null ? [] : [row.url])));
    },
  };
}
