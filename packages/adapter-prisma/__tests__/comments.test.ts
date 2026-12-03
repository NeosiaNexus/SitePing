import type { CommentCreateInput, FeedbackResponse, FeedbackResponseList, ScreenshotStorage } from "@siteping/core";
import { testCommentAttachmentStorage } from "@siteping/core/testing";
import { describe, expect, it, vi } from "vitest";
import { createSitepingHandler, PrismaStore } from "../src/index.js";
import { fakePrisma } from "./fake-prisma.js";
import { validPayloadNoAnnotations } from "./fixtures.js";

// The comment contract itself runs in the conformance suite (prisma-store.test.ts);
// these lock what is Prisma-specific: a client generated before the
// `SitepingComment` model existed.

const ENDPOINT = "http://localhost/api/siteping";

function post(body: unknown): Request {
  return new Request(ENDPOINT, { method: "POST", body: JSON.stringify(body) });
}

describe("PrismaStore — comment capability", () => {
  it("offers addComment and deleteComment only when the client has the SitepingComment delegate", () => {
    const current = new PrismaStore(fakePrisma());
    const beforeThreads = new PrismaStore(fakePrisma({ comments: false }));

    expect(current.addComment).toBeTypeOf("function");
    expect(current.addCommentIfAbsent).toBeTypeOf("function");
    expect(current.deleteComment).toBeTypeOf("function");
    expect(beforeThreads.addComment).toBeUndefined();
    expect(beforeThreads.addCommentIfAbsent).toBeUndefined();
    expect(beforeThreads.deleteComment).toBeUndefined();
  });

  it("never derives addCommentIfAbsent beside a subclass's own addComment, which it would bypass", () => {
    class LegacyThreadedStore extends PrismaStore {}
    const addComment = vi.fn();
    Object.assign(LegacyThreadedStore.prototype, { addComment });

    const store = new LegacyThreadedStore(fakePrisma());

    expect(store.addComment).toBe(addComment);
    expect(store.addCommentIfAbsent).toBeUndefined();
  });

  it("builds addComment on a subclass's own addCommentIfAbsent", async () => {
    class ReportingStore extends PrismaStore {}
    const comment = { id: "c1", feedbackId: "f1" };
    const addCommentIfAbsent = vi.fn().mockResolvedValue({ comment, created: true });
    Object.assign(ReportingStore.prototype, { addCommentIfAbsent });

    const store = new ReportingStore(fakePrisma());
    const input = { body: "b", authorName: "a", authorEmail: "", authorRole: "team" as const, clientId: "k" };

    await expect(store.addComment?.("f1", input)).resolves.toBe(comment);
    expect(addCommentIfAbsent).toHaveBeenCalledWith("f1", input);
  });

  it("keeps the comment methods a subclass defines, with the delegate or without", async () => {
    class ThreadedStore extends PrismaStore {}
    const addComment = vi.fn();
    const deleteComment = vi.fn();
    // Where a subclass's methods live — TypeScript types PrismaStore's as properties, so this is how JavaScript defines them.
    Object.assign(ThreadedStore.prototype, { addComment, deleteComment });

    for (const client of [fakePrisma(), fakePrisma({ comments: false })]) {
      const store = new ThreadedStore(client);
      expect(store.addComment).toBe(addComment);
      expect(store.deleteComment).toBe(deleteComment);
    }
    const handler = createSitepingHandler({ store: new ThreadedStore(fakePrisma({ comments: false })) });
    const listed = (await (await handler.GET(new Request(`${ENDPOINT}?projectName=p`))).json()) as FeedbackResponseList;
    expect(listed.capabilities).toEqual({ comments: true, deleteComments: true, commentAttachments: false });
  });

  it("reads the thread only from a client that has the model", async () => {
    const current = fakePrisma();
    const beforeThreads = fakePrisma({ comments: false });
    const currentRead = vi.spyOn(current.sitepingFeedback, "findMany");
    const legacyRead = vi.spyOn(beforeThreads.sitepingFeedback, "findMany");

    await new PrismaStore(current).getFeedbacks({ projectName: "p" });
    await new PrismaStore(beforeThreads).getFeedbacks({ projectName: "p" });

    const oldestFirst = { orderBy: [{ createdAt: "asc" }, { id: "asc" }] };
    expect(currentRead.mock.calls[0]?.[0]).toHaveProperty("include", {
      annotations: oldestFirst,
      comments: oldestFirst,
    });
    // An unknown relation in `include` is a PrismaClientValidationError on every read.
    expect(legacyRead.mock.calls[0]?.[0]).toHaveProperty("include", { annotations: oldestFirst });
  });
});

