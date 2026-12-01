import { MemoryStore } from "@siteping/adapter-memory";
import { createCollectionStore, type FeedbackRecord, StoreNotFoundError } from "@siteping/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSitepingHandler } from "../src/index.js";
import {
  buildDeliveryPayload,
  buildWebhookPayload,
  dispatchWebhook,
  dispatchWebhooks,
  type GenericWebhookPayload,
  WEBHOOK_EVENTS,
  type WebhookConfig,
  type WebhookEvent,
} from "../src/webhooks.js";
import { validPayloadNoAnnotations } from "./fixtures.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const FEEDBACK: FeedbackRecord = {
  id: "fb-test-1",
  projectName: "test-project",
  type: "bug",
  message: "The button overlaps the modal close icon",
  status: "open",
  url: "https://example.com/orders/42",
  urlPattern: "/orders/:orderId",
  viewport: "1920x1080",
  userAgent: "Mozilla/5.0",
  authorName: "Alice",
  authorEmail: "alice@example.com",
  clientId: "client-uuid-1",
  resolvedAt: null,
  createdAt: new Date("2026-05-14T10:00:00Z"),
  updatedAt: new Date("2026-05-14T10:00:00Z"),
  annotations: [],
  screenshotUrl: null,
  screenshotRegion: null,
  diagnostics: null,
};

/** Node's fetch, captured before `beforeEach` swaps in the spy. */
const realFetch = globalThis.fetch;

let fetchSpy: ReturnType<typeof vi.fn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fetchSpy = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warnSpy.mockRestore();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Payload formatting
// ---------------------------------------------------------------------------

