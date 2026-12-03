import {
  type CommentCreateInput,
  type FeedbackResponseList,
  isStoreLimit,
  isStoreNotFound,
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  type ScreenshotStorage,
  StorePersistenceError,
} from "@siteping/core";
import { describe, expect, it, vi } from "vitest";
import { createSitepingHandler, PrismaStore } from "../src/index.js";
import { fakePrisma } from "./fake-prisma.js";

// The attachment contract itself runs in the conformance suite (prisma-store.test.ts);
// these lock what is Prisma-specific: detecting the column, uploads, and cleanup.

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const JPEG = "data:image/jpeg;base64,/9j/4AAQ";

function feedbackInput(clientId: string, projectName = "p") {
  return {
    projectName,
    type: "bug" as const,
    message: "m",
    status: "open" as const,
    url: "https://example.com/",
    viewport: "1x1",
    userAgent: "ua",
    authorName: "a",
    authorEmail: "a@example.com",
    clientId,
    annotations: [],
  };
}

let commentSeq = 0;
function reply(overrides: Partial<CommentCreateInput> = {}): CommentCreateInput {
  return {
    body: "See attached",
    authorName: "Bob",
    authorEmail: "bob@example.com",
    authorRole: "client",
    clientId: `reply-${++commentSeq}`,
    ...overrides,
  };
}

/**
 * A storage recording what it holds. `inlinePng` hands a PNG back as its own
 * data URL, like an operator's wrapper that keeps some images inline; `failOn`
 * makes the n-th upload throw; `sameUrl` breaks URL ownership.
 */
function recordingStorage({
  failOn,
  inlinePng = false,
  sameUrl = false,
}: {
  failOn?: number;
  inlinePng?: boolean;
  sameUrl?: boolean;
} = {}) {
  const held = new Set<string>();
  let uploads = 0;
  const storage = {
    upload: vi.fn(async (dataUrl: string, ctx: { feedbackId: string; mimeType: string }) => {
      uploads++;
      if (uploads === failOn) throw new Error("S3 down");
      if (inlinePng && ctx.mimeType === "image/png") return { url: dataUrl };
      const url = sameUrl ? "https://cdn.example.com/shared" : `https://cdn.example.com/${ctx.feedbackId}/${uploads}`;
      held.add(url);
      return { url };
    }),
    delete: vi.fn(async (url: string) => {
      held.delete(url);
    }),
  } satisfies ScreenshotStorage;
  return { storage, held };
}

const quiet = { warn: vi.fn() };

describe("PrismaStore — comment attachments capability", () => {
  it("is on when the generated client has SitepingComment.attachments", () => {
    expect(new PrismaStore(fakePrisma()).commentAttachments).toBe(true);
  });

  it("is off for a client generated before the column, or without the comment model", () => {
    expect(new PrismaStore(fakePrisma({ commentAttachments: false })).commentAttachments).toBe(false);
    expect(new PrismaStore(fakePrisma({ comments: false })).commentAttachments).toBe(false);
  });

  it("is off when the client hides its data model, unless the option vouches for the column", () => {
    expect(new PrismaStore(fakePrisma({ dataModel: false })).commentAttachments).toBe(false);
    expect(new PrismaStore(fakePrisma({ dataModel: false }), { commentAttachments: true }).commentAttachments).toBe(
      true,
    );
    expect(new PrismaStore(fakePrisma(), { commentAttachments: false }).commentAttachments).toBe(false);
    // Without the comment model there is nothing to keep them on.
    expect(new PrismaStore(fakePrisma({ comments: false }), { commentAttachments: true }).commentAttachments).toBe(
      false,
    );
  });

  it("is off for a subclass whose own addComment is the write path", () => {
    class LegacyThreadedStore extends PrismaStore {}
    Object.assign(LegacyThreadedStore.prototype, { addComment: vi.fn() });

    expect(new LegacyThreadedStore(fakePrisma()).commentAttachments).toBe(false);
  });

  it("follows the handler's commentAttachments option for the store it builds", async () => {
    const capabilities = async (options: { commentAttachments?: boolean }, client = fakePrisma()) => {
      const handler = createSitepingHandler({ prisma: client, ...options });
      const listed = (await (
        await handler.GET(new Request("http://localhost/api/siteping?projectName=p"))
      ).json()) as FeedbackResponseList;
      return listed.capabilities?.commentAttachments;
    };

    expect(await capabilities({})).toBe(true);
    expect(await capabilities({ commentAttachments: false })).toBe(false);
    expect(await capabilities({ commentAttachments: true }, fakePrisma({ dataModel: false }))).toBe(true);
    expect(await capabilities({}, fakePrisma({ commentAttachments: false }))).toBe(false);
  });
});

