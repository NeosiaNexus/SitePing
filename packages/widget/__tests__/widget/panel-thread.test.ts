// @vitest-environment jsdom

import { type CommentResponse, type FeedbackResponse, StoreLimitError } from "@siteping/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createT } from "../../src/i18n/index.js";
import { buildThread, type ThreadOptions } from "../../src/panel-thread.js";
import { mockMediaQueries } from "../helpers.js";

const t = createT("en");

function makeComment(overrides: Partial<CommentResponse> = {}): CommentResponse {
  return {
    id: "c-1",
    feedbackId: "fb-1",
    body: "Is it 16 or 24 px?",
    authorName: "Alice",
    authorEmail: "",
    authorRole: "client",
    createdAt: "2026-01-15T10:00:00.000Z",
    ...overrides,
  };
}

function makeFeedback(comments?: CommentResponse[]): FeedbackResponse {
  return {
    id: "fb-1",
    projectName: "p",
    type: "question",
    message: "Which size?",
    status: "open",
    url: "/",
    viewport: "1280x720",
    userAgent: "test",
    authorName: "Alice",
    authorEmail: "",
    resolvedAt: null,
    createdAt: "2026-01-15T09:00:00.000Z",
    updatedAt: "2026-01-15T09:00:00.000Z",
    annotations: [],
    urlPattern: null,
    screenshotUrl: null,
    screenshotRegion: null,
    diagnostics: null,
    ...(comments ? { comments } : {}),
  };
}

function mount(feedback: FeedbackResponse, options: Partial<ThreadOptions> = {}) {
  const post = vi.fn<ThreadOptions["post"]>();
  const root = buildThread(feedback, { t, locale: "en", canPost: true, draft: { text: "" }, post, ...options });
  if (root) document.body.appendChild(root);
  return {
    root,
    post,
    input: () => root?.querySelector("textarea") ?? null,
    send: () => root?.querySelector<HTMLButtonElement>(".sp-thread-foot .sp-btn-primary") ?? null,
    error: () => root?.querySelector<HTMLElement>('[role="alert"]') ?? null,
    replies: () => [...(root?.querySelectorAll(".sp-comment") ?? [])],
  };
}

