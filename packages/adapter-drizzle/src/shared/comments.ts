import type { CommentRecord } from "@siteping/core";
import { type Column, type SQL, sql, type Table } from "drizzle-orm";
import type { CommentCaps } from "./gateway.js";

/** The columns a comment insert reads besides its own values — satisfied by both dialects' tables. */
export interface CommentInsertTables {
  feedbacks: Table & { id: Column };
  comments: Table & { feedbackId: Column; position: Column; authorRole: Column; attachments: Column };
}

/** Whether a comment carries images — `[]` and `null` both read as none. */
export function hasAttachments(comment: Pick<CommentRecord, "attachments">): boolean {
  return (comment.attachments?.length ?? 0) > 0;
}

/**
 * `WHERE` condition of the `client` comments of the thread of `feedbackId`.
 * Add `attachments IS NOT NULL` for those with images: the store writes NULL,
 * never `[]`, for a reply without any.
 */
export function clientCommentsOfThread(comments: CommentInsertTables["comments"], feedbackId: string): SQL {
  return sql`${comments.feedbackId} = ${feedbackId} AND ${comments.authorRole} = 'client'`;
}

/**
 * Values and guard of a comment insert-select, one statement on both
 * dialects: the comment lands as the last of its thread (`position` one past
 * the thread's highest), and only when its feedback exists and — for a
 * `client` comment — its thread holds fewer than `caps.comments` of them
 * and, when it carries images, fewer than `caps.attachedComments` with
 * images.
 *
 * @param tables - The feedback and comment tables of the dialect.
 * @param comment - The comment to insert; `attachments` is `null` without images.
 * @param caps - Caps of a `client` comment.
 */
export function guardedCommentInsert(
  { feedbacks, comments }: CommentInsertTables,
  comment: CommentRecord,
  caps: CommentCaps,
): { values: Record<string, unknown>; condition: SQL } {
  const inThread = sql`${comments.feedbackId} = ${comment.feedbackId}`;
  const exists = sql`EXISTS (SELECT 1 FROM ${feedbacks} WHERE ${feedbacks.id} = ${comment.feedbackId})`;
  const clientComments = clientCommentsOfThread(comments, comment.feedbackId);
  const conditions = [exists];
  if (comment.authorRole === "client") {
    conditions.push(sql`(SELECT COUNT(*) FROM ${comments} WHERE ${clientComments}) < ${caps.comments}`);
    if (hasAttachments(comment)) {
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