describe("PrismaStore — a client generated before the attachments column", () => {
  it("never sends the column, in a write, a read or a delete", async () => {
    const prisma = fakePrisma({ commentAttachments: false });
    const { storage } = recordingStorage();
    const store = new PrismaStore(prisma, { screenshotStorage: storage, logger: quiet });
    const create = vi.spyOn(prisma.sitepingComment as NonNullable<typeof prisma.sitepingComment>, "create");

    const fb = await store.createFeedback(feedbackInput("legacy"));
    const other = await store.createFeedback(feedbackInput("legacy-2"));
    // The server refuses images first (501); a direct caller's are ignored.
    const comment = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));
    await store.addComment?.(other.id, reply());

    expect(comment).not.toHaveProperty("attachments");
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("data.attachments");
    expect(storage.upload).not.toHaveBeenCalled();
    // The fake refuses `attachments` on this client: these would throw if sent.
    await store.deleteComment?.(fb.id, comment?.id ?? "");
    await store.deleteFeedback(fb.id);
    await store.deleteAllFeedbacks("p");
  });
});

describe("PrismaStore — storing a reply's images", () => {
  it("keeps them inline without a storage, warning once", async () => {
    const logger = { warn: vi.fn() };
    const store = new PrismaStore(fakePrisma(), { logger });
    const fb = await store.createFeedback(feedbackInput("inline"));

    const comment = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }, { dataUrl: JPEG }] }));
    await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));

    expect(comment?.attachments).toEqual([{ url: PNG }, { url: JPEG }]);
    expect((await store.findByClientId("inline"))?.comments?.[0]?.attachments).toEqual([{ url: PNG }, { url: JPEG }]);
    const inlineWarnings = logger.warn.mock.calls.filter(([message]) =>
      /no `screenshotStorage` configured/.test(String(message)),
    );
    expect(inlineWarnings).toHaveLength(1);
  });

  it("uploads each image under its feedback, in order, and stores the URLs", async () => {
    const { storage } = recordingStorage();
    const store = new PrismaStore(fakePrisma(), { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("uploaded"));

    const comment = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }, { dataUrl: JPEG }] }));

    expect(storage.upload.mock.calls).toEqual([
      [PNG, { feedbackId: fb.id, mimeType: "image/png" }],
      [JPEG, { feedbackId: fb.id, mimeType: "image/jpeg" }],
    ]);
    expect(comment?.attachments).toEqual([
      { url: `https://cdn.example.com/${fb.id}/1` },
      { url: `https://cdn.example.com/${fb.id}/2` },
    ]);
    expect((await store.findByClientId("uploaded"))?.comments?.[0]?.attachments).toEqual(comment?.attachments);
  });

  it("leaves the attachments key out of a reply without images", async () => {
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { screenshotStorage: recordingStorage().storage });
    const create = vi.spyOn(prisma.sitepingComment as NonNullable<typeof prisma.sitepingComment>, "create");
    const fb = await store.createFeedback(feedbackInput("plain"));

    await store.addComment?.(fb.id, reply());
    await store.addComment?.(fb.id, reply({ attachments: [] }));

    for (const [args] of create.mock.calls) expect(args).not.toHaveProperty("data.attachments");
  });

  it("stores nothing when an upload fails, discarding the images already uploaded", async () => {
    const { storage, held } = recordingStorage({ failOn: 2 });
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("failed"));
    const input = reply({ attachments: [{ dataUrl: PNG }, { dataUrl: PNG }, { dataUrl: PNG }] });

    const error = await store.addComment?.(fb.id, input).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(StorePersistenceError);
    expect((error as Error).cause).toEqual(new Error("S3 down"));
    // Uploads run concurrently: every one that landed is discarded.
    expect(storage.upload).toHaveBeenCalledTimes(3);
    expect(storage.delete).toHaveBeenCalledWith(`https://cdn.example.com/${fb.id}/1`);
    expect(storage.delete).toHaveBeenCalledWith(`https://cdn.example.com/${fb.id}/3`);
    expect(held.size).toBe(0);
    expect(prisma.sitepingComment?.rows).toEqual([]);
    // The same clientId can still be stored on retry.
    await expect(store.addComment?.(fb.id, input)).resolves.toMatchObject({ clientId: input.clientId });
  });

  it("keeps deleting stored images with their comment when new images are turned off", async () => {
    const { storage, held } = recordingStorage();
    const prisma = fakePrisma();
    const writer = new PrismaStore(prisma, { screenshotStorage: storage });
    const fb = await writer.createFeedback(feedbackInput("switched-off"));
    const comment = await writer.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));
    const off = new PrismaStore(prisma, { screenshotStorage: storage, commentAttachments: false });

    expect(off.commentAttachments).toBe(false);
    await off.deleteComment?.(fb.id, comment?.id ?? "");

    expect(held.size).toBe(0);
  });

  it("keeps the images of an insert that committed although the driver reported a failure", async () => {
    const { storage, held } = recordingStorage();
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("committed"));
    const comments = prisma.sitepingComment;
    if (!comments) throw new Error("no comment model");
    const create = comments.create.bind(comments);
    comments.create = async (args: unknown) => {
      await create(args as never);
      throw new Error("connection reset after commit");
    };

    await expect(store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toThrow();

    expect(held.size).toBe(1);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it("uploads nothing for a replayed clientId", async () => {
    const { storage } = recordingStorage();
    const store = new PrismaStore(fakePrisma(), { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("replayed"));
    const input = reply({ attachments: [{ dataUrl: PNG }] });

    const first = await store.addCommentIfAbsent?.(fb.id, input);
    const again = await store.addCommentIfAbsent?.(fb.id, input);

    expect(again).toEqual({ comment: first?.comment, created: false });
    expect(storage.upload).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown feedback before uploading", async () => {
    const { storage } = recordingStorage();
    const store = new PrismaStore(fakePrisma(), { screenshotStorage: storage });

    await expect(store.addComment?.("missing", reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toSatisfy(
      isStoreNotFound,
    );
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("refuses a client reply with images on a full thread before uploading", async () => {
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { logger: quiet });
    const fb = await store.createFeedback(feedbackInput("full"));
    for (let i = 0; i < MAX_ATTACHED_COMMENTS_PER_FEEDBACK; i++) {
      await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));
    }
    const { storage } = recordingStorage();
    // Same rows, now behind a storage.
    const capped = new PrismaStore(prisma, { screenshotStorage: storage });

    await expect(capped.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toSatisfy(
      isStoreLimit,
    );
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("discards the losing attempt's uploads when two posts of one clientId race", async () => {
    const { storage, held } = recordingStorage();
    const store = new PrismaStore(fakePrisma(), { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("raced"));
    const input = reply({ attachments: [{ dataUrl: PNG }, { dataUrl: JPEG }] });

    const outcomes = await Promise.all([
      store.addCommentIfAbsent?.(fb.id, input),
      store.addCommentIfAbsent?.(fb.id, input),
    ]);

    expect(storage.upload).toHaveBeenCalledTimes(4);
    expect(outcomes.map((outcome) => outcome?.created).sort()).toEqual([false, true]);
    const stored = outcomes.find((outcome) => outcome?.created)?.comment;
    expect(outcomes.map((outcome) => outcome?.comment)).toEqual([stored, stored]);
    expect([...held]).toEqual(stored?.attachments?.map((attachment) => attachment.url));
  });

  it("keeps an object the stored comment references when the losing attempt got the same URL", async () => {
    const { storage, held } = recordingStorage({ sameUrl: true });
    const store = new PrismaStore(fakePrisma(), { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("shared"));
    const input = reply({ attachments: [{ dataUrl: PNG }] });

    await Promise.all([store.addCommentIfAbsent?.(fb.id, input), store.addCommentIfAbsent?.(fb.id, input)]);

    expect(storage.delete).not.toHaveBeenCalled();
    expect([...held]).toEqual(["https://cdn.example.com/shared"]);
  });

  it("discards the uploads of a reply whose insert fails", async () => {
    const { storage, held } = recordingStorage();
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { screenshotStorage: storage });
    const fb = await store.createFeedback(feedbackInput("insert-failed"));
    const failure = new Error("connection reset");
    vi.spyOn(prisma.sitepingComment as NonNullable<typeof prisma.sitepingComment>, "create").mockRejectedValueOnce(
      failure,
    );

    await expect(store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toBe(failure);
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(held.size).toBe(0);
  });
});

describe("PrismaStore — discarding a reply's images", () => {
  /** A store whose storage keeps PNGs inline and uploads JPEGs. */
  async function seeded(options: { mysqlCollation?: boolean } = {}) {
    const { storage, held } = recordingStorage({ inlinePng: true });
    const prisma = fakePrisma(options);
    const store = new PrismaStore(prisma, { screenshotStorage: storage });
    const images = [{ dataUrl: PNG }, { dataUrl: JPEG }];
    const fb = await store.createFeedback(feedbackInput("doomed", "acme"));
    const sibling = await store.createFeedback(feedbackInput("sibling", "acme"));
    const outsider = await store.createFeedback(feedbackInput("outsider", "other"));
    const pictured = await store.addComment?.(fb.id, reply({ attachments: images }));
    const team = await store.addComment?.(fb.id, reply({ authorRole: "team", attachments: [{ dataUrl: JPEG }] }));
    await store.addComment?.(fb.id, reply());
    const siblings = await store.addComment?.(sibling.id, reply({ attachments: [{ dataUrl: JPEG }] }));
    await store.addComment?.(outsider.id, reply({ attachments: [{ dataUrl: JPEG }] }));
    const uploaded = (comment: typeof pictured) =>
      (comment?.attachments ?? []).map((a) => a.url).filter((url) => !url.startsWith("data:"));
    return { prisma, store, storage, held, fb, pictured, team, siblings, uploaded };
  }

  it("deleteComment discards that comment's uploaded images only", async () => {
    const { store, storage, fb, pictured, uploaded } = await seeded();

    await store.deleteComment?.(fb.id, pictured?.id ?? "");

    expect(storage.delete.mock.calls.map(([url]) => url)).toEqual(uploaded(pictured));
  });

  it("deleteComment discards nothing for a comment of another thread", async () => {
    const { store, storage, pictured } = await seeded();
    const other = await store.createFeedback(feedbackInput("other-thread", "acme"));

    await expect(store.deleteComment?.(other.id, pictured?.id ?? "")).rejects.toSatisfy(isStoreNotFound);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it("deleteFeedback discards the images of its thread", async () => {
    const { store, storage, fb, pictured, team, uploaded } = await seeded();

    await store.deleteFeedback(fb.id);

    expect(storage.delete.mock.calls.map(([url]) => url).sort()).toEqual(
      [...uploaded(pictured), ...uploaded(team)].sort(),
    );
  });

  it.each([
    ["one deleteMany", { mysqlCollation: false }],
    ["deletes by id (lookalike names)", { mysqlCollation: true }],
  ])("deleteAllFeedbacks discards the project's comment images — %s", async (_label, options) => {
    const { store, storage, held, pictured, team, siblings, uploaded } = await seeded(options);
    if (options.mysqlCollation) await store.createFeedback(feedbackInput("lookalike", "ACME "));

    await store.deleteAllFeedbacks("acme");

    expect(storage.delete.mock.calls.map(([url]) => url).sort()).toEqual(
      [...uploaded(pictured), ...uploaded(team), ...uploaded(siblings)].sort(),
    );
    // The other project's image stays.
    expect(held.size).toBe(1);
  });

  it("reads no images when the storage has no delete hook", async () => {
    const prisma = fakePrisma();
    const store = new PrismaStore(prisma, { screenshotStorage: { upload: async () => ({ url: "https://x/1" }) } });
    const fb = await store.createFeedback(feedbackInput("no-hook"));
    const comment = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));
    const findMany = vi.spyOn(prisma.sitepingComment as NonNullable<typeof prisma.sitepingComment>, "findMany");
    const remove = vi.spyOn(prisma.sitepingFeedback, "delete");

    await store.deleteComment?.(fb.id, comment?.id ?? "");
    await store.deleteFeedback(fb.id);
    await store.deleteAllFeedbacks("p");

    expect(findMany).not.toHaveBeenCalled();
    expect(remove.mock.calls[0]?.[0]).not.toHaveProperty("include");
  });
});

describe("fake Prisma", () => {
  it("refuses a NULL filter on a JSON column, as real Prisma does without Prisma.DbNull", async () => {
    const prisma = fakePrisma();

    await expect(
      prisma.sitepingComment?.findMany({ where: { attachments: { not: null } }, select: { attachments: true } }),
    ).rejects.toThrow(/DbNull/);
    await expect(prisma.sitepingFeedback.count({ where: { diagnostics: null } })).rejects.toThrow(/DbNull/);
  });
});
