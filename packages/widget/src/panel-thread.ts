/**
 * Discussion thread of the feedback detail view: the replies, oldest first,
 * and a composer when the backend takes them. Imported by the panel only, so
 * it ships in the lazily loaded panel chunk (its CSS lives in `DETAIL_CSS`).
 */

import {
  COMMENT_BODY_MAX_LENGTH,
  type CommentResponse,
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
 * and the draft, its images, a reply in flight and its clientId must outlive
 * that.
 */
export interface ThreadDraft {
  text: string;
  /** Images attached to the draft, encoded (data URLs), in order. */
  images?: string[] | undefined;
  /** Images still being encoded — Send waits for them. */
  encoding?: number | undefined;
  /**
   * The reply last sent and its clientId, kept across its resends: the server
   * answers a resend of a reply that did land with the stored one instead of
   * adding it twice. An edited draft — its text or its images — is another
   * reply: under the first one's id, that landed first reply would come back
   * in its place.
   */
  sent?: { body: string; images: readonly string[]; clientId: string } | undefined;
  sending?: boolean | undefined;
  /** The render on screen, which a reply that lands goes to — whichever render sent it. */
  view?: ThreadView | undefined;
}

interface ThreadView {
  add(comment: CommentResponse): void;
  /** Draw the draft's images again, after one was added or removed. */
  drawImages(): void;
  /** Settle the attach button from the draft — without redrawing the images, which may hold the focus. */
  drawAttach(): void;
  input: HTMLTextAreaElement;
  send: HTMLButtonElement;
  attach: HTMLButtonElement | null;
  error: HTMLElement;
  status: HTMLElement;
}

/**
 * Show a send in flight on a render: the field read-only, Send busy (a CSS
 * spinner), the image controls inert (`drawAttach` decides them, from the
 * draft). Read-only and `aria-disabled` rather than disabled: a disabled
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
  /** Whether replies may carry images — the list response's `capabilities.commentAttachments`. */
  canAttach?: boolean | undefined;
  /** This feedback's composer state. */
  draft: ThreadDraft;
  /** Post a reply; `null` when the visitor dismissed the identity prompt. Rejects when it failed. */
  post: (body: string, clientId: string, images: readonly string[]) => Promise<CommentResponse | null>;
  /** Decode/encode primitives for attached images — the browser's canvas unless a test passes its own. */
  codec?: ImageCodec | undefined;
}

/** Numbers the composer hints, whose ids the fields point at. */
let hints = 0;

/** Whether two image lists hold the same images in the same order. */
function sameImages(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((image, index) => image === b[index]);
}

/** A comment's images that are safe to render. */
function safeImages(comment: CommentResponse): string[] {
  return (comment.attachments ?? []).map((attachment) => attachment.url).filter(isSafeImageUrl);
}

/** The thumbnails of a stored reply: each one a button that enlarges it in place. */
function buildCommentImages(comment: CommentResponse, t: TFunction): HTMLElement | null {
  const urls = safeImages(comment);
  if (urls.length === 0) return null;
  const list = el("ul", { class: "sp-comment-images", role: "list" });
  urls.forEach((url, index) => {
    const item = el("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sp-comment-image";
    button.setAttribute("aria-expanded", "false");
    const img = document.createElement("img");
    img.src = url;
    img.alt = tWithParams(t, "comments.imageAlt", { number: index + 1, count: urls.length });
    img.loading = "lazy";
    img.decoding = "async";
    // Like the feedback screenshot: a storage URL learns nothing of the host page.
    img.referrerPolicy = "no-referrer";
    button.appendChild(img);
    button.addEventListener("click", () => {
      const expanded = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(expanded));
      item.classList.toggle("sp-comment-image--expanded", expanded);
    });
    item.appendChild(button);
    list.appendChild(item);
  });
  return list;
}

/** Whether a paste's text is what the visitor copied — not an image's file name or address. */
function isPastedText(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  // Before the trim: a spreadsheet copies even one cell with a line break after it.
  if (/[\r\n\t]/.test(text)) return true;
  return !/^(https?:\/\/\S+|[^/\\]+\.(png|jpe?g|webp|gif|heic|heif|bmp|tiff?))$/i.test(value);
}

