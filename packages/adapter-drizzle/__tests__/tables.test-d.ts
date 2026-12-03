import type { AnnotationRecord, CommentAttachment, CommentRecord, FeedbackRecord } from "@siteping/core";
import { expectTypeOf, test } from "vitest";
import type { LibSQLSitepingStoreOptions, SitepingSqliteTables } from "../src/libsql/index.js";
import type { PgSitepingStoreOptions, SitepingPgTables } from "../src/pg/index.js";

// Rows read back from either dialect must be exactly the core records, so a
// field added to the store contract cannot ship without its column. The tables
// add only internal columns: `creationSequence` on PostgreSQL feedbacks
// (tie-break of "newest first" — SQLite uses its implicit `rowid`), `position`
// on annotations (submission order) and comments (posting order), and
// `messageSearch` on feedbacks (Unicode-lowercased message searched). A
// comment's `attachments` column is the record's optional field made
// required: every row has one, NULL when the reply carries no image.
type FeedbackRow = Omit<FeedbackRecord, "annotations" | "comments">;

test("PostgreSQL tables match the core records", () => {
  type FeedbackSelect = SitepingPgTables["sitepingFeedbacks"]["$inferSelect"];
  type AnnotationSelect = SitepingPgTables["sitepingAnnotations"]["$inferSelect"];
  type CommentSelect = SitepingPgTables["sitepingComments"]["$inferSelect"];
  expectTypeOf<Omit<FeedbackSelect, "creationSequence" | "messageSearch">>().toEqualTypeOf<FeedbackRow>();
  expectTypeOf<FeedbackSelect["creationSequence"]>().toEqualTypeOf<number>();
  expectTypeOf<FeedbackSelect["messageSearch"]>().toEqualTypeOf<string | null>();
  expectTypeOf<Omit<AnnotationSelect, "position">>().toEqualTypeOf<AnnotationRecord>();
  expectTypeOf<AnnotationSelect["position"]>().toEqualTypeOf<number>();
  expectTypeOf<Omit<CommentSelect, "position" | "attachments">>().toEqualTypeOf<Omit<CommentRecord, "attachments">>();
  expectTypeOf<CommentSelect["attachments"]>().toEqualTypeOf<CommentAttachment[] | null>();
  expectTypeOf<CommentSelect["attachments"]>().toExtend<CommentRecord["attachments"]>();
  expectTypeOf<CommentSelect["position"]>().toEqualTypeOf<number>();
});

test("SQLite / libSQL tables match the core records", () => {
  type FeedbackSelect = SitepingSqliteTables["sitepingFeedbacks"]["$inferSelect"];
  type AnnotationSelect = SitepingSqliteTables["sitepingAnnotations"]["$inferSelect"];
  type CommentSelect = SitepingSqliteTables["sitepingComments"]["$inferSelect"];
  expectTypeOf<Omit<FeedbackSelect, "messageSearch">>().toEqualTypeOf<FeedbackRow>();
  expectTypeOf<FeedbackSelect["messageSearch"]>().toEqualTypeOf<string | null>();
  expectTypeOf<Omit<AnnotationSelect, "position">>().toEqualTypeOf<AnnotationRecord>();
  expectTypeOf<AnnotationSelect["position"]>().toEqualTypeOf<number>();
  expectTypeOf<Omit<CommentSelect, "position" | "attachments">>().toEqualTypeOf<Omit<CommentRecord, "attachments">>();
  expectTypeOf<CommentSelect["attachments"]>().toEqualTypeOf<CommentAttachment[] | null>();
  expectTypeOf<CommentSelect["attachments"]>().toExtend<CommentRecord["attachments"]>();
  expectTypeOf<CommentSelect["position"]>().toEqualTypeOf<number>();
});

test("store options accept an explicit undefined, like every other optional option", () => {
  // Under exactOptionalPropertyTypes, spreading an optional `tables` from a
  // caller's own options object must type-check.
  expectTypeOf<{ tables: undefined }>().toExtend<PgSitepingStoreOptions>();
  expectTypeOf<{ tables: undefined }>().toExtend<LibSQLSitepingStoreOptions>();
});