describe("buildWebhookPayload", () => {
  it("formats Slack payload with blocks + text fallback", () => {
    const payload = buildWebhookPayload("slack", FEEDBACK);
    expect(payload.text).toContain("Alice");
    expect(payload.text).toContain("bug");
    expect(payload.text).toContain("The button overlaps");
    expect(Array.isArray(payload.blocks)).toBe(true);
    expect(payload.blocks.length).toBeGreaterThan(0);
    expect(payload.blocks[0]).toEqual(expect.objectContaining({ type: "header" }));
  });

  it("formats Discord payload with content + embed", () => {
    const payload = buildWebhookPayload("discord", FEEDBACK);
    expect(payload.content).toContain("Alice");
    expect(payload.content).toContain("bug");
    expect(payload.embeds[0]?.title).toContain("test-project");
    expect(payload.embeds[0]?.description).toContain("button overlaps");
    // Bug type maps to the red palette colour.
    expect(payload.embeds[0]?.color).toBe(0xef4444);
  });

  it("returns the record minus clientId as generic payload", () => {
    const { clientId: _clientId, ...expected } = FEEDBACK;
    const payload = buildWebhookPayload("generic", FEEDBACK);
    expect(payload).toEqual(expected);
    // clientId is the browser-local dedup secret — it never leaves the server.
    expect("clientId" in payload).toBe(false);
  });

  it("keeps each comment's clientId out of the generic payload too", async () => {
    const comment = {
      id: "comment-1",
      feedbackId: FEEDBACK.id,
      body: "Still broken",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      authorRole: "client" as const,
      clientId: "secret-comment-client-id",
      createdAt: new Date("2026-05-14T11:00:00Z"),
    };

    await dispatchWebhook({ url: "https://hooks.example.com" }, { ...FEEDBACK, comments: [comment] });

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const body = init.body as string;
    const { clientId: _clientId, ...expected } = comment;
    expect(body).not.toContain(comment.clientId);
    expect((JSON.parse(body) as GenericWebhookPayload).comments).toEqual([
      { ...expected, createdAt: "2026-05-14T11:00:00.000Z" },
    ]);
  });

  it("dispatched from onUpdated, sends a thread without its clientIds", async () => {
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      apiKey: "k",
      hooks: { onUpdated: (feedback) => dispatchWebhooks([{ url: "https://receiver.example/hook" }], feedback) },
    });
    const send = (method: string, body: unknown) =>
      new Request("http://localhost/api/siteping", {
        method,
        headers: { "Content-Type": "application/json", Authorization: "Bearer k" },
        body: JSON.stringify(body),
      });
    const { id } = (await (await handler.POST(send("POST", validPayloadNoAnnotations))).json()) as { id: string };
    const reply = {
      projectName: validPayloadNoAnnotations.projectName,
      feedbackId: id,
      body: "reply",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      clientId: "secret-comment-client-id",
    };
    expect((await handler.POST(send("POST", reply))).status).toBe(201);

    await handler.PATCH(send("PATCH", { id, projectName: validPayloadNoAnnotations.projectName, status: "resolved" }));

    const body = String(fetchSpy.mock.calls.at(-1)?.[1]?.body);
    expect(JSON.parse(body).comments).toHaveLength(1);
    expect(body).not.toContain("secret-comment-client-id");
  });

  it("truncates excessively long messages for chat platforms", () => {
    const long = { ...FEEDBACK, message: "x".repeat(2000) };
    const slack = buildWebhookPayload("slack", long);
    const discord = buildWebhookPayload("discord", long);
    // Headline + ': ' prefix + 300 char preview (with ellipsis) — stays
    // well below Slack's 3000-char block limit.
    expect(slack.text.length).toBeLessThan(500);
    expect(discord.embeds[0]?.description.length).toBeLessThan(500);
    expect(discord.embeds[0]?.description.endsWith("…")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Untrusted input — message and authorName come from anonymous visitors
// ---------------------------------------------------------------------------

describe("buildWebhookPayload — untrusted input", () => {
  it("escapes Slack control characters in every mrkdwn field", () => {
    const payload = buildWebhookPayload("slack", {
      ...FEEDBACK,
      message: "<!channel> the site is down & <https://evil.example/phish|Reset your password>",
      authorName: "<!here>",
      projectName: "a<b",
      url: "/orders?a=1&b=2",
    });
    const mrkdwn = JSON.stringify([payload.text, ...payload.blocks.filter((b) => b.type !== "header")]);

    expect(mrkdwn).not.toContain("<!channel>");
    expect(mrkdwn).not.toContain("<!here>");
    expect(mrkdwn).not.toContain("<https://evil.example/phish|");
    expect(mrkdwn).toContain(
      "&lt;!channel&gt; the site is down &amp; &lt;https://evil.example/phish|Reset your password&gt;",
    );
    expect(mrkdwn).toContain("*From:* &lt;!here&gt; (alice@example.com)");
    expect(mrkdwn).toContain("*Project:* a&lt;b");
    expect(mrkdwn).toContain("*URL:* /orders?a=1&amp;b=2");
  });

  it("keeps escaped Slack mrkdwn fields within Block Kit's 3000-char text limit", () => {
    // A valid 2000-char URL full of `&` grows past 3000 chars once `&` → `&amp;`.
    const url = `https://example.com/?${"a=1&".repeat(494)}`;
    expect(url.length).toBeLessThanOrEqual(2000);
    const payload = buildWebhookPayload("slack", { ...FEEDBACK, url, authorName: "&".repeat(3000) });
    const context = payload.blocks.find((b) => b.type === "context") as {
      elements: ReadonlyArray<{ text: string }>;
    };

    for (const { text } of context.elements) {
      expect(text.length).toBeLessThanOrEqual(3000);
      // Truncation never splits an entity (`&am…`).
      expect(text.replace(/&(amp|lt|gt);/g, "")).not.toContain("&");
    }
    expect(context.elements.find((e) => e.text.startsWith("*URL:*"))?.text.endsWith("…")).toBe(true);
  });

  it("keeps the plain_text header raw (Slack renders it verbatim) but within the 150-char Block Kit limit", () => {
    const payload = buildWebhookPayload("slack", { ...FEEDBACK, authorName: "Tom & Jerry <3" });
    const header = payload.blocks[0] as { type: "header"; text: { text: string } };
    expect(header.text.text).toBe("New bug feedback from Tom & Jerry <3");

    const long = buildWebhookPayload("slack", { ...FEEDBACK, authorName: "x".repeat(200) });
    const longHeader = long.blocks[0] as { type: "header"; text: { text: string } };
    expect(longHeader.text.text.length).toBeLessThanOrEqual(150);
  });

  it("disables Discord mention parsing so @everyone in an author name is text, not a ping", () => {
    const payload = buildWebhookPayload("discord", { ...FEEDBACK, authorName: "@everyone" });
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.content).toContain("@everyone");
  });

  it("escapes Discord markdown so a visitor can't send a disguised masked link", () => {
    const phish = "[Reset your password](https://evil.example/phish)";
    // The URL keeps its characters (it stays linkable); the `[`, `]` and `(`
    // around it are escaped, so no masked link can form.
    const escaped = "\\[Reset your password\\]\\(https://evil.example/phish)";
    const payload = buildWebhookPayload("discord", {
      ...FEEDBACK,
      message: `**urgent** ${phish}`,
      authorName: phish,
      projectName: "__proj__",
      url: phish,
      viewport: "[x](https://e.co)",
    });
    const embed = payload.embeds[0];
    const all = JSON.stringify(payload);

    expect(all).not.toMatch(/(?<!\\)\[Reset your password\]/);
    expect(payload.content).toBe(`New **bug** feedback from **${escaped}**`);
    expect(embed?.description).toBe(`\\*\\*urgent\\*\\* ${escaped}`);
    expect(embed?.title).toBe("bug — \\_\\_proj\\_\\_");
    expect(embed?.fields.find((f) => f.name === "URL")?.value).toBe(escaped);
    expect(embed?.fields.find((f) => f.name === "Author")?.value).toBe(`${escaped} (alice@example.com)`);
    expect(embed?.fields.find((f) => f.name === "Viewport")?.value).toBe("\\[x\\]\\(https://e.co)");
  });

  it("keeps every Discord value within the API limits, even after escaping", () => {
    // A 2000-char page URL is valid input; Discord rejects the whole webhook
    // when one field value exceeds 1024 characters.
    const payload = buildWebhookPayload("discord", {
      ...FEEDBACK,
      url: `https://example.com/${"a".repeat(1980)}`,
      projectName: "_".repeat(200),
      authorName: "*".repeat(3000),
    });
    const embed = payload.embeds[0];
    expect(payload.content.length).toBeLessThanOrEqual(2000);
    expect(embed?.title.length).toBeLessThanOrEqual(256);
    for (const field of embed?.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(1024);
  });

  it("never cuts a Discord escape in half when truncating", () => {
    const payload = buildWebhookPayload("discord", { ...FEEDBACK, url: "_".repeat(2000) });
    const value = payload.embeds[0]?.fields.find((f) => f.name === "URL")?.value ?? "";
    expect(value.length).toBeLessThanOrEqual(1024);
    expect(value).toMatch(/^(\\_)+…$/);
  });

  describe("Discord URLs", () => {
    const urlField = (url: string) =>
      buildWebhookPayload("discord", { ...FEEDBACK, url }).embeds[0]?.fields.find((f) => f.name === "URL")?.value;
    const description = (message: string) =>
      buildWebhookPayload("discord", { ...FEEDBACK, message }).embeds[0]?.description;

    it("keeps a full page URL linkable — no backslash lands inside Discord's autolink", () => {
      expect(urlField("https://example.com/docs/some_page_(v2)?q=a*b~c")).toBe(
        "https://example.com/docs/some_page_%28v2%29?q=a*b~c",
      );
    });

    it("percent-encodes brackets and parens so a URL can't smuggle in a masked link", () => {
      expect(urlField("https://ok.example/[Reset-password](https://evil.example)")).toBe(
        "https://ok.example/%5BReset-password%5D%28https://evil.example%29",
      );
    });

    it("escapes everything around an http(s) URL", () => {
      expect(urlField("/orders/__draft__")).toBe("/orders/\\_\\_draft\\_\\_");
      expect(urlField("https://ok.example [Reset](https://evil.example)")).toBe(
        "https://ok.example \\[Reset\\]\\(https://evil.example)",
      );
    });

    it("ends a URL where Discord's autolink does, keeping only brackets it opened", () => {
      // Sentence punctuation after a URL goes out raw: percent-encoded or
      // backslash-escaped, it would become part of the link's address.
      expect(description("The button (https://shop.example/cart) is broken.")).toBe(
        "The button \\(https://shop.example/cart) is broken.",
      );
      expect(description("(see https://en.wikipedia.org/wiki/Mercury_(planet)).")).toBe(
        "\\(see https://en.wikipedia.org/wiki/Mercury_%28planet%29).",
      );
      expect(urlField("https://shop.example/list?filter[status]")).toBe("https://shop.example/list?filter%5Bstatus%5D");
    });

    it("tells the brackets it opened from a long trailer in linear time", () => {
      expect(description("https://a.example/x_(y))].")).toBe("https://a.example/x_%28y%29)].");

      const trailer = ")".repeat(50_000);
      const started = performance.now();
      const built = buildWebhookPayload("discord", { ...FEEDBACK, message: `https://a.example/${trailer}` });

      // Quadratic, 50,000 closing parentheses took seconds; a visitor sends 5,000 per field.
      expect(performance.now() - started).toBeLessThan(1000);
      expect(built.embeds[0]?.description).toMatch(/^https:\/\/a\.example\/\)+…$/);
    });

    it("keeps a URL typed into the message linkable while escaping the text around it", () => {
      expect(description("_Price_ is wrong on https://shop.example/product_42#price_box, please fix")).toBe(
        "\\_Price\\_ is wrong on https://shop.example/product_42#price_box, please fix",
      );
    });

    it("keeps Discord's <url> link form intact, without letting other <…> syntax through", () => {
      expect(description("see <https://a.example/some_page> or <@&123>")).toBe(
        "see <https://a.example/some_page> or \\<@&123\\>",
      );
    });

    it("never cuts a percent-encoding in half when truncating", () => {
      const value = urlField(`https://example.com/${"(".repeat(2000)}`) ?? "";
      expect(value.length).toBeLessThanOrEqual(1024);
      expect(value).toMatch(/^https:\/\/example\.com\/(%28)+…$/);
    });
  });
});

// ---------------------------------------------------------------------------
// dispatchWebhook — golden + edge cases
// ---------------------------------------------------------------------------

describe("dispatchWebhook", () => {
  it("POSTs Slack payload to the configured URL", async () => {
    await dispatchWebhook({ url: "https://hooks.slack.com/T/B/X", type: "slack" }, FEEDBACK);
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [calledUrl, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe("https://hooks.slack.com/T/B/X");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    const sent = JSON.parse(init.body as string) as { text: string };
    expect(sent.text).toContain("Alice");
  });

  it("POSTs Discord payload to the configured URL", async () => {
    await dispatchWebhook({ url: "https://discord.com/api/webhooks/x", type: "discord" }, FEEDBACK);
    expect(fetchSpy).toHaveBeenCalledOnce();
    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(init.body as string) as { content: string; embeds: unknown[] };
    expect(sent.content).toContain("bug");
    expect(sent.embeds).toHaveLength(1);
  });

  it("POSTs raw feedback as generic JSON by default", async () => {
    await dispatchWebhook({ url: "https://hooks.example.com" }, FEEDBACK);
    expect(fetchSpy).toHaveBeenCalledOnce();
    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(init.body as string) as { id: string; type: string };
    expect(sent.id).toBe(FEEDBACK.id);
    expect(sent.type).toBe("bug");
  });

  it("merges custom headers on top of Content-Type default", async () => {
    await dispatchWebhook(
      {
        url: "https://hooks.example.com",
        headers: { "X-Signature": "abc", Authorization: "Bearer xyz" },
      },
      FEEDBACK,
    );
    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "X-Siteping-Event": "feedback.created",
      "X-Signature": "abc",
      Authorization: "Bearer xyz",
    });
  });

  it("lets a user header override Content-Type case-insensitively (never sent twice)", async () => {
    await dispatchWebhook({ url: "https://hooks.example.com", headers: { "content-type": "text/plain" } }, FEEDBACK);
    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    // Keeping both keys would make fetch send "application/json, text/plain".
    expect(init.headers).toEqual({ "X-Siteping-Event": "feedback.created", "content-type": "text/plain" });
  });

  it("invokes onError on a 500 response and does not throw", async () => {
    fetchSpy.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    const onError = vi.fn();
    await expect(dispatchWebhook({ url: "https://hooks.example.com", onError }, FEEDBACK)).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledOnce();
    const [err, id] = onError.mock.calls[0] as [Error, string];
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toMatch(/500/);
    expect(id).toBe(FEEDBACK.id);
  });

  it("invokes onError on a network failure and does not throw", async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const onError = vi.fn();
    await expect(dispatchWebhook({ url: "https://hooks.example.com", onError }, FEEDBACK)).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledOnce();
    expect((onError.mock.calls[0] as [Error, string])[0].message).toBe("Failed to fetch");
  });

  it("falls back to console.warn when no onError is provided", async () => {
    fetchSpy.mockResolvedValueOnce(new Response("", { status: 502 }));
    await dispatchWebhook({ url: "https://hooks.example.com" }, FEEDBACK);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("502");
  });

  it("never rejects when building the payload throws — reports through onError instead", async () => {
    // Discord's embed timestamp calls toISOString(), which throws a RangeError
    // on an invalid date. The handler drops this promise (`void`), so a
    // rejection would be an unhandled rejection (fatal in Node by default).
    const onError = vi.fn();
    const broken = { ...FEEDBACK, createdAt: new Date("not a date") };
    await expect(
      dispatchWebhook({ url: "https://discord.com/api/webhooks/x", type: "discord", onError }, broken),
    ).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    const [err, id] = onError.mock.calls[0] as [Error, string];
    expect(err).toBeInstanceOf(RangeError);
    expect(id).toBe(FEEDBACK.id);
  });

  it("logs only the webhook origin — the Slack/Discord URL path is the credential", async () => {
    fetchSpy.mockResolvedValueOnce(new Response("", { status: 404 }));
    await dispatchWebhook(
      { url: "https://hooks.slack.com/services/T0000/B0000/XXXXSECRETTOKEN", type: "slack" },
      FEEDBACK,
    );
    expect(warnSpy).toHaveBeenCalledOnce();
    const logged = String(warnSpy.mock.calls[0]?.[0]);
    expect(logged).toContain("https://hooks.slack.com");
    expect(logged).not.toContain("XXXXSECRETTOKEN");
    expect(logged).not.toContain("/services/");
  });

  it.each([
    ["with userinfo", "https://user:s3cret@hooks.example.com/hook/TOKEN123", "includes credentials"],
    ["without a scheme", "hooks.slack.com/services/T0/B0/TOKEN123", "Failed to parse URL"],
  ])("keeps the credential out of the log when fetch quotes a URL %s", async (_label, url, reason) => {
    // Node's own fetch copies the URL it was given into these errors, and
    // throws them before any network access.
    // An onError that rethrows carries the same message into its warning.
    fetchSpy.mockImplementation(realFetch);
    const rethrowingOnError = (err: Error) => {
      throw err;
    };
    await dispatchWebhook({ url }, FEEDBACK);
    await dispatchWebhook({ url, onError: rethrowingOnError }, FEEDBACK);

    expect(warnSpy).toHaveBeenCalledTimes(2);
    for (const [logged] of warnSpy.mock.calls) {
      expect(String(logged)).toContain(reason);
      expect(String(logged)).not.toContain("TOKEN123");
      expect(String(logged)).not.toContain("s3cret");
    }
  });

  it("aborts the fetch when the per-webhook timeout elapses", async () => {
    // Spy on fetch so we observe the signal and never resolve.
    let abortReason: unknown;
    fetchSpy.mockImplementationOnce(
      (_url: RequestInfo, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init.signal as AbortSignal;
          signal.addEventListener("abort", () => {
            abortReason = signal.reason;
            // Match real fetch behaviour: rejects with a DOMException-like
            // AbortError when aborted.
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );

    vi.useFakeTimers();
    const onError = vi.fn();
    const promise = dispatchWebhook({ url: "https://hooks.example.com", timeoutMs: 50, onError }, FEEDBACK);
    await vi.advanceTimersByTimeAsync(60);
    await promise;
    vi.useRealTimers();

    expect(onError).toHaveBeenCalledOnce();
    expect(abortReason).toBeDefined();
  });

  it("awaits an async onError, and reports its rejection instead of leaving it unhandled", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("slack down"));
    let reported = false;
    const onError = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      reported = true;
      throw new Error("sentry unreachable");
    };

    await expect(dispatchWebhook({ url: "https://hooks.example.com", onError }, FEEDBACK)).resolves.toBeUndefined();

    expect(reported).toBe(true);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("sentry unreachable");
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])(
    "reports a timeoutMs of %s, which no timer holds, without sending anything",
    async (timeoutMs) => {
      const onError = vi.fn();

      await dispatchWebhook({ url: "https://hooks.example.com", timeoutMs, onError }, FEEDBACK);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(expect.any(RangeError), FEEDBACK.id, {
        event: "feedback.created",
        projectName: FEEDBACK.projectName,
      });
      expect(String(onError.mock.calls[0]?.[0])).toContain(`got ${timeoutMs}`);
    },
  );

  it("does not throw when the user-supplied onError itself throws", async () => {
    fetchSpy.mockRejectedValueOnce(new Error("boom"));
    const onError = vi.fn(() => {
      throw new Error("user bug");
    });
    await expect(dispatchWebhook({ url: "https://hooks.example.com", onError }, FEEDBACK)).resolves.toBeUndefined();
    // The thrown user error is reported via console.warn so it isn't swallowed.
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain("user bug");
  });
});