/** How many of the visitor side's replies in `comments` carry images — the store caps them per thread. */
function attachedClientReplies(comments: readonly CommentResponse[]): number {
  return comments.filter((c) => c.authorRole === "client" && (c.attachments?.length ?? 0) > 0).length;
}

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
  /** Every reply drawn so far — the attached-reply count follows the ones that land. */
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

  // The draft's images, each with a button that takes it off.
  const pending = el("ul", { class: "sp-thread-pending", role: "list", "aria-label": t("comments.attached") });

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

  let attach: HTMLButtonElement | null = null;
  let picker: HTMLInputElement | null = null;
  if (canAttach) {
    attach = document.createElement("button");
    attach.type = "button";
    attach.className = "sp-thread-attach";
    attach.appendChild(parseSvg(ICON_PAPERCLIP));
    const label = el("span");
    setText(label, t("comments.attach"));
    attach.appendChild(label);
    picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ACCEPTED_IMAGE_TYPES.join(",");
    picker.multiple = true;
    picker.hidden = true;
    picker.tabIndex = -1;
    picker.setAttribute("aria-hidden", "true");
    foot.append(attach, hint, send);
  } else {
    foot.append(hint, send);
  }
  // Filled on failure: an alert is announced when its text changes.
  const error = el("div", { class: "sp-thread-error", role: "alert" });
  // What happened to the draft's images, read out without moving the focus.
  const status = el("div", { class: "sp-visually-hidden", role: "status" });
  root.append(input);
  if (canAttach) root.append(pending);
  root.append(foot, error, status);
  if (picker) root.appendChild(picker);

  /** Whether the thread holds its most `client` replies with images — the store refuses another. */
  const imagesFull = (): boolean => attachedClientReplies(drawn) >= MAX_ATTACHED_COMMENTS_PER_FEEDBACK;

  const drawAttach = (): void => {
    if (!attach) return;
    // The store keeps a bounded number of replies with images per thread.
    const draftFull = (draft.images?.length ?? 0) + (draft.encoding ?? 0) >= MAX_COMMENT_ATTACHMENTS;
    attach.hidden = imagesFull();
    attach.setAttribute("aria-busy", String((draft.encoding ?? 0) > 0));
    attach.setAttribute("aria-disabled", String(draftFull || draft.sending === true));
  };

  const drawImages = (): void => {
    pending.replaceChildren();
    const images = draft.images ?? [];
    images.forEach((image, index) => {
      const item = el("li", { class: "sp-thread-pending-item" });
      const img = document.createElement("img");
      img.src = image;
      img.alt = tWithParams(t, "comments.imageAlt", { number: index + 1, count: images.length });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "sp-thread-pending-remove";
      remove.setAttribute("aria-label", tWithParams(t, "comments.removeImage", { number: index + 1 }));
      remove.appendChild(parseSvg(ICON_CLOSE));
      remove.addEventListener("click", () => {
        if (draft.sending) return;
        draft.images = (draft.images ?? []).filter((_, i) => i !== index);
        const view = draft.view ?? rendered;
        view.drawImages();
        setText(view.status, t("comments.imageRemoved"));
        // The focus stays in the composer: on the next image's button, else the field.
        const next = view.input.parentElement?.querySelectorAll<HTMLButtonElement>(".sp-thread-pending-remove");
        const attachButton = view.attach && !view.attach.hidden ? view.attach : null;
        (next?.[Math.min(index, (next?.length ?? 1) - 1)] ?? attachButton ?? view.input).focus();
      });
      item.append(img, remove);
      pending.appendChild(item);
    });
    pending.hidden = images.length === 0;
    drawAttach();
  };

  const rendered: ThreadView = { add, drawImages, drawAttach, input, send, attach, error, status };
  draft.view = rendered;
  drawImages();
  showSending(rendered, draft.sending === true);

  /** Encode and add `files` to the draft, as many as it still has room for. */
  const addImages = async (files: readonly File[]): Promise<void> => {
    if (!canAttach || draft.sending || files.length === 0) return;
    const room = MAX_COMMENT_ATTACHMENTS - (draft.images?.length ?? 0) - (draft.encoding ?? 0);
    const view = draft.view ?? rendered;
    setText(view.error, "");
    if (imagesFull()) {
      setText(view.error, t("comments.imagesFull"));
      return;
    }
    if (room <= 0) {
      setText(view.error, tWithParams(t, "comments.imageLimit", { max: MAX_COMMENT_ATTACHMENTS }));
      return;
    }
    const taken = files.slice(0, room);
    draft.encoding = (draft.encoding ?? 0) + taken.length;
    view.drawImages();
    setText(view.status, t("comments.imagePreparing"));
    let failure = files.length > room ? tWithParams(t, "comments.imageLimit", { max: MAX_COMMENT_ATTACHMENTS }) : "";
    let added = 0;
    for (const file of taken) {
      try {
        const image = await encodeCommentImage(file, codec);
        draft.images = [...(draft.images ?? []), image];
        added++;
      } catch (cause) {
        const reason = cause instanceof CommentImageError ? cause.reason : "decode";
        failure = t(`comments.imageError.${reason}`);
      } finally {
        draft.encoding = Math.max(0, (draft.encoding ?? 1) - 1);
      }
    }
    // The thread may have been drawn again meanwhile: settle the one on screen.
    const current = draft.view ?? rendered;
    current.drawImages();
    setText(current.error, failure);
    // Announced only when one did go in: a failure is the alert's to say.
    setText(
      current.status,
      added > 0
        ? tWithParams(t, "comments.imageAdded", { count: draft.images?.length ?? 0, max: MAX_COMMENT_ATTACHMENTS })
        : "",
    );
  };

  if (attach && picker) {
    const files = picker;
    attach.addEventListener("click", () => {
      if (attach?.getAttribute("aria-disabled") === "true") return;
      files.click();
    });
    files.addEventListener("change", () => {
      const picked = Array.from(files.files ?? []);
      // Cleared, so picking the same file again fires `change` again.
      files.value = "";
      void addImages(picked);
    });
    // A pasted screenshot goes in the draft. A paste whose text is more than
    // an image's name or address is left to the field: a spreadsheet or a
    // document puts a picture of the copied selection beside its text, while
    // a copied file (its name) or a browser's "Copy Image" (its URL) is the image.
    input.addEventListener("paste", (event) => {
      if (isPastedText(event.clipboardData?.getData("text/plain") ?? "")) return;
      const pasted = imageFilesOf(event.clipboardData);
      if (pasted.length === 0) return;
      event.preventDefault();
      void addImages(pasted);
    });
    root.addEventListener("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });
    // Any dropped file stays in the composer: left to the browser, it would
    // open the file in place of the host page, and the draft with it.
    root.addEventListener("drop", (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      // Like a pick or a paste: nothing goes in while the reply is in flight.
      if (draft.sending) return;
      const dropped = imageFilesOf(event.dataTransfer);
      if (dropped.length === 0) {
        setText((draft.view ?? rendered).error, t("comments.imageError.type"));
        return;
      }
      void addImages(dropped);
    });
  }

  const submit = async (): Promise<void> => {
    draft.text = input.value;
    const body = draft.text.trim();
    const images = [...(draft.images ?? [])];
    if (draft.sending) return;
    if ((draft.encoding ?? 0) > 0) {
      setText((draft.view ?? rendered).status, t("comments.imagePreparing"));
      return;
    }
    if (!body) {
      // Images alone are no reply: say so rather than ignore the click.
      if (images.length > 0) setText((draft.view ?? rendered).error, t("comments.needsText"));
      return;
    }
    if (draft.sent?.body !== body || !sameImages(draft.sent.images, images)) {
      draft.sent = { body, images, clientId: newClientId() };
    }
    const { clientId } = draft.sent;
    draft.sending = true;
    setText(error, "");
    showSending(rendered, true);
    let failed = "";
    let comment: CommentResponse | null = null;
    try {
      comment = await post(body, clientId, images);
    } catch (error) {
      // Retrying won't help a full thread. A thread may refuse only the
      // images: the store caps the replies that carry some — unless it holds
      // its most replies of any kind, which a reply without images meets too.
      const full = isThreadFull(error);
      const imagesOnly =
        full && images.length > 0 && drawn.filter((c) => c.authorRole === "client").length < MAX_COMMENTS_PER_FEEDBACK;
      failed = t(imagesOnly ? "comments.imagesFull" : full ? "comments.full" : "comments.error");
    }
    draft.sending = false;
    // The thread may have been drawn again meanwhile: settle the one on screen.
    const view = draft.view ?? rendered;
    showSending(view, false);
    // On failure the text and the images stay in the draft for another try.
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
