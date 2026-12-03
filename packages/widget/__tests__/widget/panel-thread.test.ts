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
  /** A codec that turns every file into a tiny PNG data URL naming it. */
  const codec = {
    decode: async (blob: Blob) => ({ width: 10, height: 10, close: () => {}, name: (blob as File).name }),
    encode: (image: { name?: string }, _w: number, _h: number, type: string) =>
      `data:${type};base64,${image.name ?? "A"}`,
  };

  function image(name: string, type = "image/png"): File {
    return new File(["x"], name, { type });
  }

  function attachMount(feedback = makeFeedback([]), options: Partial<ThreadOptions> = {}) {
    const mounted = mount(feedback, { canAttach: true, codec: codec as never, ...options });
    const picker = () => mounted.root?.querySelector<HTMLInputElement>('input[type="file"]') ?? null;
    return {
      ...mounted,
      attach: () => mounted.root?.querySelector<HTMLButtonElement>(".sp-thread-attach") ?? null,
      pending: () => [...(mounted.root?.querySelectorAll<HTMLImageElement>(".sp-thread-pending img") ?? [])],
      status: () => mounted.root?.querySelector<HTMLElement>('[role="status"]') ?? null,
      async pick(...files: File[]) {
        Object.defineProperty(picker(), "files", { value: files, configurable: true });
        picker()!.dispatchEvent(new Event("change"));
        await flush();
        await flush();
      },
    };
  }

  it("offers no attach button unless the backend takes images", () => {
    const { root } = mount(makeFeedback([]));
    expect(root?.querySelector(".sp-thread-attach")).toBeNull();
    expect(root?.querySelector('input[type="file"]')).toBeNull();
  });

  it("attaches picked images to the draft, with a remove button each, and announces them", async () => {
    const { attach, pick, pending, status, root } = attachMount();
    expect(attach()?.textContent).toBe(t("comments.attach"));
    expect(root?.querySelector<HTMLInputElement>('input[type="file"]')?.accept).toBe("image/jpeg,image/png,image/webp");

    await pick(image("one"), image("two"));

    expect(pending().map((img) => img.src)).toEqual(["data:image/png;base64,one", "data:image/png;base64,two"]);
    const removes = root?.querySelectorAll(".sp-thread-pending-remove") ?? [];
    expect([...removes].map((b) => b.getAttribute("aria-label"))).toEqual(["Remove image 1", "Remove image 2"]);
    expect(status()?.textContent).toBe("Images attached: 2 of 4");
  });

  it("sends the images with the text, then clears both", async () => {
    const { pick, input, send, post, pending, replies } = attachMount();
    post.mockResolvedValue(makeComment({ id: "c-9", attachments: [{ url: PNG }] }));
    await pick(image("one"));
    input()!.value = "See the screenshot";
    input()!.dispatchEvent(new Event("input"));

    send()!.click();
    await flush();

    expect(post).toHaveBeenCalledWith("See the screenshot", expect.any(String), ["data:image/png;base64,one"]);
    expect(pending()).toHaveLength(0);
    expect(input()!.value).toBe("");
    expect(replies()[0]?.querySelector<HTMLImageElement>(".sp-comment-image img")?.src).toBe(PNG);
  });

  it("takes an image off the draft", async () => {
    const { pick, pending, root, status } = attachMount();
    await pick(image("one"), image("two"));

    root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();

    expect(pending().map((img) => img.src)).toEqual(["data:image/png;base64,two"]);
    expect(status()?.textContent).toBe(t("comments.imageRemoved"));
  });

  it("keeps at most four images and says so", async () => {
    const { pick, pending, error, attach } = attachMount();

    await pick(image("1"), image("2"), image("3"), image("4"), image("5"));

    expect(pending()).toHaveLength(4);
    expect(error()?.textContent).toBe("A reply holds at most 4 images.");
    expect(attach()?.getAttribute("aria-disabled")).toBe("true");
  });

  it("says why a file was not attached", async () => {
    const { pick, pending, error } = attachMount();

    await pick(image("anim", "image/gif"));

    expect(pending()).toHaveLength(0);
    expect(error()?.textContent).toBe(t("comments.imageError.type"));
  });

  it("attaches a pasted screenshot, and leaves a text paste alone", async () => {
    const { input, pending } = attachMount();
    const pasted = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasted, "clipboardData", {
      value: { files: [image("pasted")], items: [], getData: () => "" },
    });
    const text = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(text, "clipboardData", {
      value: { files: [], items: [{ kind: "string" }], getData: () => "hello" },
    });

    input()!.dispatchEvent(pasted);
    input()!.dispatchEvent(text);
    await flush();
    await flush();

    expect(pasted.defaultPrevented).toBe(true);
    expect(text.defaultPrevented).toBe(false);
    expect(pending().map((img) => img.src)).toEqual(["data:image/png;base64,pasted"]);
  });

  it("asks for a few words rather than sending images alone", async () => {
    const { pick, send, post, error } = attachMount();
    await pick(image("one"));

    send()!.click();
    await flush();

    expect(post).not.toHaveBeenCalled();
    expect(error()?.textContent).toBe(t("comments.needsText"));
  });

  it("resends under the same clientId only while the text and the images are unchanged", async () => {
    const { pick, input, send, post, root } = attachMount();
    post.mockRejectedValue(new Error("offline"));
    await pick(image("one"));
    input()!.value = "Look";
    input()!.dispatchEvent(new Event("input"));

    send()!.click();
    await flush();
    send()!.click();
    await flush();
    root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!.click();
    send()!.click();
    await flush();

    const ids = post.mock.calls.map(([, clientId]) => clientId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("says a full thread refuses images, not the reply, when one with images meets the cap", async () => {
    const { pick, input, send, post, error } = attachMount();
    post.mockRejectedValue(new StoreLimitError());
    await pick(image("one"));
    input()!.value = "Look";
    input()!.dispatchEvent(new Event("input"));

    send()!.click();
    await flush();

    expect(error()?.textContent).toBe(t("comments.imagesFull"));
  });

  it("renders a reply's safe images as thumbnails that enlarge in place, without a referrer", () => {
    const comment = makeComment({ attachments: [{ url: PNG }, { url: "javascript:alert(1)" }] });
    const { replies } = mount(makeFeedback([comment]));

    const buttons = replies()[0]?.querySelectorAll<HTMLButtonElement>(".sp-comment-image") ?? [];
    expect(buttons).toHaveLength(1);
    const img = buttons[0]!.querySelector("img")!;
    expect(img.referrerPolicy).toBe("no-referrer");
    expect(img.alt).toBe("Attached image 1 of 1");
    buttons[0]!.click();
    expect(buttons[0]!.getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps the attach button inert after a failed send with a full draft", async () => {
    const { pick, input, send, post, attach } = attachMount();
    post.mockRejectedValue(new Error("offline"));
    await pick(image("1"), image("2"), image("3"), image("4"));
    input()!.value = "Look";
    input()!.dispatchEvent(new Event("input"));

    send()!.click();
    await flush();

    expect(attach()?.getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves a paste that carries text to the field, even with a picture of it", async () => {
    const { input, pending } = attachMount();
    const sheet = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(sheet, "clipboardData", {
      value: {
        files: [image("cells")],
        items: [],
        // One spreadsheet cell holding a URL: copied with a line break after it.
        getData: (type: string) => (type === "text/plain" ? "https://acme.example/pricing\r\n" : ""),
      },
    });

    input()!.dispatchEvent(sheet);
    await flush();

    expect(sheet.defaultPrevented).toBe(false);
    expect(pending()).toHaveLength(0);
  });

  it("attaches a copied image file or a browser's copied image, whose text is only its name or address", async () => {
    const { input, pending } = attachMount();
    for (const text of ["Screenshot 2026-12-03 at 10.24.png", "https://example.com/photo.jpg"]) {
      const copied = new Event("paste", { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(copied, "clipboardData", {
        value: { files: [image(text)], items: [], getData: () => text },
      });
      input()!.dispatchEvent(copied);
      expect(copied.defaultPrevented).toBe(true);
    }
    await flush();
    await flush();

    expect(pending()).toHaveLength(2);
  });

  it("keeps the focus on a remove button when a send fails", async () => {
    const { pick, input, send, post, root } = attachMount();
    post.mockRejectedValue(new Error("offline"));
    await pick(image("one"));
    input()!.value = "Look";
    input()!.dispatchEvent(new Event("input"));
    const remove = root!.querySelector<HTMLButtonElement>(".sp-thread-pending-remove")!;

    send()!.click();
    remove.focus();
    await flush();

    expect(remove.isConnected).toBe(true);
    expect(document.activeElement).toBe(remove);
  });

  it("keeps a dropped file that is no image from opening in place of the page", () => {
    const { root, error } = attachMount();
    const drop = new Event("drop", { cancelable: true, bubbles: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", {
      value: { types: ["Files"], files: [image("doc", "application/pdf")], items: [] },
    });

    root!.dispatchEvent(drop);

    expect(drop.defaultPrevented).toBe(true);
    expect(error()?.textContent).toBe(t("comments.imageError.type"));
  });

  it("says the thread is full, not its images, when a reply with images meets the reply cap", async () => {
    const full = Array.from({ length: 100 }, (_, i) => makeComment({ id: `c-${i}` }));
    const { pick, input, send, post, error } = attachMount(makeFeedback(full));
    post.mockRejectedValue(new StoreLimitError());
    await pick(image("one"));
    input()!.value = "Look";
    input()!.dispatchEvent(new Event("input"));

    send()!.click();
    await flush();

    expect(error()?.textContent).toBe(t("comments.full"));
  });

  it("refuses images once the thread holds its most replies with images, whatever the way in", async () => {
    const full = Array.from({ length: 10 }, (_, i) => makeComment({ id: `c-${i}`, attachments: [{ url: PNG }] }));
    const { input, pending, error } = attachMount(makeFeedback(full));
    const pasted = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasted, "clipboardData", { value: { files: [image("late")], items: [], getData: () => "" } });

    input()!.dispatchEvent(pasted);
    await flush();

    expect(pending()).toHaveLength(0);
    expect(error()?.textContent).toBe(t("comments.imagesFull"));
  });

  it("hides the attach button once the thread holds its most replies with images", () => {
    const full = Array.from({ length: 10 }, (_, i) => makeComment({ id: `c-${i}`, attachments: [{ url: PNG }] }));
    const { attach } = attachMount(makeFeedback(full));

    expect(attach()?.hidden).toBe(true);
  });
});
