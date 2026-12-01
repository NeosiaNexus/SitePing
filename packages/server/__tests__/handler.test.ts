import { MemoryStore } from "@siteping/adapter-memory";
import {
  ANCHOR_ELEMENT_ID_MAX,
  ANCHOR_ELEMENT_TAG_MAX,
  CLIENT_ID_MAX_LENGTH,
  type FeedbackRecord,
  IDENTITY_FIELD_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  SITEPING_PROTOCOL_VERSION,
} from "@siteping/core";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_MAX_BODY_BYTES, MAX_VALIDATION_ISSUES } from "../src/constants.js";
import { createSitepingHandler, type SitepingLogger, type SitepingStore } from "../src/index.js";
import { validAnnotation, validPayloadNoAnnotations } from "./fixtures.js";

const ENDPOINT = "http://localhost/api/siteping";
const API_KEY = "a-secret-key";

function request(method: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(ENDPOINT, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

function listRequest(headers: Record<string, string> = {}): Request {
  return new Request(`${ENDPOINT}?projectName=${validPayloadNoAnnotations.projectName}`, { headers });
}

const silentLogger = () => ({ error: vi.fn<SitepingLogger["error"]>() });

describe("createSitepingHandler — any store", () => {
  it("serves the whole feedback lifecycle over a MemoryStore", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY });
    const auth = { Authorization: `Bearer ${API_KEY}` };

    const created = await handler.POST(request("POST", validPayloadNoAnnotations));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as FeedbackRecord;

    const updated = await handler.PATCH(
      request("PATCH", { id, projectName: validPayloadNoAnnotations.projectName, status: "resolved" }, auth),
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ id, status: "resolved" });

    const listed = (await (await handler.GET(listRequest(auth))).json()) as { feedbacks: FeedbackRecord[] };
    expect(listed.feedbacks).toHaveLength(1);
    expect(listed.feedbacks[0]).not.toHaveProperty("clientId");

    const deleted = await handler.DELETE(
      request("DELETE", { id, projectName: validPayloadNoAnnotations.projectName }, auth),
    );
    expect(await deleted.json()).toEqual({ deleted: true });
  });

  it("stores every optional field a submission carries, and serves the page filters and pages", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });
    const now = "2026-09-29T10:00:00.000Z";
    const extras = {
      screenshotDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      screenshotRegion: { xPct: 0.1, yPct: 0.2, wPct: 0.3, hPct: 0.4 },
      diagnostics: {
        console: [{ level: "error", timestamp: now, message: "boom" }],
        network: [{ url: "https://api.example.com/cart", method: "GET", status: 500, durationMs: 12, timestamp: now }],
      },
    };
    const submit = async (clientId: string, url: string, urlPattern: string | null, more = {}) => {
      const body = { ...validPayloadNoAnnotations, clientId, url, urlPattern, ...more };
      expect((await handler.POST(request("POST", body))).status).toBe(201);
    };
    await submit("a", "/orders/42", "/orders/:id", extras);
    await submit("b", "/orders/43", "/orders/:id");
    await submit("c", "/home", null);
    const page = async (query: string) =>
      (await (
        await handler.GET(new Request(`${ENDPOINT}?projectName=${validPayloadNoAnnotations.projectName}&${query}`))
      ).json()) as { feedbacks: FeedbackRecord[]; total: number };

    const { screenshotDataUrl, ...stored } = extras;
    expect(await store.findByClientId("a")).toMatchObject({
      ...stored,
      url: "/orders/42",
      urlPattern: "/orders/:id",
      screenshotUrl: screenshotDataUrl,
    });
    expect((await page("url=/orders/42")).feedbacks.map((f) => f.url)).toEqual(["/orders/42"]);
    expect((await page("urlPattern=/orders/:id")).total).toBe(2);
    const [first, second] = [await page("page=1&limit=1"), await page("page=2&limit=1")];
    expect([first.total, first.feedbacks.length, second.feedbacks.length]).toEqual([3, 1, 1]);
    expect(second.feedbacks[0]?.id).not.toBe(first.feedbacks[0]?.id);
  });

  it("keeps a submission whose screenshot region has a key it does not know, and stores the region without it", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });
    const region = { xPct: 0.1, yPct: 0.2, wPct: 0.3, hPct: 0.4 };

    // What a later widget may send: the feedback must not be lost against this server.
    const response = await handler.POST(
      request("POST", { ...validPayloadNoAnnotations, screenshotRegion: { ...region, rotation: 90 } }),
    );

    expect(response.status).toBe(201);
    expect((await store.findByClientId(validPayloadNoAnnotations.clientId))?.screenshotRegion).toEqual(region);
  });

  it("refuses to start without a store", () => {
    expect(() => createSitepingHandler({} as { store: SitepingStore })).toThrow(/requires a `store`/);
  });
});

