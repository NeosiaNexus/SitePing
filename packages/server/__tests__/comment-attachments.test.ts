import { MemoryStore } from "@siteping/adapter-memory";
import {
  COMMENT_ATTACHMENT_MAX_LENGTH,
  type CommentResponse,
  type FeedbackResponse,
  type FeedbackResponseList,
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  MAX_COMMENT_ATTACHMENTS,
  MAX_COMMENTS_PER_FEEDBACK,
  type SitepingStore,
} from "@siteping/core";
import { describe, expect, it, vi } from "vitest";
import { createSitepingHandler, type SitepingHandler } from "../src/index.js";
import { buildDeliveryPayload } from "../src/webhooks.js";
import { validPayloadNoAnnotations } from "./fixtures.js";

const ENDPOINT = "http://localhost/api/siteping";
const PROJECT = validPayloadNoAnnotations.projectName;
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function post(body: unknown): Request {
  return new Request(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

let clientIds = 0;

function reply(feedbackId: string, overrides: Record<string, unknown> = {}) {
  clientIds += 1;
  return {
    projectName: PROJECT,
    feedbackId,
    body: "Here is what it looks like on my phone",
    authorName: "Bob",
    authorEmail: "bob@example.com",
    authorRole: "client",
    clientId: `attached-${clientIds}`,
    ...overrides,
  };
}

async function feedback(handler: SitepingHandler): Promise<FeedbackResponse> {
  const response = await handler.POST(post({ ...validPayloadNoAnnotations, clientId: `fb-${++clientIds}` }));
  expect(response.status).toBe(201);
  return (await response.json()) as FeedbackResponse;
}

async function list(handler: SitepingHandler): Promise<FeedbackResponseList> {
  const response = await handler.GET(new Request(`${ENDPOINT}?projectName=${PROJECT}`));
  expect(response.status).toBe(200);
  return (await response.json()) as FeedbackResponseList;
}

describe("comment attachments — HTTP", () => {
  it("stores a reply's images and serves them on the reply and in the thread", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore() });
    const fb = await feedback(handler);

    const response = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }, { dataUrl: PNG }] })));
    expect(response.status).toBe(201);
    const comment = (await response.json()) as CommentResponse;

    expect(comment.attachments).toEqual([{ url: PNG }, { url: PNG }]);
    const listed = await list(handler);
    expect(listed.capabilities?.commentAttachments).toBe(true);
    expect(listed.feedbacks[0]?.comments?.[0]?.attachments).toEqual([{ url: PNG }, { url: PNG }]);
  });

  it("leaves the key out for a reply without images, and treats [] as none", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore() });
    const fb = await feedback(handler);

    const plain = (await (await handler.POST(post(reply(fb.id)))).json()) as CommentResponse;
    const empty = (await (await handler.POST(post(reply(fb.id, { attachments: [] })))).json()) as CommentResponse;

    expect(plain).not.toHaveProperty("attachments");
    expect(empty).not.toHaveProperty("attachments");
  });

  it("never sends a stored null, nor an attachment's own keys", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });
    const fb = await feedback(handler);
    const stored = await store.addComment(fb.id, {
      body: "x",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      authorRole: "client",
      clientId: "legacy",
    });
    // A SQL row reads NULL; a custom store may keep keys of its own on each image.
    Object.assign(stored, { attachments: null });
    const other = await store.addComment(fb.id, {
      body: "y",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      authorRole: "client",
      clientId: "keyed",
      attachments: [{ dataUrl: PNG }],
    });
    Object.assign(other.attachments?.[0] ?? {}, { internal: "s3://bucket/key" });

    const thread = (await list(handler)).feedbacks[0]?.comments ?? [];
    expect(thread[0]).not.toHaveProperty("attachments");
    expect(thread[1]?.attachments).toEqual([{ url: PNG }]);
  });

  it.each([
    [
      "more than the cap",
      { attachments: Array.from({ length: MAX_COMMENT_ATTACHMENTS + 1 }, () => ({ dataUrl: PNG })) },
    ],
    ["an SVG", { attachments: [{ dataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }] }],
    ["a remote URL", { attachments: [{ dataUrl: "https://example.com/a.png" }] }],
    ["a body that is not base64", { attachments: [{ dataUrl: "data:image/png;base64,<script>" }] }],
    [
      "an image over the cap",
      { attachments: [{ dataUrl: `data:image/png;base64,${"A".repeat(COMMENT_ATTACHMENT_MAX_LENGTH)}` }] },
    ],
    [
      "images over the total cap",
      { attachments: Array.from({ length: 2 }, () => ({ dataUrl: `data:image/png;base64,${"A".repeat(1_100_000)}` })) },
    ],
  ])("refuses %s with a 400 and stores nothing", async (_case, overrides) => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store, maxBodyBytes: 8 * 1024 * 1024 });
    const fb = await feedback(handler);

    const response = await handler.POST(post(reply(fb.id, overrides)));

    expect(response.status).toBe(400);
    expect((await store.findByClientId(fb.id))?.comments ?? []).toEqual([]);
  });

  it("answers 501 and stores nothing when the store keeps no images, and advertises none", async () => {
    const store = new MemoryStore();
    Object.defineProperty(store, "commentAttachments", { value: undefined });
    const addComment = vi.spyOn(store, "addCommentIfAbsent");
    const handler = createSitepingHandler({ store: store as SitepingStore });
    const fb = await feedback(handler);

    const refused = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })));
    const accepted = await handler.POST(post(reply(fb.id)));

    expect(refused.status).toBe(501);
    expect(accepted.status).toBe(201);
    expect(addComment).toHaveBeenCalledTimes(1);
    expect((await list(handler)).capabilities?.commentAttachments).toBe(false);
  });

  it("turns images off with `commentAttachments: false`", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store, commentAttachments: false });
    const fb = await feedback(handler);

    const refused = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })));

    expect(refused.status).toBe(501);
    expect((await list(handler)).capabilities?.commentAttachments).toBe(false);
    expect((await list(handler)).feedbacks[0]?.comments).toEqual([]);
  });

  it("lets beforeComment drop the images", async () => {
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      beforeComment: ({ attachments: _dropped, ...input }) => input,
    });
    const fb = await feedback(handler);

    const response = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })));

    expect(response.status).toBe(201);
    expect(await response.json()).not.toHaveProperty("attachments");
  });

  it(`answers 409 past ${MAX_ATTACHED_COMMENTS_PER_FEEDBACK} client replies with images, and still takes one without`, async () => {
    const handler = createSitepingHandler({ store: new MemoryStore() });
    const fb = await feedback(handler);
    for (let i = 0; i < MAX_ATTACHED_COMMENTS_PER_FEEDBACK; i++) {
      expect((await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })))).status).toBe(201);
    }

    const refused = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })));
    const plain = await handler.POST(post(reply(fb.id)));

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: expect.stringContaining("with attachments") });
    expect(plain.status).toBe(201);
  });

  it("answers a full thread's 409, not the images', when a reply with images meets the reply cap", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });
    const fb = await feedback(handler);
    for (let i = 0; i < MAX_COMMENTS_PER_FEEDBACK; i++) {
      await store.addComment(fb.id, {
        body: "x",
        authorName: "B",
        authorEmail: "b@example.com",
        authorRole: "client",
        clientId: `filler-${i}`,
      });
    }

    const refused = await handler.POST(post(reply(fb.id, { attachments: [{ dataUrl: PNG }] })));

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: expect.not.stringContaining("with attachments") });
  });

  it("says how many images a reply carries in Slack and Discord, never their URLs", () => {
    const comment = {
      id: "c-1",
      feedbackId: "fb-1",
      projectName: PROJECT,
      body: "See attached",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      authorRole: "client" as const,
      clientId: "c-client",
      createdAt: new Date("2026-05-14T10:00:00Z"),
      attachments: [{ url: PNG }, { url: PNG }],
    };

    const slack = JSON.stringify(buildDeliveryPayload("slack", { event: "comment.created", comment }));
    const discord = JSON.stringify(buildDeliveryPayload("discord", { event: "comment.created", comment }));
    const generic = buildDeliveryPayload("generic", { event: "comment.created", comment });

    expect(slack).toContain("2 images attached");
    expect(discord).toContain("2 images attached");
    expect(slack).not.toContain("base64");
    expect(discord).not.toContain("base64");
    expect(generic).toMatchObject({ attachments: [{ url: PNG }, { url: PNG }] });
    const plain = { ...comment, attachments: null };
    expect(JSON.stringify(buildDeliveryPayload("slack", { event: "comment.created", comment: plain }))).not.toContain(
      "Attachments",
    );
  });
});