/** Let the awaited post and the `finally` that follows it settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("buildThread", () => {
  it("is left out when there is nothing to read and no way to reply", () => {
    expect(
      buildThread(makeFeedback([]), { t, locale: "en", canPost: false, draft: { text: "" }, post: vi.fn() }),
    ).toBeNull();
  });

  it("reads a feedback from a server that predates threads (no `comments` key) without throwing", () => {
    const feedback = makeFeedback();
    expect(feedback).not.toHaveProperty("comments");
    expect(buildThread(feedback, { t, locale: "en", canPost: false, draft: { text: "" }, post: vi.fn() })).toBeNull();
    const { replies, input } = mount(feedback);
    expect(replies()).toHaveLength(0);
    expect(input()).not.toBeNull();
  });

  it("renders the replies read-only when the backend takes none", () => {
    const { replies, input } = mount(makeFeedback([makeComment()]), { canPost: false });
    expect(replies()).toHaveLength(1);
    expect(replies()[0]?.textContent).toContain("Is it 16 or 24 px?");
    expect(input()).toBeNull();
  });

  it("renders the replies as a labelled list, whose new items are read out", () => {
    const { replies } = mount(makeFeedback([makeComment({ id: "a" }), makeComment({ id: "b" })]));
    const list = replies()[0]?.parentElement;

    expect(replies().map((reply) => reply.tagName)).toEqual(["LI", "LI"]);
    expect(list?.tagName).toBe("OL");
    expect(list?.getAttribute("role")).toBe("list");
    expect(list?.getAttribute("aria-label")).toBe(t("comments.title"));
    expect(list?.getAttribute("aria-live")).toBe("polite");
  });

  it("renders bodies and names as text, never as markup", () => {
    const { replies } = mount(
      makeFeedback([makeComment({ authorName: "<b>Eve</b>", body: '<img src=x onerror="alert(1)">' })]),
    );
    const reply = replies()[0]!;
    expect(reply.querySelector("img, b")).toBeNull();
    expect(reply.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it("marks the team's replies, and only theirs", () => {
    const { replies } = mount(
      makeFeedback([makeComment({ id: "a" }), makeComment({ id: "b", authorRole: "team", authorName: "Studio" })]),
    );
    const [client, team] = replies();
    expect(client?.getAttribute("data-role")).toBe("client");
    expect(client?.querySelector(".sp-badge")).toBeNull();
    expect(team?.getAttribute("data-role")).toBe("team");
    expect(team?.querySelector(".sp-badge")?.textContent).toBe(t("comments.team"));
    expect(team?.querySelector("time")?.getAttribute("datetime")).toBe("2026-01-15T10:00:00.000Z");
  });

  it("labels the composer and shows the platform's send shortcut", () => {
    const { input, send, root } = mount(makeFeedback([]));
    expect(input()?.getAttribute("aria-label")).toBe(t("comments.placeholder"));
    expect(input()?.maxLength).toBe(5000);
    expect(send()?.textContent).toBe(t("popup.submit"));
    // jsdom reports neither userAgentData nor a Mac platform.
    const hint = root?.querySelector(".sp-thread-foot span");
    expect(hint?.textContent).toBe(t("popup.submitHintOther"));
    // The field names the hint as its description, and the shortcut itself.
    expect(hint?.id).not.toBe("");
    expect(input()?.getAttribute("aria-describedby")).toBe(hint?.id);
    expect(input()?.getAttribute("aria-keyshortcuts")).toBe("Control+Enter Meta+Enter");
  });

  it("does not advertise the keyboard shortcut on touch screens", () => {
    mockMediaQueries(["(pointer: coarse)"]);
    try {
      const { root, send, input } = mount(makeFeedback([]));
      expect(root?.querySelector(".sp-thread-foot span")?.textContent).toBe("");
      expect(input()?.hasAttribute("aria-describedby")).toBe(false);
      expect(send()?.textContent).toBe(t("popup.submit"));
    } finally {
      mockMediaQueries([]);
    }
  });

  it("posts the trimmed text, appends the reply and clears the field", async () => {
    const { post, input, send, replies, error } = mount(makeFeedback([]));
    post.mockResolvedValue(makeComment({ body: "Done" }));
    input()!.value = "  Done  ";
    send()!.click();
    await flush();

    expect(post).toHaveBeenCalledWith("Done", expect.any(String), []);
    expect(replies().map((r) => r.textContent)).toEqual([expect.stringContaining("Done")]);
    expect(input()!.value).toBe("");
    expect(error()!.textContent).toBe("");
  });

  it("ignores an empty reply", () => {
    const { post, input, send } = mount(makeFeedback([]));
    input()!.value = "   ";
    send()!.click();
    expect(post).not.toHaveBeenCalled();
  });

  it("sends on Ctrl+Enter and on ⌘+Enter, not on Enter alone", async () => {
    const { post, input } = mount(makeFeedback([]));
    post.mockResolvedValue(makeComment());
    input()!.value = "Line one";
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(post).not.toHaveBeenCalled();
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    await flush();
    input()!.value = "Again";
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    await flush();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("shows a post in flight on Send — busy, still focusable — until it settles", async () => {
    const { post, input, send } = mount(makeFeedback([]));
    let settle: (comment: CommentResponse) => void = () => {};
    post.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    input()!.value = "Once";
    send()!.click();
    await flush();

    expect(send()!.getAttribute("aria-busy")).toBe("true");
    expect(send()!.getAttribute("aria-disabled")).toBe("true");
    expect(send()!.disabled).toBe(false);

    settle(makeComment());
    await flush();
    expect(send()!.getAttribute("aria-busy")).toBe("false");
    expect(send()!.getAttribute("aria-disabled")).toBe("false");
  });

  it("sends once while a post is in flight", async () => {
    const { post, input, send } = mount(makeFeedback([]));
    post.mockReturnValue(new Promise(() => {}));
    input()!.value = "Once";
    send()!.click();
    send()!.click();
    input()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    await flush();
    expect(post).toHaveBeenCalledOnce();
    // Read-only rather than disabled, and Send left enabled: a disabled
    // control drops the keyboard focus.
    expect(input()!.readOnly).toBe(true);
    expect(input()!.disabled).toBe(false);
    expect(send()!.disabled).toBe(false);
  });

  it("keeps the text and announces a failure, then resends it under the same clientId", async () => {
    const { post, input, send, error, replies } = mount(makeFeedback([]));
    post.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(makeComment({ body: "Retry me" }));
    input()!.value = "Retry me";
    send()!.click();
    await flush();

    expect(error()!.textContent).toBe(t("comments.error"));
    expect(input()!.value).toBe("Retry me");
    expect(input()!.readOnly).toBe(false);
    expect(send()!.disabled).toBe(false);

    send()!.click();
    await flush();
    const [[, first], [, resent]] = post.mock.calls as unknown as [[string, string], [string, string]];
    expect(resent).toBe(first);
    expect(error()!.textContent).toBe("");
    expect(replies()).toHaveLength(1);
  });

  it("says a full thread is full, rather than to try again", async () => {
    const { post, input, send, error } = mount(makeFeedback([]));
    post.mockRejectedValue(new StoreLimitError());
    input()!.value = "One too many";
    send()!.click();
    await flush();

    expect(error()!.textContent).toBe(t("comments.full"));
    expect(input()!.value).toBe("One too many");
  });

  it("gives an edited draft a new clientId after a failure, so a first attempt that landed cannot replace it", async () => {
    const { post, input, send } = mount(makeFeedback([]));
    post.mockRejectedValueOnce(new Error("response lost")).mockResolvedValueOnce(makeComment({ body: "24px" }));
    input()!.value = "16px";
    send()!.click();
    await flush();
    input()!.value = "24px";
    send()!.click();
    await flush();

    const [[, first], [body, second]] = post.mock.calls as unknown as [[string, string], [string, string]];
    expect(body).toBe("24px");
    expect(second).not.toBe(first);
  });

  it("gives the next reply a new clientId", async () => {
    const { post, input, send } = mount(makeFeedback([]));
    post.mockResolvedValue(makeComment());
    input()!.value = "First";
    send()!.click();
    await flush();
    input()!.value = "Second";
    send()!.click();
    await flush();
    const [[, first], [, second]] = post.mock.calls as unknown as [[string, string], [string, string]];
    expect(second).not.toBe(first);
  });

  it("treats a dismissed identity prompt as a silent abort", async () => {
    const { post, input, send, error, replies } = mount(makeFeedback([]));
    post.mockResolvedValue(null);
    input()!.value = "Not yet";
    send()!.click();
    await flush();

    expect(error()!.textContent).toBe("");
    expect(input()!.value).toBe("Not yet");
    expect(replies()).toHaveLength(0);
    expect(send()!.disabled).toBe(false);
  });
});

describe("buildThread — images", () => {
  const PNG = "data:image/png;base64,AAAA";
  const codec = {
    decode: async (b: Blob) => ({ width: 10, height: 10, close: () => {}, name: (b as File).name }),
    encode: (img: { name?: string }, _w: number, _h: number, type: string) => `data:${type};base64,${img.name ?? "A"}`,
  };
  const img = (name: string, type = "image/png") => new File(["x"], name, { type });

  function attachMount(feedback = makeFeedback([])) {
    const m = mount(feedback, { canAttach: true, codec: codec as never });
    return {
      ...m,
      attach: () => m.root?.querySelector<HTMLButtonElement>(".sp-thread-attach") ?? null,
      pending: () => [...(m.root?.querySelectorAll<HTMLImageElement>(".sp-thread-pending img") ?? [])],
      status: () => m.root?.querySelector<HTMLElement>('[role="status"]') ?? null,
      async pick(...files: File[]) {
        const p = m.root!.querySelector<HTMLInputElement>('input[type="file"]')!;
        Object.defineProperty(p, "files", { value: files, configurable: true });
        p.dispatchEvent(new Event("change"));
        await flush();
        await flush();
      },
      async sendText(text: string) {
        m.input()!.value = text;
        m.input()!.dispatchEvent(new Event("input"));
        m.send()!.click();
        await flush();
      },
      async paste(files: File[], text = "", items: unknown[] = []) {
        const e = new Event("paste", { cancelable: true }) as ClipboardEvent;
        Object.defineProperty(e, "clipboardData", {
          value: { files, items, getData: (k: string) => (k === "text/plain" ? text : "") },
        });
        m.input()!.dispatchEvent(e);
        await flush();
        await flush();
        return e;
      },
    };
  }

  it("picks, validates, removes, caps, sends, and retries images with clientId/focus/disabled preservation", async () => {
    expect(mount(makeFeedback([])).root?.querySelector(".sp-thread-attach, input[type='file']")).toBeNull();
    const m = attachMount();
    expect(m.attach()?.textContent).toBe(t("comments.attach"));
    expect(m.root?.querySelector<HTMLInputElement>('input[type="file"]')?.accept).toBe(
      "image/jpeg,image/png,image/webp",
    );

    await m.pick(img("anim", "image/gif"));
    expect(m.pending()).toHaveLength(0);
    expect(m.error()?.textContent).toBe(t("comments.imageError.type"));

    await m.pick(img("one"), img("two"));
    expect(m.pending().map((i) => i.src)).toEqual(["data:image/png;base64,one", "data:image/png;base64,two"]);
    expect(
      [...(m.root?.querySelectorAll(".sp-thread-pending-remove") ?? [])].map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Remove image 1", "Remove image 2"]);
    expect(m.status()?.textContent).toBe("Images attached: 2 of 4");

    m.root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();
    expect(m.pending().map((i) => i.src)).toEqual(["data:image/png;base64,two"]);
    expect(m.status()?.textContent).toBe(t("comments.imageRemoved"));

    m.send()!.click();
    await flush();
    expect(m.post).not.toHaveBeenCalled();
    expect(m.error()?.textContent).toBe(t("comments.needsText"));

    m.post.mockResolvedValue(makeComment({ id: "c-9", attachments: [{ url: PNG }] }));
    await m.sendText("See attached");
    expect(m.post).toHaveBeenCalledWith("See attached", expect.any(String), ["data:image/png;base64,two"]);
    expect(m.pending()).toHaveLength(0);
    expect(m.replies()[0]?.querySelector<HTMLImageElement>(".sp-comment-image img")?.src).toBe(PNG);

    const r = attachMount();
    r.post.mockRejectedValue(new Error("offline"));
    await r.pick(img("1"), img("2"), img("3"), img("4"), img("5"));
    expect(r.pending()).toHaveLength(4);
    expect(r.error()?.textContent).toBe("A reply holds at most 4 images.");
    expect(r.attach()?.getAttribute("aria-disabled")).toBe("true");
    const rm = r.root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!;
    r.input()!.value = "Look";
    r.input()!.dispatchEvent(new Event("input"));
    r.send()!.click();
    rm.focus();
    await flush();
    expect(rm.isConnected && document.activeElement === rm).toBe(true);
    expect(r.attach()?.getAttribute("aria-disabled")).toBe("true");
    await r.sendText("Look");
    rm.click();
    await r.sendText("Look");
    const ids = r.post.mock.calls.map(([, id]) => id);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("handles paste/drop heuristics, safe thumbnail zoom, and image-cap vs thread-cap UX", async () => {
    const m = attachMount();
    expect((await m.paste([img("pasted")])).defaultPrevented).toBe(true);
    expect((await m.paste([], "hello", [{ kind: "string" }])).defaultPrevented).toBe(false);
    expect((await m.paste([img("cells")], "https://acme.example/pricing\r\n")).defaultPrevented).toBe(false);
    for (const name of ["Screenshot 2026-12-03 at 10.24.png", "https://example.com/photo.jpg"]) {
      expect((await m.paste([img(name)], name)).defaultPrevented).toBe(true);
    }
    expect(m.pending()).toHaveLength(3);

    const drop = new Event("drop", { cancelable: true, bubbles: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", {
      value: { types: ["Files"], files: [img("doc", "application/pdf")], items: [] },
    });
    m.root!.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(m.error()?.textContent).toBe(t("comments.imageError.type"));

    const { replies } = mount(
      makeFeedback([makeComment({ attachments: [{ url: PNG }, { url: "javascript:alert(1)" }] })]),
    );
    const btns = replies()[0]?.querySelectorAll<HTMLButtonElement>(".sp-comment-image") ?? [];
    expect(btns).toHaveLength(1);
    const thumb = btns[0]!.querySelector("img")!;
    expect(thumb.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(thumb.alt).toBe("Attached image 1 of 1");
    btns[0]!.click();
    expect(btns[0]!.getAttribute("aria-expanded")).toBe("true");

    for (const [comments, key] of [
      [[], "comments.imagesFull"],
      [Array.from({ length: 100 }, (_, i) => makeComment({ id: `c-${i}` })), "comments.full"],
    ] as const) {
      const capped = attachMount(makeFeedback([...comments]));
      capped.post.mockRejectedValue(new StoreLimitError());
      await capped.pick(img("one"));
      await capped.sendText("Look");
      expect(capped.error()?.textContent).toBe(t(key));
    }

    const fullImgs = attachMount(
      makeFeedback(Array.from({ length: 10 }, (_, i) => makeComment({ id: `c-${i}`, attachments: [{ url: PNG }] }))),
    );
    expect(fullImgs.attach()?.hidden).toBe(true);
    await fullImgs.paste([img("late")]);
    expect(fullImgs.pending()).toHaveLength(0);
    expect(fullImgs.error()?.textContent).toBe(t("comments.imagesFull"));
  });

  it("covers attach click, dragover/drop, encoding-in-flight, full-draft room check, and non-CommentImageError fallback", async () => {
    const m = attachMount();
    const picker = m.root!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const clickSpy = vi.spyOn(picker, "click");
    m.attach()!.click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    await m.pick();
    await m.paste([]);
    expect(m.pending()).toHaveLength(0);

    const dragNoFiles = new Event("dragover", { cancelable: true }) as DragEvent;
    Object.defineProperty(dragNoFiles, "dataTransfer", { value: { types: ["text/plain"], dropEffect: "" } });
    m.root!.dispatchEvent(dragNoFiles);
    expect(dragNoFiles.defaultPrevented).toBe(false);

    const drag = new Event("dragover", { cancelable: true }) as DragEvent;
    Object.defineProperty(drag, "dataTransfer", { value: { types: ["Files"], dropEffect: "" } });
    m.root!.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);
    expect(drag.dataTransfer!.dropEffect).toBe("copy");

    const dropNoFiles = new Event("drop", { cancelable: true }) as DragEvent;
    Object.defineProperty(dropNoFiles, "dataTransfer", { value: { types: ["text/plain"], files: [], items: [] } });
    m.root!.dispatchEvent(dropNoFiles);
    expect(dropNoFiles.defaultPrevented).toBe(false);

    const dropImg = new Event("drop", { cancelable: true }) as DragEvent;
    Object.defineProperty(dropImg, "dataTransfer", { value: { types: ["Files"], files: [img("dropped")], items: [] } });
    m.root!.dispatchEvent(dropImg);
    await flush();
    await flush();
    expect(m.pending().map((i) => i.src)).toEqual(["data:image/png;base64,dropped"]);

    await m.pick(img("2"), img("3"), img("4"));
    m.attach()!.click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    await m.pick(img("5"));
    expect(m.error()?.textContent).toBe("A reply holds at most 4 images.");

    let release!: () => void;
    const slowCodec = {
      decode: () => new Promise<never>(() => {}),
      encode: () => {
        throw new Error("boom");
      },
    };
    const busy = mount(makeFeedback([]), {
      canAttach: true,
      codec: {
        decode: () =>
          new Promise((resolve) => {
            release = () => resolve({ width: 10, height: 10, close: () => {} });
          }),
        encode: slowCodec.encode,
      } as never,
    });
    const busyPicker = busy.root!.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(busyPicker, "files", { value: [img("slow")], configurable: true });
    busyPicker.dispatchEvent(new Event("change"));
    busy.input()!.value = "Hi";
    busy.send()!.click();
    expect(busy.post).not.toHaveBeenCalled();
    expect(busy.root!.querySelector('[role="status"]')?.textContent).toBe(t("comments.imagePreparing"));
    release();
    await flush();
    await flush();
    expect(busy.error()?.textContent).toBe(t("comments.imageError.decode"));

    let resolvePost!: (v: null) => void;
    m.post.mockReturnValue(
      new Promise((r) => {
        resolvePost = r;
      }),
    );
    m.input()!.value = "Hold";
    m.send()!.click();
    m.root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();
    m.root!.dispatchEvent(dropImg);
    expect(m.pending()).toHaveLength(4);
    resolvePost(null);
    await flush();
    for (let i = 0; i < 4; i++) m.root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();
    expect(document.activeElement).toBe(m.attach());
    Object.defineProperty(picker, "files", { value: null, configurable: true });
    picker.dispatchEvent(new Event("change"));
    m.input()!.dispatchEvent(new Event("paste"));
    const capped = mount(
      makeFeedback(Array.from({ length: 10 }, (_, i) => makeComment({ id: `f-${i}`, attachments: [{ url: PNG }] }))),
      { canAttach: true, draft: { text: "", images: [PNG] }, codec: codec as never },
    );
    capped.root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();
    expect(document.activeElement).toBe(capped.input());
  });
});