// ---------------------------------------------------------------------------
// dispatchWebhooks — parallelism
// ---------------------------------------------------------------------------

describe("dispatchWebhooks", () => {
  it("dispatches every configured webhook in parallel", async () => {
    let resolveCount = 0;
    fetchSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          // Tiny stagger to make sure they're actually concurrent — if these
          // ran sequentially, the sum of delays would exceed any single one.
          setTimeout(() => {
            resolveCount++;
            resolve(new Response("", { status: 200 }));
          }, 20);
        }),
    );

    const start = Date.now();
    await dispatchWebhooks(
      [
        { url: "https://slack.example.com", type: "slack" },
        { url: "https://discord.example.com", type: "discord" },
        { url: "https://generic.example.com" },
      ],
      FEEDBACK,
    );
    const elapsed = Date.now() - start;

    expect(resolveCount).toBe(3);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    // 3 × 20ms sequentially would be >= 60ms; in parallel it should land
    // well below 60ms. Generous bound to avoid flakes on CI.
    expect(elapsed).toBeLessThan(120);
  });

  it("returns immediately when no webhooks are configured", async () => {
    await dispatchWebhooks([], FEEDBACK);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Handler integration — webhook fires after successful POST
// ---------------------------------------------------------------------------

describe("createSitepingHandler — webhooks option", () => {
  it("dispatches a single webhook after a successful POST", async () => {
    const webhook: WebhookConfig = { url: "https://hooks.example.com" };
    const handler = createSitepingHandler({ store: new MemoryStore(), webhooks: webhook });

    const req = new Request("http://localhost/api/siteping", {
      method: "POST",
      body: JSON.stringify(validPayloadNoAnnotations),
    });
    const res = await handler.POST(req);
    expect(res.status).toBe(201);

    // Wait one microtask tick for the fire-and-forget dispatch to fire.
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
  });

  it("dispatches every webhook in an array config", async () => {
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      webhooks: [
        { url: "https://slack.example.com", type: "slack" },
        { url: "https://discord.example.com", type: "discord" },
      ],
    });

    const req = new Request("http://localhost/api/siteping", {
      method: "POST",
      body: JSON.stringify(validPayloadNoAnnotations),
    });
    await handler.POST(req);

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    const urls = fetchSpy.mock.calls.map((c) => c[0]);
    expect(urls).toContain("https://slack.example.com");
    expect(urls).toContain("https://discord.example.com");
  });

  it.each([0, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])(
    "refuses to start with a webhook timeoutMs of %s, naming the webhook by its origin only",
    (timeoutMs) => {
      const create = () =>
        createSitepingHandler({
          store: new MemoryStore(),
          webhooks: [
            { url: "https://hooks.example.com" },
            { url: "https://hooks.slack.com/services/T0/B0/SECRET", timeoutMs },
          ],
        });

      expect(create).toThrow(
        `[siteping] createSitepingHandler: webhook to https://hooks.slack.com: timeoutMs must be a positive integer of at most 2147483647, got ${timeoutMs}.`,
      );
    },
  );

  it("starts with the longest timeoutMs a timer holds", () => {
    expect(() =>
      createSitepingHandler({
        store: new MemoryStore(),
        webhooks: { url: "https://hooks.example.com", timeoutMs: 2 ** 31 - 1 },
      }),
    ).not.toThrow();
  });

  it("does not fire webhooks when POST fails validation", async () => {
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      webhooks: { url: "https://hooks.example.com" },
    });

    const req = new Request("http://localhost/api/siteping", {
      method: "POST",
      body: JSON.stringify({ type: "bug" }), // missing required fields
    });
    const res = await handler.POST(req);
    expect(res.status).toBe(400);
    // Give any erroneous fire-and-forget a chance to run before asserting.
    await Promise.resolve();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Handler integration — replays never notify twice
// ---------------------------------------------------------------------------

describe("createSitepingHandler — webhooks on clientId replays", () => {
  /**
   * An idempotent collection store on an async backend (KV, remote storage):
   * every `load`/`persist` yields, so overlapping requests both pass the
   * replay check before either insert lands.
   */
  function asyncCollectionStore() {
    let feedbacks: FeedbackRecord[] = [];
    let seq = 0;
    const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
    return createCollectionStore({
      load: async () => {
        await tick();
        return feedbacks;
      },
      persist: async (next) => {
        await tick();
        feedbacks = next;
      },
      generateId: () => `id-${++seq}`,
    });
  }

  function postClientId(handler: ReturnType<typeof createSitepingHandler>, clientId: string) {
    return handler.POST(
      new Request("http://localhost/api/siteping", {
        method: "POST",
        body: JSON.stringify({ ...validPayloadNoAnnotations, clientId }),
      }),
    );
  }

  it("does not dispatch again when a store returns the existing record for a replayed clientId", async () => {
    // Snapshot stores (memory, localStorage, adapter-kit) are idempotent on
    // clientId: a replay resolves like a fresh insert. The handler must still
    // recognise it as a replay — the widget's retry queue replays after a
    // network flake even though the first POST was persisted.
    let feedbacks: FeedbackRecord[] = [];
    const store = createCollectionStore({
      load: () => feedbacks,
      persist: (next) => {
        feedbacks = next;
      },
      generateId: () => `id-${feedbacks.length + 1}`,
    });
    const handler = createSitepingHandler({ store, webhooks: { url: "https://hooks.example.com" } });
    const post = () =>
      handler.POST(
        new Request("http://localhost/api/siteping", {
          method: "POST",
          body: JSON.stringify({ ...validPayloadNoAnnotations, clientId: "replayed-once" }),
        }),
      );

    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(201);

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    // Give a stray second dispatch every chance to surface before asserting.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("dispatches once when two POSTs with the same clientId overlap (widget timeout + retry)", async () => {
    // Without `createFeedbackIfAbsent` (a third-party store that doesn't
    // report its inserts), the idempotent store resolves the second create
    // like a fresh insert: only the handler's in-flight coalescing tells.
    const { createFeedbackIfAbsent: _reportsInserts, ...store } = asyncCollectionStore();
    const handler = createSitepingHandler({ store, webhooks: { url: "https://hooks.example.com" } });
    const post = () => postClientId(handler, "overlapping");

    const [first, second] = await Promise.all([post(), post()]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(((await first.json()) as { id: string }).id).toBe(((await second.json()) as { id: string }).id);

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("dispatches once when handlers in separate processes race on one clientId (createFeedbackIfAbsent)", async () => {
    // Two handler instances share nothing in memory, like two server
    // processes: in-flight coalescing can't join them, so only the store's
    // own report of which call inserted the record keeps the second request
    // from notifying.
    const store = asyncCollectionStore();
    const processHandler = () => createSitepingHandler({ store, webhooks: { url: "https://hooks.example.com" } });

    const [first, second] = await Promise.all([
      postClientId(processHandler(), "cross-process"),
      postClientId(processHandler(), "cross-process"),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(((await first.json()) as { id: string }).id).toBe(((await second.json()) as { id: string }).id);

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// Handler integration — deliveries handed to the runtime
// ---------------------------------------------------------------------------

describe("createSitepingHandler — waitUntil", () => {
  const post = (handler: ReturnType<typeof createSitepingHandler>) =>
    handler.POST(
      new Request("http://localhost/api/siteping", {
        method: "POST",
        body: JSON.stringify(validPayloadNoAnnotations),
      }),
    );

  it("hands the pending delivery to waitUntil and answers without waiting for it", async () => {
    let deliver: (response: Response) => void = () => {};
    fetchSpy.mockReturnValue(new Promise<Response>((resolve) => (deliver = resolve)));
    const handedOff: Promise<unknown>[] = [];
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      webhooks: { url: "https://hooks.example.com" },
      waitUntil: (promise) => handedOff.push(promise),
    });

    const response = await post(handler);

    expect(response.status).toBe(201);
    expect(handedOff).toHaveLength(1);
    let settled = false;
    void handedOff[0]?.then(() => (settled = true));
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    expect(settled).toBe(false);
    deliver(new Response("", { status: 200 }));
    await vi.waitFor(() => expect(settled).toBe(true));
  });

  it("is not called for a replay, nor without webhooks", async () => {
    const waitUntil = vi.fn();
    const store = new MemoryStore();
    const withWebhooks = createSitepingHandler({ store, webhooks: { url: "https://hooks.example.com" }, waitUntil });
    const withoutWebhooks = createSitepingHandler({ store: new MemoryStore(), waitUntil });

    await post(withWebhooks);
    await post(withWebhooks);
    await post(withoutWebhooks);

    expect(waitUntil).toHaveBeenCalledOnce();
  });

  it("still answers 201 and delivers when waitUntil throws", async () => {
    const logger = { error: vi.fn() };
    const failure = new Error("after() called outside a request scope");
    const handler = createSitepingHandler({
      store: new MemoryStore(),
      webhooks: { url: "https://hooks.example.com" },
      logger,
      waitUntil: () => {
        throw failure;
      },
    });

    const response = await post(handler);

    expect(response.status).toBe(201);
    const { id } = (await response.json()) as FeedbackRecord;
    expect(logger.error).toHaveBeenCalledWith("[siteping] waitUntil failed", {
      error: failure,
      event: "feedback.created",
      feedbackId: id,
      projectName: validPayloadNoAnnotations.projectName,
      method: "POST",
      path: "/api/siteping",
    });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
  });
});

// ---------------------------------------------------------------------------
// Events — opt-in per webhook, named by X-Siteping-Event (#310, #381)
// ---------------------------------------------------------------------------

describe("webhook events — payloads", () => {
  const COMMENT = {
    id: "cm-1",
    feedbackId: FEEDBACK.id,
    projectName: FEEDBACK.projectName,
    body: "Still broken <!channel> @everyone [click](https://evil.example)",
    authorName: "Bob",
    authorEmail: "bob@example.com",
    authorRole: "client" as const,
    clientId: "comment-client-1",
    createdAt: new Date("2026-05-15T09:00:00Z"),
  };
  const RESOLVED: FeedbackRecord = {
    ...FEEDBACK,
    status: "resolved",
    resolvedAt: new Date("2026-05-15T10:00:00Z"),
    updatedAt: new Date("2026-05-15T10:00:00Z"),
  };

  it("gives a status change the created body, as stored after the write", () => {
    const body = buildDeliveryPayload("generic", { event: "feedback.status_changed", feedback: RESOLVED });
    expect(body).toEqual(buildWebhookPayload("generic", RESOLVED));
    expect(body).not.toHaveProperty("clientId");
    expect(body).toMatchObject({ status: "resolved" });
  });

  it("names the new status in the Slack and Discord messages of a status change", () => {
    const slack = buildDeliveryPayload("slack", { event: "feedback.status_changed", feedback: RESOLVED });
    expect(slack).toMatchObject({ text: expect.stringContaining("Feedback resolved: bug from Alice") });
    const wontFix = { ...RESOLVED, status: "wont_fix" as const };
    const discord = buildDeliveryPayload("discord", { event: "feedback.status_changed", feedback: wontFix });
    expect(discord).toMatchObject({
      content: "Feedback **marked won't fix**: bug from **Alice**",
      allowed_mentions: { parse: [] },
      embeds: [{ fields: expect.arrayContaining([{ name: "Status", value: "wont_fix", inline: true }]) }],
    });
  });

  it("sends the deletion target as the generic body of a deletion", () => {
    const single = { kind: "single", id: FEEDBACK.id, projectName: FEEDBACK.projectName } as const;
    const project = { kind: "project", projectName: FEEDBACK.projectName } as const;
    expect(buildDeliveryPayload("generic", { event: "feedback.deleted", target: single })).toEqual(single);
    expect(buildDeliveryPayload("generic", { event: "feedback.deleted", target: project })).toEqual(project);
    expect(buildDeliveryPayload("slack", { event: "feedback.deleted", target: project })).toMatchObject({
      text: "All feedback deleted: Every feedback of test-project was deleted.",
    });
  });

  it("sends the reply minus its clientId, with its project, as the generic body of a reply", () => {
    const body = buildDeliveryPayload("generic", { event: "comment.created", comment: COMMENT });
    const { clientId: _clientId, ...expected } = COMMENT;
    expect(body).toEqual(expected);
  });

  it("sends the documented fields only, whatever columns of its own the store returns", () => {
    // A column an operator added to a SitePing table, or a key a custom store keeps.
    const ownColumn = { internalNote: "operator-only-note" };
    const { projectName: _projectName, ...storedComment } = COMMENT;
    const annotation = {
      id: "an-1",
      feedbackId: FEEDBACK.id,
      cssSelector: "main > button",
      xpath: "/html/body/main/button",
      textSnippet: "Pay",
      elementTag: "BUTTON",
      elementId: null,
      textPrefix: "",
      textSuffix: "",
      fingerprint: "1:0:abc",
      neighborText: "",
      anchorKey: null,
      xPct: 0.1,
      yPct: 0.2,
      wPct: 0.3,
      hPct: 0.4,
      scrollX: 0,
      scrollY: 0,
      viewportW: 1280,
      viewportH: 800,
      devicePixelRatio: 1,
      createdAt: new Date("2026-05-14T10:00:00Z"),
    };
    const feedback: FeedbackRecord = {
      ...FEEDBACK,
      ...ownColumn,
      annotations: [{ ...annotation, ...ownColumn }],
      comments: [{ ...storedComment, ...ownColumn }],
    };

    const bodies = [
      buildDeliveryPayload("generic", { event: "feedback.created", feedback }),
      buildDeliveryPayload("generic", { event: "feedback.status_changed", feedback }),
      buildDeliveryPayload("generic", { event: "comment.created", comment: { ...COMMENT, ...ownColumn } }),
    ];

    for (const body of bodies) expect(JSON.stringify(body)).not.toContain(ownColumn.internalNote);
    const { clientId: _clientId, ...sentComment } = storedComment;
    expect(bodies[0]).toMatchObject({ annotations: [annotation], comments: [sentComment] });
  });

  it("escapes a reply's text in Slack and Discord like a feedback's", () => {
    const slack = JSON.stringify(buildDeliveryPayload("slack", { event: "comment.created", comment: COMMENT }));
    expect(slack).toContain("&lt;!channel&gt;");
    expect(slack).not.toContain("<!channel>");
    const discord = buildDeliveryPayload("discord", { event: "comment.created", comment: COMMENT });
    expect(discord).toMatchObject({ content: "New **client** reply from **Bob**", allowed_mentions: { parse: [] } });
    expect((discord as { embeds: { description: string }[] }).embeds[0]?.description).toContain(
      String.raw`\[click\]\(https://evil.example)`,
    );
  });

  it("drops the parentheses of a dashboard reply without an email", () => {
    const team = { ...COMMENT, authorRole: "team" as const, authorEmail: "" };
    const slack = buildDeliveryPayload("slack", { event: "comment.created", comment: team });
    expect(JSON.stringify(slack)).toContain('*From:* Bob"');
    expect(slack).toMatchObject({ text: expect.stringContaining("New team reply from Bob") });
  });
});

describe("webhook events — routing", () => {
  const PROJECT = validPayloadNoAnnotations.projectName;
  const ENDPOINT = "http://localhost/api/siteping";
  const API_KEY = "routing-key";
  // Status changes and deletes need the key; sending it everywhere keeps the cases about routing.
  const send = (method: string, body: unknown) =>
    new Request(ENDPOINT, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify(body),
    });
  let commentIds = 0;
  const commentBody = (feedbackId: string, overrides: Record<string, unknown> = {}) => ({
    projectName: PROJECT,
    feedbackId,
    body: "Is it 16 or 24 px?",
    authorName: "Bob",
    authorEmail: "bob@example.com",
    clientId: `routed-comment-${++commentIds}`,
    ...overrides,
  });

  /** Every delivery so far: URL, event header, parsed body. */
  const deliveries = () =>
    fetchSpy.mock.calls.map(([url, init]) => {
      const { headers, body } = init as RequestInit;
      return {
        url,
        event: (headers as Record<string, string>)["X-Siteping-Event"],
        body: JSON.parse(body as string) as Record<string, unknown>,
      };
    });

  async function setup(webhooks: WebhookConfig[], store = new MemoryStore()) {
    const handler = createSitepingHandler({ store, webhooks, apiKey: API_KEY });
    const created = await handler.POST(send("POST", validPayloadNoAnnotations));
    const feedback = (await created.json()) as { id: string };
    // Let a creation delivery, if any, land before the case starts counting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fetchSpy.mockClear();
    return { handler, store, id: feedback.id };
  }

  /** Lets a fire-and-forget delivery that should not happen have its chance. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  it("keeps a webhook without events on creations only, now with the event header", async () => {
    const { handler, id } = await setup([{ url: "https://default.example.com" }]);
    await handler.PATCH(send("PATCH", { id, projectName: PROJECT, status: "resolved" }));
    await handler.POST(send("POST", commentBody(id)));
    await handler.DELETE(send("DELETE", { id, projectName: PROJECT }));
    await settle();
    expect(fetchSpy).not.toHaveBeenCalled();

    await handler.POST(send("POST", { ...validPayloadNoAnnotations, clientId: "second-feedback" }));
    await vi.waitFor(() => expect(deliveries()).toEqual([expect.objectContaining({ event: "feedback.created" })]));
  });

  it("notifies a status change once, with the record as stored and its event header", async () => {
    const { handler, id } = await setup([{ url: "https://status.example.com", events: ["feedback.status_changed"] }]);

    const response = await handler.PATCH(send("PATCH", { id, projectName: PROJECT, status: "in_progress" }));

    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    expect(deliveries()[0]).toEqual({
      url: "https://status.example.com",
      event: "feedback.status_changed",
      body: expect.objectContaining({ id, status: "in_progress", resolvedAt: null }),
    });
    expect(deliveries()[0]?.body).not.toHaveProperty("clientId");
  });

  it("never notifies a status change that did not happen", async () => {
    const store = new MemoryStore();
    const { handler, id } = await setup(
      [{ url: "https://status.example.com", events: ["feedback.status_changed"] }],
      store,
    );

    const invalid = await handler.PATCH(send("PATCH", { id, projectName: PROJECT, status: "done" }));
    const foreign = await handler.PATCH(send("PATCH", { id, projectName: "another-project", status: "resolved" }));
    store.updateFeedback = () => Promise.reject(new StoreNotFoundError());
    const vanished = await handler.PATCH(send("PATCH", { id, projectName: PROJECT, status: "resolved" }));
    await settle();

    expect([invalid.status, foreign.status, vanished.status]).toEqual([400, 404, 404]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("notifies a single delete and a deleteAll with their targets", async () => {
    const { handler, id } = await setup([{ url: "https://deleted.example.com", events: ["feedback.deleted"] }]);

    const foreign = await handler.DELETE(send("DELETE", { id, projectName: "another-project" }));
    await settle();
    expect(foreign.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();

    await handler.DELETE(send("DELETE", { id, projectName: PROJECT }));
    await handler.DELETE(send("DELETE", { projectName: PROJECT, deleteAll: true }));

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(deliveries().map(({ event, body }) => ({ event, body }))).toEqual([
      { event: "feedback.deleted", body: { kind: "single", id, projectName: PROJECT } },
      { event: "feedback.deleted", body: { kind: "project", projectName: PROJECT } },
    ]);
  });

  it("notifies a reply once — never for a replayed or racing clientId", async () => {
    const { handler, id } = await setup([{ url: "https://replies.example.com", events: ["comment.created"] }]);
    const body = commentBody(id);

    const responses = await Promise.all([1, 2, 3].map(() => handler.POST(send("POST", body))));
    const replay = await handler.POST(send("POST", body));

    expect([...responses, replay].map((response) => response.status)).toEqual([201, 201, 201, 201]);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
    await settle();
    expect(fetchSpy).toHaveBeenCalledOnce();
    const { clientId: _clientId, ...sent } = body;
    expect(deliveries()[0]).toEqual({
      url: "https://replies.example.com",
      event: "comment.created",
      body: { ...sent, id: expect.any(String), authorRole: "client", createdAt: expect.any(String) },
    });
  });

  it("calls onCommentCreated once per stored reply, with its project", async () => {
    const onCommentCreated = vi.fn();
    const handler = createSitepingHandler({ store: new MemoryStore(), hooks: { onCommentCreated } });
    const created = await handler.POST(send("POST", validPayloadNoAnnotations));
    const { id } = (await created.json()) as { id: string };
    const body = commentBody(id);

    await handler.POST(send("POST", body));
    await handler.POST(send("POST", body));

    expect(onCommentCreated).toHaveBeenCalledOnce();
    expect(onCommentCreated).toHaveBeenCalledWith(
      expect.objectContaining({ feedbackId: id, projectName: PROJECT, clientId: body.clientId }),
      expect.objectContaining({ principal: null }),
    );
  });

  it("sends each webhook only the events it subscribes to", async () => {
    const { handler, id } = await setup([
      { url: "https://everything.example.com", events: [...WEBHOOK_EVENTS] },
      { url: "https://replies.example.com", events: ["comment.created"] },
    ]);

    await handler.POST(send("POST", commentBody(id)));
    await handler.PATCH(send("PATCH", { id, projectName: PROJECT, status: "resolved" }));

    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(3));
    expect(deliveries().map(({ url, event }) => `${url} ${event}`)).toEqual([
      "https://everything.example.com comment.created",
      "https://replies.example.com comment.created",
      "https://everything.example.com feedback.status_changed",
    ]);
  });

  it("tells onError which project a project-wide deletion was about", async () => {
    const onError = vi.fn();
    const { handler } = await setup([{ url: "https://deleted.example.com", events: ["feedback.deleted"], onError }]);
    fetchSpy.mockResolvedValue(new Response("nope", { status: 503 }));

    await handler.DELETE(send("DELETE", { projectName: PROJECT, deleteAll: true }));

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError).toHaveBeenCalledWith(expect.any(Error), "", { event: "feedback.deleted", projectName: PROJECT });
  });

  it("dispatchWebhooks skips a webhook that does not subscribe to creations", async () => {
    await dispatchWebhooks(
      [
        { url: "https://status.example.com", events: ["feedback.status_changed"] },
        { url: "https://default.example.com" },
      ],
      FEEDBACK,
    );
    expect(deliveries().map(({ url }) => url)).toEqual(["https://default.example.com"]);
  });

  it.each([
    [[], "events must list at least one event"],
    [["feedback.updated"], 'unknown event "feedback.updated" in events'],
  ])("refuses to start with events %j, naming the webhook by its origin only", (events, problem) => {
    const create = () =>
      createSitepingHandler({
        store: new MemoryStore(),
        webhooks: { url: "https://hooks.slack.com/services/T0/B0/SECRET", events: events as WebhookEvent[] },
      });
    expect(create).toThrow(`[siteping] createSitepingHandler: webhook to https://hooks.slack.com: ${problem}`);
  });

  it("refuses to notify replies over a store that cannot tell a new one from a retry", () => {
    const store = new MemoryStore();
    (store as { addCommentIfAbsent?: unknown }).addCommentIfAbsent = undefined;
    const message = "need a store implementing `addCommentIfAbsent`";

    expect(() =>
      createSitepingHandler({ store, webhooks: { url: "https://x.example.com", events: ["comment.created"] } }),
    ).toThrow(message);
    expect(() => createSitepingHandler({ store, hooks: { onCommentCreated: () => {} } })).toThrow(message);
    expect(() => createSitepingHandler({ store, webhooks: { url: "https://x.example.com" } })).not.toThrow();
  });
});
