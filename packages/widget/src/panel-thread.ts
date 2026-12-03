/**
 * Discussion thread of the feedback detail view: the replies, oldest first,
 * and a composer when the backend takes them. Imported by the panel only, so
 * it ships in the lazily loaded panel chunk (its CSS lives in `DETAIL_CSS`).
 */

import {
  COMMENT_BODY_MAX_LENGTH,
  type CommentResponse,
  extractAttachmentUrls,
  type FeedbackResponse,
  isSafeImageUrl,
  isThreadFull,
  MAX_ATTACHED_COMMENTS_PER_FEEDBACK,
  MAX_COMMENT_ATTACHMENTS,
  MAX_COMMENTS_PER_FEEDBACK,
  newClientId,
} from "@siteping/core";
import {
  ACCEPTED_IMAGE_TYPES,
  browserImageCodec,
  CommentImageError,
  encodeCommentImage,
  type ImageCodec,
  imageFilesOf,
} from "./comment-images.js";
import { el, formatRelativeDate, isMacPlatform, parseSvg, setText } from "./dom-utils.js";
import { type TFunction, tWithParams } from "./i18n/index.js";
import { ICON_CLOSE, ICON_PAPERCLIP } from "./icons.js";
import { isCoarsePointer } from "./viewport.js";

/**
 * A feedback's composer, kept by the panel across renders of its thread: a
 * list reload or a panel action's `refresh()` draws the detail view again,
 * and the draft, a reply in flight and its clientId must outlive that.
 */
export interface ThreadDraft {
  text: string;
  images?: string[] | undefined;
  encoding?: number | undefined;
  /**
   * The text last sent and its clientId, kept across its resends: the server
   * answers a resend of a reply that did land with the stored one instead of
   * adding it twice. An edited draft is another reply — under the first
   * one's id, that landed first text would come back in its place.
   */
  sent?: { body: string; images: readonly string[]; clientId: string } | undefined;
  sending?: boolean | undefined;
  /** The render on screen, which a reply that lands goes to — whichever render sent it. */
  view?: ThreadView | undefined;
}

interface ThreadView {
  add(comment: CommentResponse): void;
  drawImages(): void;
  drawAttach(): void;
  input: HTMLTextAreaElement;
  send: HTMLButtonElement;
  attach: HTMLButtonElement | null;
  error: HTMLElement;
  status: HTMLElement;
}

/**
 * Show a send in flight on a render: the field read-only, Send busy (a CSS
 * spinner). Read-only and `aria-disabled` rather than disabled: a disabled
 * control drops the keyboard focus, and the identity prompt could not hand
 * it back on close.
 */
function showSending(view: ThreadView, sending: boolean): void {
  view.input.readOnly = sending;
  view.send.setAttribute("aria-busy", String(sending));
  view.send.setAttribute("aria-disabled", String(sending));
  view.drawAttach();
}

export interface ThreadOptions {
  t: TFunction;
  locale: string;
  /** Whether the backend takes replies — the list response's `capabilities.comments`. */
  canPost: boolean;
  canAttach?: boolean | undefined;
  /** This feedback's composer state. */
  draft: ThreadDraft;
  /** Post a reply; `null` when the visitor dismissed the identity prompt. Rejects when it failed. */
  post: (body: string, clientId: string, images: readonly string[]) => Promise<CommentResponse | null>;
  codec?: ImageCodec | undefined;
}

/** Numbers the composer hints, whose ids the fields point at. */
let hints = 0;

function buildCommentImages(comment: CommentResponse, t: TFunction): HTMLElement | null {
  const urls = extractAttachmentUrls(comment.attachments).filter(isSafeImageUrl);
  if (urls.length === 0) return null;
  const list = el("ul", { class: "sp-comment-images", role: "list" });
  list.append(
    ...urls.map((url, index) => {
      const item = el("li");
      const btn = el("button", { type: "button", class: "sp-comment-image", "aria-expanded": "false" });
      btn.appendChild(
        el("img", {
          src: url,
          alt: tWithParams(t, "comments.imageAlt", { number: index + 1, count: urls.length }),
          loading: "lazy",
          decoding: "async",
          referrerpolicy: "no-referrer",
        }),
      );
      btn.addEventListener("click", () => {
        const open = btn.getAttribute("aria-expanded") !== "true";
        btn.setAttribute("aria-expanded", String(open));
        item.classList.toggle("sp-comment-image--expanded", open);
      });
      item.appendChild(btn);
      return item;
    }),
  );
  return list;
}

const isPastedText = (text: string) =>
  Boolean(text.trim()) &&
  (/[\r\n\t]/.test(text) || !/^(https?:\/\/\S+|[^/\\]+\.(png|jpe?g|webp|gif|heic|heif|bmp|tiff?))$/i.test(text.trim()));

