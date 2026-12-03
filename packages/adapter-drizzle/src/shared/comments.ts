import type { CommentRecord } from "@siteping/core";
import { and, type Column, count, eq, inArray, type SQL, sql, type Table } from "drizzle-orm";
import { uploadedAttachmentUrls } from "./deletes.js";
import type { CommentCounts, SitepingSqlGateway } from "./gateway.js";

/** The columns a comment insert reads besides its own values — satisfied by both dialects' tables. */
export interface CommentInsertTables {
  feedbacks: Table & { id: Column; screenshotUrl: Column };
  comments: Table & { id: Column; feedbackId: Column; position: Column; authorRole: Column; attachments: Column };
}

/** `WHERE` predicate matching `client` comments of `feedbackId`. */
export function clientCommentsOfThread(comments: CommentInsertTables["comments"], feedbackId: string): SQL {
  return sql`${comments.feedbackId} = ${feedbackId} AND ${comments.authorRole} = 'client'`;
}

/** Shared `countClientComments`, `deleteComment`, and `findReferencedScreenshotUrls` for both dialects. */
export function sharedAttachmentGateway(
  // biome-ignore lint/suspicious/noExplicitAny: PG and SQLite drizzle databases share this query builder shape.
  db: any,
  { feedbacks, comments }: CommentInsertTables,
  dialect: { uploadedAttachments: SQL<string | null>; attachmentUrl: SQL<string | null>; fromAttachments: SQL },
): Pick<SitepingSqlGateway, "countClientComments" | "deleteComment" | "findReferencedScreenshotUrls"> {
  return {
    async countClientComments(feedbackId) {
      const [counts] = await db
        .select({ comments: count(), attachedComments: count(comments.attachments) })
        .from(comments)
        .where(clientCommentsOfThread(comments, feedbackId));
      return { comments: counts?.comments ?? 0, attachedComments: counts?.attachedComments ?? 0 };
    },
    async deleteComment(feedbackId, commentId, { collectScreenshotUrls }) {
      const [deleted] = await db
        .delete(comments)
        .where(and(eq(comments.id, commentId), eq(comments.feedbackId, feedbackId)))
        .returning(
          collectScreenshotUrls ? { id: comments.id, attachments: dialect.uploadedAttachments } : { id: comments.id },
        );
      return deleted ? { attachmentUrls: uploadedAttachmentUrls([deleted.attachments]) } : null;
    },
    async findReferencedScreenshotUrls(screenshotUrls) {
      const urls = [...screenshotUrls];
      const [fbRows, cmRows]: [Array<{ url: string | null }>, Array<{ url: string | null }>] = await Promise.all([
        db
          .selectDistinct({ url: feedbacks.screenshotUrl })
          .from(feedbacks)
          .where(inArray(feedbacks.screenshotUrl, urls)),
        db
          .selectDistinct({ url: dialect.attachmentUrl })
          .from(dialect.fromAttachments)
          .where(inArray(dialect.attachmentUrl, urls)),
      ]);
      return new Set([...fbRows, ...cmRows].flatMap((row) => (row.url === null ? [] : [row.url])));
    },
  };
}

/** Values and guard of an atomic comment insert-select enforcing existence and `client` caps. */
export function guardedCommentInsert(
  { feedbacks, comments }: CommentInsertTables,
  comment: CommentRecord,
  caps: CommentCounts,
): { values: Record<string, unknown>; condition: SQL } {
  const inThread = sql`${comments.feedbackId} = ${comment.feedbackId}`;
  const exists = sql`EXISTS (SELECT 1 FROM ${feedbacks} WHERE ${feedbacks.id} = ${comment.feedbackId})`;
  const clientComments = clientCommentsOfThread(comments, comment.feedbackId);
  const conditions = [exists];
  if (comment.authorRole === "client") {
    conditions.push(sql`(SELECT COUNT(*) FROM ${comments} WHERE ${clientComments}) < ${caps.comments}`);
    if ((comment.attachments?.length ?? 0) > 0) {
      conditions.push(
        sql`(SELECT COUNT(*) FROM ${comments} WHERE ${clientComments} AND ${comments.attachments} IS NOT NULL) < ${caps.attachedComments}`,
      );
    }
  }
  return {
    values: {
      ...comment,
      position: sql`(SELECT COALESCE(MAX(${comments.position}) + 1, 0) FROM ${comments} WHERE ${inThread})`,
    },
    condition: sql.join(conditions, sql` AND `),
  };
}
