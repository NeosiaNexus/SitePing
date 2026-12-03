/**
 * The fields of each record that leave the server, in a response or a
 * generic webhook body, and nothing else. A store returns what its rows
 * hold: Prisma's `include` reads every column of a model, those an operator
 * added to a SitePing table included (`sync` leaves them alone), and a
 * custom store may keep keys of its own. None of them is part of the
 * protocol, and one may well be private: an internal note, an assignee.
 *
 * Each list names every field of its record: `true` sends it, `false` never
 * does. They are typed against the records, so a field added to
 * `FeedbackRecord`, `AnnotationRecord` or `CommentRecord` fails
 * `bun run check` until it is listed here, with that decision.
 *
 * `screenshotRegion` and `diagnostics` go out as stored: the handler writes
 * them after its validation, which drops the keys it does not know.
 */

import type { AnnotationRecord, CommentAttachment, CommentRecord, FeedbackRecord } from "@siteping/core";

/** A decision for every field of `T`: `true` sends it, `false` never does. */
type FieldList<T> = { readonly [K in keyof T]-?: boolean };

/** The fields of `T` that `List` sends. */
type SentFields<T, List extends FieldList<T>> = { [K in keyof T as List[K] extends true ? K : never]: T[K] };

/** A feedback's own fields: its annotations and its thread go through their own lists. */
type FeedbackOwnFields = Omit<FeedbackRecord, "annotations" | "comments">;

const FEEDBACK_FIELDS = {
  id: true,
  type: true,
  message: true,
  status: true,
  projectName: true,
  url: true,
  urlPattern: true,
  authorName: true,
  // Redacted per requester by the responses, sent whole to webhooks.
  authorEmail: true,
  viewport: true,
  userAgent: true,
  // The browser-local dedup secret: the POST replay path hands the stored
  // record to whoever presents it.
  clientId: false,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  screenshotUrl: true,
  screenshotRegion: true,
  diagnostics: true,
} as const satisfies FieldList<FeedbackOwnFields>;

const ANNOTATION_FIELDS = {
  id: true,
  feedbackId: true,
  cssSelector: true,
  xpath: true,
  textSnippet: true,
  elementTag: true,
  elementId: true,
  textPrefix: true,
  textSuffix: true,
  fingerprint: true,
  neighborText: true,
  anchorKey: true,
  xPct: true,
  yPct: true,
  wPct: true,
  hPct: true,
  scrollX: true,
  scrollY: true,
  viewportW: true,
  viewportH: true,
  devicePixelRatio: true,
  createdAt: true,
} as const satisfies FieldList<AnnotationRecord>;

const COMMENT_FIELDS = {
  id: true,
  feedbackId: true,
  body: true,
  authorName: true,
  // Redacted per requester by the responses, sent whole to webhooks.
  authorEmail: true,
  authorRole: true,
  // The dedup secret of a reply, kept like a feedback's.
  clientId: false,
  createdAt: true,
  // Sent only when the comment has some, each image as its `url` alone.
  attachments: true,
} as const satisfies FieldList<CommentRecord>;

/** What leaves the server of an annotation. */
export type AnnotationFields = SentFields<AnnotationRecord, typeof ANNOTATION_FIELDS>;

/** What leaves the server of a comment: its images only when it has some, never a stored `null`. */
export type CommentFields = Omit<SentFields<CommentRecord, typeof COMMENT_FIELDS>, "attachments"> & {
  attachments?: CommentAttachment[] | undefined;
};

/** What leaves the server of a feedback: its thread only when the store keeps one. */
export type FeedbackFields = SentFields<FeedbackOwnFields, typeof FEEDBACK_FIELDS> & {
  annotations: AnnotationFields[];
  comments?: CommentFields[] | undefined;
};

/** The fields `list` sends, copied from `record`: any other key it carries stays behind. */
function pick<T, List extends FieldList<T>>(record: T, list: List): SentFields<T, List> {
  const keys = Object.keys(list) as Array<keyof T & string>;
  return Object.fromEntries(
    keys.filter((key) => list[key] && record[key] !== undefined).map((key) => [key, record[key]]),
  ) as SentFields<T, List>;
}

/**
 * A comment's images as they leave the server: each one's `url` alone, the
 * key left out when there are none — a SQL row reads `null` then. A value a
 * store holds that is not a list of `{ url }` sends nothing.
 */
function sentAttachments(attachments: unknown): CommentAttachment[] | undefined {
  if (!Array.isArray(attachments)) return undefined;
  const urls = attachments.flatMap((attachment: unknown) =>
    typeof attachment === "object" &&
    attachment !== null &&
    "url" in attachment &&
    typeof attachment.url === "string" &&
    attachment.url.length > 0
      ? [{ url: attachment.url }]
      : [],
  );
  return urls.length > 0 ? urls : undefined;
}

/** A comment's documented fields. Never mutates the input. */
export function commentFields(comment: CommentRecord): CommentFields {
  const { attachments, ...fields } = pick(comment, COMMENT_FIELDS);
  const sent = sentAttachments(attachments);
  return sent ? { ...fields, attachments: sent } : fields;
}

/**
 * A feedback's documented fields, its annotations' and its comments' too.
 * A store without comments leaves the thread out, and so does this. Never
 * mutates the input: hooks and webhooks receive the same record object.
 */
export function feedbackFields(feedback: FeedbackRecord): FeedbackFields {
  const { annotations, comments } = feedback;
  return {
    ...pick<FeedbackOwnFields, typeof FEEDBACK_FIELDS>(feedback, FEEDBACK_FIELDS),
    annotations: annotations.map((annotation) => pick(annotation, ANNOTATION_FIELDS)),
    ...(comments && { comments: comments.map(commentFields) }),
  };
}