describe("createSitepingHandler: what a store returns beyond the protocol", () => {
  /** A column an operator added to a SitePing table, or a key a custom store keeps. */
  const OWN_COLUMN = { internalNote: "operator-only-note" };

  /** `feedback` as such a store returns it: the extra key on the record, each annotation and each comment. */
  function withOwnColumns(feedback: FeedbackRecord): FeedbackRecord {
    return {
      ...feedback,
      ...OWN_COLUMN,
      annotations: feedback.annotations.map((annotation) => ({ ...annotation, ...OWN_COLUMN })),
      comments: feedback.comments?.map((comment) => ({ ...comment, ...OWN_COLUMN })),
    };
  }

  /** A MemoryStore that answers every read and write with keys of its own, its list page included. */
  function storeWithOwnColumns(): MemoryStore {
    const store = new MemoryStore();
    const create = store.createFeedbackIfAbsent.bind(store);
    const list = store.getFeedbacks.bind(store);
    const update = store.updateFeedback.bind(store);
    const reply = store.addCommentIfAbsent.bind(store);
    store.createFeedbackIfAbsent = async (data) => {
      const outcome = await create(data);
      return { ...outcome, feedback: withOwnColumns(outcome.feedback) };
    };
    store.getFeedbacks = async (query) => {
      const page = await list(query);
      return { ...page, ...OWN_COLUMN, feedbacks: page.feedbacks.map(withOwnColumns) };
    };
    store.updateFeedback = async (id, data) => withOwnColumns(await update(id, data));
    store.addCommentIfAbsent = async (feedbackId, data) => {
      const outcome = await reply(feedbackId, data);
      return { ...outcome, comment: { ...outcome.comment, ...OWN_COLUMN } };
    };
    return store;
  }

  it("sends the documented fields only, on the record, its annotations, its thread and the list", async () => {
    const handler = createSitepingHandler({
      store: storeWithOwnColumns(),
      apiKey: API_KEY,
      // A redaction hook spreads the record it gets, extra keys included.
      presentFeedback: (feedback) => ({ ...feedback, message: feedback.message.trim() }),
    });
    const auth = { Authorization: `Bearer ${API_KEY}` };
    const { projectName } = validPayloadNoAnnotations;

    const created = await handler.POST(
      request("POST", { ...validPayloadNoAnnotations, annotations: [validAnnotation] }),
    );
    const { id } = (await created.clone().json()) as FeedbackRecord;
    const replied = await handler.POST(
      request("POST", {
        projectName,
        feedbackId: id,
        body: "Still broken",
        authorName: "Bob",
        authorEmail: "bob@example.com",
        clientId: "reply-1",
      }),
    );
    const listed = await handler.GET(listRequest(auth));
    const updated = await handler.PATCH(request("PATCH", { id, projectName, status: "resolved" }, auth));

    for (const response of [created, replied, listed.clone(), updated.clone()]) {
      expect(response.status).toBeLessThan(300);
      expect(await response.text()).not.toContain(OWN_COLUMN.internalNote);
    }
    // Still every documented field: the annotation and the reply went out, without their extra keys.
    const page = (await listed.json()) as { feedbacks: FeedbackRecord[] };
    for (const feedback of [page.feedbacks[0], (await updated.json()) as FeedbackRecord]) {
      expect(feedback?.annotations).toEqual([
        expect.objectContaining({ cssSelector: validAnnotation.anchor.cssSelector }),
      ]);
      expect(feedback?.comments).toEqual([expect.objectContaining({ body: "Still broken" })]);
    }
  });
});