describe("createSitepingHandler — a schema synced before threads", () => {
  it("keeps serving feedbacks with empty threads and answers comment posts with 501", async () => {
    const handler = createSitepingHandler({ prisma: fakePrisma({ comments: false }) });
    const created = await handler.POST(post(validPayloadNoAnnotations));
    const feedback = (await created.json()) as FeedbackResponse;

    const comment = await handler.POST(
      post({
        projectName: validPayloadNoAnnotations.projectName,
        feedbackId: feedback.id,
        body: "Anyone there?",
        authorName: "Alice",
        authorEmail: "alice@example.com",
        clientId: "comment-1",
      }),
    );
    const listed = (await (
      await handler.GET(new Request(`${ENDPOINT}?projectName=${validPayloadNoAnnotations.projectName}`))
    ).json()) as FeedbackResponseList;

    expect(comment.status).toBe(501);
    expect(listed.capabilities).toEqual({ comments: false, deleteComments: false, commentAttachments: false });
    expect(listed.feedbacks[0]?.comments).toEqual([]);
  });
});

describe("PrismaStore — comment attachments", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgo=";
  const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
  let seq = 0;

  testCommentAttachmentStorage(() => {
    const prisma = fakePrisma();
    return { createStore: (opts) => new PrismaStore(prisma, opts) as never };
  });

  const fbInput = (clientId: string, projectName = "p") => ({
    ...validPayloadNoAnnotations,
    annotations: [],
    projectName,
    clientId,
    status: "open" as const,
  });
  const reply = (overrides: Partial<CommentCreateInput> = {}): CommentCreateInput => ({
    body: "See attached",
    authorName: "Bob",
    authorEmail: "bob@example.com",
    authorRole: "client",
    clientId: `reply-${++seq}`,
    ...overrides,
  });

  it("detects the column, honors options & subclasses, and avoids the column on legacy clients", async () => {
    for (const [clientOpts, storeOpts, expected] of [
      [{}, {}, true],
      [{ commentAttachments: false }, {}, false],
      [{ comments: false }, {}, false],
      [{ dataModel: false }, {}, false],
      [{ dataModel: false }, { commentAttachments: true }, true],
      [{}, { commentAttachments: false }, false],
      [{ comments: false }, { commentAttachments: true }, false],
    ] as const) {
      expect(new PrismaStore(fakePrisma(clientOpts), storeOpts).commentAttachments).toBe(expected);
    }

    class Sub extends PrismaStore {}
    Object.assign(Sub.prototype, { addComment: vi.fn() });
    expect(new Sub(fakePrisma()).commentAttachments).toBe(false);

    for (const [opts, client, expected] of [
      [{}, fakePrisma(), true],
      [{ commentAttachments: false }, fakePrisma(), false],
      [{ commentAttachments: true }, fakePrisma({ dataModel: false }), true],
      [{}, fakePrisma({ commentAttachments: false }), false],
    ] as const) {
      const res = await createSitepingHandler({ prisma: client, ...opts }).GET(
        new Request(`${ENDPOINT}?projectName=p`),
      );
      expect(((await res.json()) as FeedbackResponseList).capabilities?.commentAttachments).toBe(expected);
    }

    const legacy = fakePrisma({ commentAttachments: false });
    const upload = vi.fn();
    const store = new PrismaStore(legacy, { screenshotStorage: { upload } });
    const create = vi.spyOn(legacy.sitepingComment!, "create");
    const fb = await store.createFeedback(fbInput("legacy"));
    const c = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }));
    expect(c).not.toHaveProperty("attachments");
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("data.attachments");
    expect(upload).not.toHaveBeenCalled();
    await store.deleteComment?.(fb.id, c?.id ?? "");
    await store.deleteFeedback(fb.id);
    await store.deleteAllFeedbacks("p");
  });

  it("handles empty omission, insert/post-commit errors, switched-off cleanup, MySQL collation, no-delete-hook, and DbNull", async () => {
    const held = new Set<string>();
    let n = 0;
    const storage = {
      upload: vi.fn(async (_d: string, ctx: { feedbackId: string }) => {
        const url = `https://cdn.example.com/${ctx.feedbackId}/${++n}`;
        held.add(url);
        return { url };
      }),
      delete: vi.fn(async (url: string) => void held.delete(url)),
    } satisfies ScreenshotStorage;

    const prisma = fakePrisma({ mysqlCollation: true });
    const store = new PrismaStore(prisma, { screenshotStorage: storage });
    const create = vi.spyOn(prisma.sitepingComment!, "create");
    const fb = await store.createFeedback(fbInput("f1", "acme"));
    await store.createFeedback(fbInput("lookalike", "ACME "));
    await store.addComment?.(fb.id, reply());
    await store.addComment?.(fb.id, reply({ attachments: [] }));
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("data.attachments");
    expect(create.mock.calls[1]?.[0]).not.toHaveProperty("data.attachments");

    // Insert error discards upload; post-commit driver error keeps upload.
    const origCreate = prisma.sitepingComment!.create.bind(prisma.sitepingComment!);
    const err = new Error("reset");
    vi.spyOn(prisma.sitepingComment!, "create").mockRejectedValueOnce(err);
    await expect(store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toBe(err);
    expect(held.size).toBe(0);
    prisma.sitepingComment!.create = async (args: unknown) => {
      await origCreate(args as never);
      throw new Error("after commit");
    };
    await expect(store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: PNG }] }))).rejects.toThrow();
    expect(held.size).toBe(1);
    prisma.sitepingComment!.create = origCreate;

    // Switched-off store still deletes old images; lookalike-collation deleteAllFeedbacks cleans up project images.
    const c1 = await store.addComment?.(fb.id, reply({ attachments: [{ dataUrl: JPEG }] }));
    await new PrismaStore(prisma, { screenshotStorage: storage, commentAttachments: false }).deleteComment?.(
      fb.id,
      c1?.id ?? "",
    );
    expect(held.size).toBe(1);
    await store.deleteAllFeedbacks("acme");
    expect(held.size).toBe(0);

    // Without delete hook: skips reading attachments; fake Prisma rejects plain null on JSON columns.
    const noHookPrisma = fakePrisma();
    const noHook = new PrismaStore(noHookPrisma, {
      screenshotStorage: { upload: async () => ({ url: "https://x/1" }) },
    });
    const fb2 = await noHook.createFeedback(fbInput("no-hook"));
    const c2 = await noHook.addComment?.(fb2.id, reply({ attachments: [{ dataUrl: PNG }] }));
    const findMany = vi.spyOn(noHookPrisma.sitepingComment!, "findMany");
    const del = vi.spyOn(noHookPrisma.sitepingFeedback, "delete");
    await noHook.deleteComment?.(fb2.id, c2?.id ?? "");
    await noHook.deleteFeedback(fb2.id);
    await noHook.deleteAllFeedbacks("p");
    expect(findMany).not.toHaveBeenCalled();
    expect(del.mock.calls[0]?.[0]).not.toHaveProperty("include");
    await expect(
      noHookPrisma.sitepingComment?.findMany({ where: { attachments: { not: null } }, select: { attachments: true } }),
    ).rejects.toThrow(/DbNull/);
    await expect(noHookPrisma.sitepingFeedback.count({ where: { diagnostics: null } })).rejects.toThrow(/DbNull/);
  });
});