/** The thread under the message — `null` when there is nothing to read and no way to reply. */
export function buildThread(
  feedback: FeedbackResponse,
  { t, locale, canPost, canAttach = false, draft, post, codec = browserImageCodec }: ThreadOptions,
): HTMLElement | null {
  // A server that predates threads sends no `comments` at all.
  const comments = feedback.comments ?? [];
  if (!canPost && comments.length === 0) return null;

  const root = el("div");
  // A labelled list: a screen reader hears where the replies start, and how
  // many there are (`role` too: WebKit drops it from an unstyled list).
  // Polite: a reply that lands is read out, not just drawn.
  const list = el("ol", {
    class: "sp-thread-list",
    role: "list",
    "aria-label": t("comments.title"),
    "aria-live": "polite",
  });
  const shown = new Set<string>();
  const drawn: CommentResponse[] = [];
  const add = (comment: CommentResponse): void => {
    // A reload may have brought the reply in before its own answer did.
    if (shown.has(comment.id)) return;
    shown.add(comment.id);
    drawn.push(comment);
    const item = el("li", { class: "sp-detail-message sp-comment", "data-role": comment.authorRole });
    const head = el("div", { class: "sp-comment-head" });
    const author = el("span");
    setText(author, comment.authorName);
    head.appendChild(author);
    if (comment.authorRole === "team") {
      const badge = el("span", { class: "sp-badge" });
      setText(badge, t("comments.team"));
      head.appendChild(badge);
    }
    const time = el("time", { datetime: comment.createdAt });
    setText(time, formatRelativeDate(comment.createdAt, locale));
    head.appendChild(time);
    const body = el("div");
    setText(body, comment.body);
    item.append(head, body);
    const images = buildCommentImages(comment, t);
    if (images) item.appendChild(images);
    list.appendChild(item);
  };
  for (const comment of comments) add(comment);
  root.appendChild(list);
  if (!canPost) return root;

  draft.images ??= [];
  const input = document.createElement("textarea");
  input.className = "sp-input sp-thread-input";
  input.rows = 3;
  input.maxLength = COMMENT_BODY_MAX_LENGTH;
  input.placeholder = t("comments.placeholder");
  input.setAttribute("aria-label", input.placeholder);
  input.value = draft.text;
  input.addEventListener("input", () => {
    draft.text = input.value;
  });

  const pending = canAttach
    ? el("ul", { class: "sp-thread-pending", role: "list", "aria-label": t("comments.attached") })
    : null;
  const foot = el("div", { class: "sp-thread-foot" });
  // Left empty on touch screens, like the feedback form's hint: no hardware
  // keyboard to press the shortcut with. The span keeps Send on the right.
  const hint = el("span", { id: `sp-thread-hint-${++hints}` });
  if (!isCoarsePointer()) {
    setText(hint, t(isMacPlatform() ? "popup.submitHintMac" : "popup.submitHintOther"));
    input.setAttribute("aria-describedby", hint.id);
    input.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
  }
  const send = document.createElement("button");
  send.type = "button";
  send.className = "sp-btn-primary";
  setText(send, t("popup.submit"));
  const attach = canAttach ? (el("button", { type: "button", class: "sp-thread-attach" }) as HTMLButtonElement) : null;
  const picker = canAttach
    ? (el("input", {
        type: "file",
        accept: ACCEPTED_IMAGE_TYPES.join(","),
        multiple: "",
        hidden: "",
        tabindex: "-1",
        "aria-hidden": "true",
      }) as HTMLInputElement)
    : null;
  if (attach) {
    const label = el("span");
    setText(label, t("comments.attach"));
    attach.append(parseSvg(ICON_PAPERCLIP), label);
    foot.append(attach, hint, send);
  } else {
    foot.append(hint, send);
  }
  // Filled on failure: an alert is announced when its text changes.
  const error = el("div", { class: "sp-thread-error", role: "alert" });
  const status = el("div", { class: "sp-visually-hidden", role: "status" });
  root.append(input, ...(pending ? [pending] : []), foot, error, status, ...(picker ? [picker] : []));

  const imagesFull = () =>
    drawn.filter((c) => c.authorRole === "client" && (c.attachments?.length ?? 0) > 0).length >=
    MAX_ATTACHED_COMMENTS_PER_FEEDBACK;
  const currentView = () => draft.view ?? rendered;
  const drawAttach = (): void => {
    if (!attach) return;
    attach.hidden = imagesFull();
    attach.setAttribute("aria-busy", String((draft.encoding ?? 0) > 0));
    attach.setAttribute(
      "aria-disabled",
      String((draft.images?.length ?? 0) + (draft.encoding ?? 0) >= MAX_COMMENT_ATTACHMENTS || draft.sending === true),
    );
  };
  const drawImages = (): void => {
    if (!pending) return;
    const images = draft.images ?? [];
    pending.replaceChildren(
      ...images.map((image, index) => {
        const item = el("li", { class: "sp-thread-pending-item" });
        const remove = el("button", {
          type: "button",
          class: "sp-thread-pending-remove",
          "aria-label": tWithParams(t, "comments.removeImage", { number: index + 1 }),
        });
        remove.appendChild(parseSvg(ICON_CLOSE));
        remove.addEventListener("click", () => {
          if (draft.sending) return;
          draft.images = (draft.images ?? []).filter((_, i) => i !== index);
          const view = currentView();
          view.drawImages();
          setText(view.status, t("comments.imageRemoved"));
          const btns = view.input.parentElement?.querySelectorAll<HTMLButtonElement>(".sp-thread-pending-remove");
          const fallback = view.attach && !view.attach.hidden ? view.attach : view.input;
          (btns?.[Math.min(index, (btns?.length ?? 1) - 1)] ?? fallback).focus();
        });
        item.append(
          el("img", {
            src: image,
            alt: tWithParams(t, "comments.imageAlt", { number: index + 1, count: images.length }),
          }),
          remove,
        );
        return item;
      }),
    );
    pending.hidden = images.length === 0;
    drawAttach();
  };

  const rendered: ThreadView = { add, drawImages, drawAttach, input, send, attach, error, status };
  draft.view = rendered;
  drawImages();
  showSending(rendered, draft.sending === true);

  if (attach && picker) {
    const addImages = async (files: readonly File[]): Promise<void> => {
      if (draft.sending || !files.length) return;
      const room = MAX_COMMENT_ATTACHMENTS - (draft.images?.length ?? 0) - (draft.encoding ?? 0);
      const limitMsg = tWithParams(t, "comments.imageLimit", { max: MAX_COMMENT_ATTACHMENTS });
      const view = currentView();
      setText(view.error, "");
      if (imagesFull()) return setText(view.error, t("comments.imagesFull"));
      if (room <= 0) return setText(view.error, limitMsg);
      const taken = files.slice(0, room);
      const before = draft.images?.length ?? 0;
      draft.encoding = (draft.encoding ?? 0) + taken.length;
      view.drawImages();
      setText(view.status, t("comments.imagePreparing"));
      let failure = files.length > room ? limitMsg : "";
      for (const file of taken) {
        try {
          draft.images = [...(draft.images ?? []), await encodeCommentImage(file, codec)];
        } catch (cause) {
          failure = t(`comments.imageError.${cause instanceof CommentImageError ? cause.reason : "decode"}`);
        } finally {
          draft.encoding = Math.max(0, (draft.encoding ?? 1) - 1);
        }
      }
      const cur = currentView();
      const count = draft.images?.length ?? 0;
      cur.drawImages();
      setText(cur.error, failure);
      setText(
        cur.status,
        count > before ? tWithParams(t, "comments.imageAdded", { count, max: MAX_COMMENT_ATTACHMENTS }) : "",
      );
    };
    attach.addEventListener("click", () => {
      if (attach.getAttribute("aria-disabled") !== "true") picker.click();
    });
    picker.addEventListener("change", () => {
      const picked = Array.from(picker.files ?? []);
      picker.value = "";
      void addImages(picked);
    });
    input.addEventListener("paste", (e) => {
      if (isPastedText(e.clipboardData?.getData("text/plain") ?? "")) return;
      const pasted = imageFilesOf(e.clipboardData);
      if (pasted.length) {
        e.preventDefault();
        void addImages(pasted);
      }
    });
    root.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    root.addEventListener("drop", (e) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      if (draft.sending) return;
      const dropped = imageFilesOf(e.dataTransfer);
      if (!dropped.length) return setText(currentView().error, t("comments.imageError.type"));
      void addImages(dropped);
    });
  }

  const submit = async (): Promise<void> => {
    draft.text = input.value;
    const body = draft.text.trim();
    const images = [...(draft.images ?? [])];
    if (draft.sending) return;
    if ((draft.encoding ?? 0) > 0) return setText((draft.view ?? rendered).status, t("comments.imagePreparing"));
    if (!body) {
      if (images.length > 0) setText((draft.view ?? rendered).error, t("comments.needsText"));
      return;
    }
    const prev = draft.sent;
    const sameDraft =
      prev?.body === body && prev.images.length === images.length && prev.images.every((img, i) => img === images[i]);
    const sent = sameDraft ? prev : { body, images, clientId: newClientId() };
    draft.sent = sent;
    const { clientId } = sent;
    draft.sending = true;
    setText(error, "");
    showSending(rendered, true);
    let failed = "";
    let comment: CommentResponse | null = null;
    try {
      comment = await post(body, clientId, images);
    } catch (error) {
      // Retrying won't help a full thread.
      const full = isThreadFull(error);
      const imagesOnly =
        full && images.length > 0 && drawn.filter((c) => c.authorRole === "client").length < MAX_COMMENTS_PER_FEEDBACK;
      failed = t(imagesOnly ? "comments.imagesFull" : full ? "comments.full" : "comments.error");
    }
    draft.sending = false;
    // The thread may have been drawn again meanwhile: settle the one on screen.
    const view = draft.view ?? rendered;
    showSending(view, false);
    // On failure the text stays in the field for another try.
    setText(view.error, failed);
    if (comment) {
      view.add(comment);
      view.input.value = draft.text = "";
      draft.images = [];
      draft.sent = undefined;
      view.drawImages();
    }
  };
  send.addEventListener("click", () => void submit());
  // Same shortcut as the feedback popup — Enter alone starts a new line.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    }
  });
  return root;
}