describe("createSitepingHandler — apiKey", () => {
  it("rejects a wrong key of the same byte length as the real one", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY });
    const sameLengthKey = `${API_KEY.slice(0, -1)}X`;

    const response = await handler.GET(listRequest({ Authorization: `Bearer ${sameLengthKey}` }));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it.each([
    "Bearer",
    "Bearer ",
    "B",
    `Bearer ${API_KEY.slice(0, -1)}`,
    `Bearer ${API_KEY}x`,
    `Bearer x${API_KEY.slice(1)}`,
    // Same length, same last byte as the key.
    `Bearer ${"x".repeat(API_KEY.length - 1)}${API_KEY.slice(-1)}`,
  ])("refuses Authorization %j, reading nothing and deleting nothing", async (authorization) => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store, apiKey: API_KEY });
    await handler.POST(request("POST", validPayloadNoAnnotations));

    const list = await handler.GET(listRequest({ Authorization: authorization }));
    const wipe = await handler.DELETE(
      request(
        "DELETE",
        { projectName: validPayloadNoAnnotations.projectName, deleteAll: true },
        { Authorization: authorization },
      ),
    );

    expect([list.status, wipe.status]).toEqual([401, 401]);
    expect((await store.getFeedbacks({ projectName: validPayloadNoAnnotations.projectName })).total).toBe(1);
  });

  it("vouches for no Bearer at all when no apiKey is set, `Bearer undefined` included", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });
    const bearer = { Authorization: "Bearer undefined" };
    const { id } = (await (await handler.POST(request("POST", validPayloadNoAnnotations))).json()) as FeedbackRecord;

    const reply = await handler.POST(
      request(
        "POST",
        {
          projectName: validPayloadNoAnnotations.projectName,
          feedbackId: id,
          body: "Fixed",
          authorName: "Eve",
          authorEmail: "eve@example.com",
          authorRole: "team",
          clientId: "reply-1",
        },
        bearer,
      ),
    );
    const listed = (await (await handler.GET(listRequest(bearer))).json()) as { feedbacks: FeedbackRecord[] };

    expect(((await reply.json()) as { authorRole: string }).authorRole).toBe("client");
    expect(listed.feedbacks[0]?.authorEmail).toBe("");
  });

  it("refuses to start in production without an apiKey, naming the ways out", () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(() => createSitepingHandler({ store: new MemoryStore() })).toThrow(
        /createSitepingHandler: apiKey is required in production/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("createSitepingHandler — validation errors", () => {
  const many = (length: number) => Array.from({ length }, () => ({}));

  it.each<[string, Record<string, unknown>]>([
    ["annotations", { annotations: many(10_000) }],
    ["diagnostics.console", { diagnostics: { console: many(10_000), network: [] } }],
    ["diagnostics.network", { diagnostics: { console: [], network: many(10_000) } }],
  ])("refuses an oversized %s on its length alone, in one issue", async (field, overrides) => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY });

    const response = await handler.POST(request("POST", { ...validPayloadNoAnnotations, ...overrides }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ errors: [{ field, message: expect.stringMatching(/^Too big/) }] });
  });

  it("refuses an oversized statuses filter on its length alone", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore() });
    const statuses = Array.from({ length: 4000 }, () => "x").join(",");

    const response = await handler.GET(
      new Request(`${ENDPOINT}?projectName=${validPayloadNoAnnotations.projectName}&statuses=${statuses}`),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      errors: [{ field: "statuses", message: expect.stringMatching(/^Too big/) }],
    });
  });

  it(`lists at most ${MAX_VALIDATION_ISSUES} issues`, async () => {
    const handler = createSitepingHandler({ store: new MemoryStore() });

    // Fifty empty annotations: a missing field each, twenty-odd per annotation.
    const response = await handler.POST(request("POST", { ...validPayloadNoAnnotations, annotations: many(50) }));

    expect(response.status).toBe(400);
    const { errors } = (await response.json()) as { errors: unknown[] };
    expect(errors).toHaveLength(MAX_VALIDATION_ISSUES);
  });
});

describe("createSitepingHandler — screenshots", () => {
  it.each([
    "https://attacker.example/beacon.gif",
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz4=",
  ])("refuses %s as a screenshot, which a store would serve verbatim as its URL", async (screenshotDataUrl) => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store });

    const response = await handler.POST(request("POST", { ...validPayloadNoAnnotations, screenshotDataUrl }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      errors: [{ field: "screenshotDataUrl", message: "screenshotDataUrl must be a data:image/* base64 URL" }],
    });
    expect((await store.getFeedbacks({ projectName: validPayloadNoAnnotations.projectName })).total).toBe(0);
  });
});

