import { type Column, type SQL, sql } from "drizzle-orm";
import { INLINE_SCREENSHOT_URL_LIKE_PATTERN, INLINE_SCREENSHOT_URL_PREFIX } from "../constants/screenshots.js";
import type { DeletedFeedbacks, DeleteFeedbacksOptions } from "./gateway.js";

/**
 * The stored `screenshotUrl` of a row, or `NULL` when it holds an inline data
 * URL: inline screenshots were never uploaded, so there is nothing to clean up,
 * and reading them back would materialize megabytes per row.
 *
 * @param screenshotUrl - The feedback table's `screenshotUrl` column.
 */
function uploadedScreenshotUrl(screenshotUrl: Column): SQL<string | null> {
  return sql<
    string | null
  >`CASE WHEN ${screenshotUrl} LIKE ${INLINE_SCREENSHOT_URL_LIKE_PATTERN} THEN NULL ELSE ${screenshotUrl} END`;
}

/**
 * `RETURNING` columns of a feedback delete: the id alone (enough to tell a hit
 * from a miss), plus the uploaded `screenshotUrl` only when the caller will
 * clean up screenshots. Inline base64 data URLs are never read back — they
 * would materialize megabytes per row for nothing, and can exceed an HTTP
 * driver's response-size limit.
 *
 * @param columns - Feedback table columns (`id`, `screenshotUrl`) of the dialect.
 * @param options - Whether the screenshot URLs are needed.
 */
export function deletedFeedbackColumns<IdColumn extends Column>(
  columns: { id: IdColumn; screenshotUrl: Column },
  { collectScreenshotUrls }: DeleteFeedbacksOptions,
): Record<string, IdColumn | SQL<string | null>> {
  return collectScreenshotUrls
    ? { id: columns.id, screenshotUrl: uploadedScreenshotUrl(columns.screenshotUrl) }
    : { id: columns.id };
}

/**
 * The uploaded image URLs among comments' `attachments`, read back as JSON
 * text — never parsed by the driver, which some PostgreSQL drivers do for
 * `jsonb` and others not — by a dialect expression that yields NULL when
 * every image is inline. A comment mixing both (a storage that inlines some
 * images) is read back, and its data URLs are sifted out here, one by one. A
 * value that is not a JSON array of `{ url }` (a row the host application
 * wrote) yields nothing.
 *
 * @param attachmentsTexts - One JSON text (or NULL) per comment.
 */
export function uploadedAttachmentUrls(attachmentsTexts: ReadonlyArray<unknown>): string[] {
  return attachmentsTexts.flatMap((text) => {
    if (typeof text !== "string") return [];
    let attachments: unknown;
    try {
      attachments = JSON.parse(text);
    } catch {
      return [];
    }
    if (!Array.isArray(attachments)) return [];
    return attachments.flatMap((attachment: unknown) => {
      const url: unknown = (attachment as { url?: unknown } | null)?.url;
      return typeof url === "string" && url.length > 0 && !url.startsWith(INLINE_SCREENSHOT_URL_PREFIX) ? [url] : [];
    });
  });
}

/**
 * What a delete built with {@link deletedFeedbackColumns} removed.
 *
 * @param rows - Rows returned by that delete.
 * @param attachmentUrls - Uploaded image URLs of the removed rows' comments.
 */
export function toDeletedFeedbacks(
  rows: ReadonlyArray<Record<string, unknown>>,
  attachmentUrls: string[] = [],
): DeletedFeedbacks {
  return {
    deletedCount: rows.length,
    screenshotUrls: rows.flatMap((row) =>
      "screenshotUrl" in row ? [typeof row.screenshotUrl === "string" ? row.screenshotUrl : null] : [],
    ),
    attachmentUrls,
  };
}

/**
 * `RETURNING` columns of a comment delete: the id alone, plus its uploaded
 * images (as JSON text, see {@link uploadedAttachmentUrls}) only when the
 * caller will clean them up.
 *
 * @param id - The comment table's `id` column.
 * @param uploadedAttachments - Dialect expression of the uploaded `attachments` as JSON text.
 * @param options - Whether the URLs are needed.
 */
export function deletedCommentColumns<IdColumn extends Column>(
  id: IdColumn,
  uploadedAttachments: SQL<string | null>,
  { collectScreenshotUrls }: DeleteFeedbacksOptions,
): Record<string, IdColumn | SQL<string | null>> {
  return collectScreenshotUrls ? { id, attachments: uploadedAttachments } : { id };
}