describe("createSitepingHandler — request body size", () => {
  const CHUNK_BYTES = 64 * 1024;
  const encode = (body: unknown) => new TextEncoder().encode(JSON.stringify(body));
  const text = (length: number) => "a".repeat(length);

  /** A request whose body streams in `CHUNK_BYTES` at a time, counting the bytes the handler pulls. */
  function streamed(method: string, bytes: Uint8Array, headers: Record<string, string> = {}) {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled >= bytes.length) return controller.close();
        const chunk = bytes.subarray(pulled, pulled + CHUNK_BYTES);
        pulled += chunk.length;
        controller.enqueue(chunk);
      },
    });
    // `duplex` is required for a streamed body, and missing from TypeScript's RequestInit.
    const init = { method, headers, body, duplex: "half" } as RequestInit;
    return { request: new Request(ENDPOINT, init), pulled: () => pulled };
  }

  /** A submission twice the default cap, in a field the validation would only refuse once parsed. */
  const oversized = () => encode({ ...validPayloadNoAnnotations, message: text(2 * DEFAULT_MAX_BODY_BYTES) });

  /** The largest submission the validation accepts: every field at its cap. */
  function largestSubmission() {
    const annotation = {
      ...validAnnotation,
      anchor: {
        cssSelector: text(2000),
        xpath: text(2000),
        textSnippet: text(500),
        elementTag: text(ANCHOR_ELEMENT_TAG_MAX),
        elementId: text(ANCHOR_ELEMENT_ID_MAX),
        textPrefix: text(200),
        textSuffix: text(200),
        fingerprint: text(200),
        neighborText: text(500),
        anchorKey: text(200),
      },
    };
    return {
      projectName: text(PROJECT_NAME_MAX_LENGTH),
      type: "question",
      message: text(5000),
      url: text(2000),
      urlPattern: text(2000),
      viewport: text(50),
      userAgent: text(500),
      authorName: text(IDENTITY_FIELD_MAX_LENGTH),
      authorEmail: `${text(64)}@${text(63)}.${text(63)}.de`,
      annotations: Array.from({ length: 50 }, () => annotation),
      clientId: text(CLIENT_ID_MAX_LENGTH),
      screenshotDataUrl: `data:image/jpeg;base64,${text(1_500_000 - 23)}`,
      screenshotRegion: { xPct: 0, yPct: 0, wPct: 1, hPct: 1 },
      diagnostics: {
        console: Array.from({ length: 50 }, () => ({ level: "error", timestamp: text(50), message: text(600) })),
        network: Array.from({ length: 20 }, () => ({
          url: text(2000),
          method: text(20),
          status: 599,
          durationMs: 600_000,
          timestamp: text(50),
        })),
      },
    };
  }

  it("refuses a body whose Content-Length is over the cap before reading it", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY });
    const bytes = oversized();
    const auth = { Authorization: `Bearer ${API_KEY}` };

    for (const method of ["POST", "PATCH", "DELETE"] as const) {
      const { request, pulled } = streamed(method, bytes, { ...auth, "Content-Length": String(bytes.length) });

      const response = await handler[method](request);

      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({ error: "Request body too large" });
      // A stream may queue its first chunk before anyone reads it.
      expect(pulled()).toBeLessThanOrEqual(CHUNK_BYTES);
    }
  });

  it("stops reading a body of unknown length once it passes the cap", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({ store, apiKey: API_KEY });
    const bytes = oversized();
    const { request, pulled } = streamed("POST", bytes);

    const response = await handler.POST(request);

    expect(response.status).toBe(413);
    // The chunk that crosses the cap, and the next one the stream queues ahead.
    expect(pulled()).toBeLessThanOrEqual(DEFAULT_MAX_BODY_BYTES + 2 * CHUNK_BYTES);
    expect((await store.getFeedbacks({ projectName: validPayloadNoAnnotations.projectName })).total).toBe(0);
  });

  it("accepts the largest submission the validation accepts, which the default cap holds twice", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY });
    const bytes = encode(largestSubmission());
    const { request } = streamed("POST", bytes, { "Content-Length": String(bytes.length) });

    const response = await handler.POST(request);

    expect(response.status).toBe(201);
    expect(bytes.length * 2).toBeLessThanOrEqual(DEFAULT_MAX_BODY_BYTES);
  });

  it("answers the 413 with the request's CORS headers, and takes another cap through maxBodyBytes", async () => {
    const origin = "https://client-site.example";
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      allowedOrigins: [origin],
      maxBodyBytes: 1000,
    });

    const small = await handler.POST(request("POST", validPayloadNoAnnotations, { Origin: origin }));
    const large = await handler.POST(
      request("POST", { ...validPayloadNoAnnotations, clientId: "uuid-456", message: text(1000) }, { Origin: origin }),
    );

    expect(small.status).toBe(201);
    expect(large.status).toBe(413);
    expect(large.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses to start with maxBodyBytes %s", (value) => {
    expect(() => createSitepingHandler({ store: new MemoryStore(), maxBodyBytes: value })).toThrow(
      /`maxBodyBytes` must be a positive integer/,
    );
  });
});

describe("createSitepingHandler — failure reporting", () => {
  /** A store whose reads fail with `error`, the way a missing table surfaces. */
  function failingStore(error: unknown): SitepingStore {
    const store = new MemoryStore();
    store.getFeedbacks = () => Promise.reject(error);
    return store;
  }

  it("reports a store failure to the logger with its request context, never the query", async () => {
    const failure = new Error("connection refused");
    const logger = silentLogger();
    const handler = createSitepingHandler({ store: failingStore(failure), logger });

    const response = await handler.GET(listRequest());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal server error" });
    expect(logger.error).toHaveBeenCalledWith("[siteping] Failed to fetch feedbacks", {
      error: failure,
      method: "GET",
      path: "/api/siteping",
    });
  });

  it("answers a logged, CORS-readable 500 when a status change, a comment delete or an answer fails", async () => {
    const failure = new Error("connection reset");
    const origin = "https://client-site.example";
    const fromOrigin = { Origin: origin };
    const store = new MemoryStore();
    const logger = silentLogger();
    let presentationFails = false;
    const handler = createSitepingHandler({
      store,
      logger,
      allowedOrigins: [origin],
      requireAuthForDestructive: false,
      presentFeedback: (feedback) => {
        if (presentationFails) throw failure;
        return feedback;
      },
    });
    const { projectName } = validPayloadNoAnnotations;
    const { id } = (await (await handler.POST(request("POST", validPayloadNoAnnotations))).json()) as FeedbackRecord;
    const comment = await store.addComment(id, {
      body: "b",
      authorName: "a",
      authorEmail: "",
      authorRole: "client",
      clientId: "reply-1",
    });
    store.updateFeedback = () => Promise.reject(failure);
    store.deleteComment = () => Promise.reject(failure);

    const patched = await handler.PATCH(request("PATCH", { id, projectName, status: "resolved" }, fromOrigin));
    const uncommented = await handler.DELETE(
      request("DELETE", { projectName, feedbackId: id, commentId: comment.id }, fromOrigin),
    );
    presentationFails = true;
    const posted = await handler.POST(
      request("POST", { ...validPayloadNoAnnotations, clientId: "uuid-456" }, fromOrigin),
    );

    for (const [response, message, method] of [
      [patched, "[siteping] Failed to update feedback", "PATCH"],
      [uncommented, "[siteping] Failed to delete comment", "DELETE"],
      [posted, "[siteping] Failed to create feedback", "POST"],
    ] as const) {
      expect(response.status).toBe(500);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      // A cookie-authenticated widget reads nothing without it.
      expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
      expect(await response.json()).toEqual({ error: "Internal server error" });
      expect(logger.error).toHaveBeenCalledWith(message, { error: failure, method, path: "/api/siteping" });
    }
    // The POST stored its feedback: only the answer failed.
    expect(await store.findByClientId("uuid-456")).not.toBeNull();
  });

  it("answers describeError's hint, and the generic message when it has none", async () => {
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const describeError = (error: unknown) => (error === missingTable ? "Run the SitePing migrations" : undefined);

    const described = createSitepingHandler({
      store: failingStore(missingTable),
      logger: silentLogger(),
      describeError,
    });
    const undescribed = createSitepingHandler({
      store: failingStore(new Error("other")),
      logger: silentLogger(),
      describeError,
    });

    expect(await (await described.GET(listRequest())).json()).toEqual({ error: "Run the SitePing migrations" });
    expect(await (await undescribed.GET(listRequest())).json()).toEqual({ error: "Internal server error" });
  });

  it("keeps Prisma's setup hint out of the store-agnostic handler", async () => {
    const handler = createSitepingHandler({ store: failingStore({ code: "P2021" }), logger: silentLogger() });

    expect(await (await handler.GET(listRequest())).json()).toEqual({ error: "Internal server error" });
  });

  it("falls back to console.error when the logger throws or rejects, and still answers", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const throwing: SitepingLogger = {
        error() {
          throw new Error("logger misconfigured");
        },
      };
      const rejecting: SitepingLogger = { error: () => Promise.reject(new Error("log shipper unreachable")) };

      for (const logger of [throwing, rejecting]) {
        const response = await createSitepingHandler({ store: failingStore(new Error("down")), logger }).GET(
          listRequest(),
        );

        expect(response.status).toBe(500);
      }

      await vi.waitFor(() => expect(consoleSpy).toHaveBeenCalledTimes(2));
      expect(consoleSpy.mock.calls.map(([message]) => message)).toEqual([
        "[siteping] Failed to fetch feedbacks",
        "[siteping] Failed to fetch feedbacks",
      ]);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("logs to console.error by default", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const handler = createSitepingHandler({ store: failingStore(new Error("down")) });

      await handler.GET(listRequest());

      expect(consoleSpy).toHaveBeenCalledWith("[siteping] Failed to fetch feedbacks", expect.anything());
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe("createSitepingHandler: the protocol version on every response", () => {
  const PROTOCOL = String(SITEPING_PROTOCOL_VERSION);
  const ORIGIN = "https://client-site.example";
  const auth = { Authorization: `Bearer ${API_KEY}` };
  const { projectName } = validPayloadNoAnnotations;

  it("names it on successes, refusals, failures and preflights", async () => {
    const store = new MemoryStore();
    const handler = createSitepingHandler({
      store,
      apiKey: API_KEY,
      allowedOrigins: [ORIGIN],
      maxBodyBytes: 4096,
      logger: silentLogger(),
    });
    const created = await handler.POST(request("POST", validPayloadNoAnnotations));
    const { id } = (await created.clone().json()) as FeedbackRecord;

    const responses = {
      created,
      listed: await handler.GET(listRequest(auth)),
      // What a widget without the key gets: the version still reaches it.
      unauthorized: await handler.GET(listRequest()),
      updated: await handler.PATCH(request("PATCH", { id, projectName, status: "resolved" }, auth)),
      invalid: await handler.POST(request("POST", { ...validPayloadNoAnnotations, type: "praise" })),
      notJson: await handler.POST(new Request(ENDPOINT, { method: "POST", body: "{" })),
      tooLarge: await handler.POST(request("POST", { ...validPayloadNoAnnotations, message: "x".repeat(5000) })),
      unknown: await handler.PATCH(request("PATCH", { id: "missing", projectName, status: "open" }, auth)),
      deleted: await handler.DELETE(request("DELETE", { id, projectName }, auth)),
      preflight: handler.OPTIONS(new Request(ENDPOINT, { method: "OPTIONS", headers: { Origin: ORIGIN } })),
      unlistedPreflight: handler.OPTIONS(new Request(ENDPOINT, { method: "OPTIONS" })),
    };
    store.getFeedbacks = () => Promise.reject(new Error("connection reset"));
    const failed = await handler.GET(listRequest(auth));

    const seen = Object.entries({ ...responses, failed }).map(([name, response]) => [
      name,
      response.status,
      response.headers.get("X-Siteping-Protocol"),
    ]);
    expect(seen).toEqual([
      ["created", 201, PROTOCOL],
      ["listed", 200, PROTOCOL],
      ["unauthorized", 401, PROTOCOL],
      ["updated", 200, PROTOCOL],
      ["invalid", 400, PROTOCOL],
      ["notJson", 400, PROTOCOL],
      ["tooLarge", 413, PROTOCOL],
      ["unknown", 404, PROTOCOL],
      ["deleted", 200, PROTOCOL],
      ["preflight", 204, PROTOCOL],
      ["unlistedPreflight", 204, PROTOCOL],
      ["failed", 500, PROTOCOL],
    ]);
  });

  it("exposes it to an allowlisted origin, which could not read it otherwise", async () => {
    const handler = createSitepingHandler({ store: new MemoryStore(), apiKey: API_KEY, allowedOrigins: [ORIGIN] });

    const listed = await handler.GET(listRequest({ Origin: ORIGIN }));
    const elsewhere = await handler.GET(listRequest({ Origin: "https://elsewhere.example" }));

    expect(listed.status).toBe(401);
    expect(listed.headers.get("Access-Control-Expose-Headers")).toBe("X-Siteping-Protocol");
    // Sent all the same: a same-origin client, or a server, reads it without CORS.
    expect(elsewhere.headers.get("Access-Control-Expose-Headers")).toBeNull();
    expect(elsewhere.headers.get("X-Siteping-Protocol")).toBe(PROTOCOL);
  });
});
