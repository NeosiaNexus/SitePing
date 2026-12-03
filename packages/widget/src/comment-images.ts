/**
 * Images a visitor attaches to a reply: every picked, pasted or dropped file
 * is decoded and drawn again on a canvas, so what is sent is pixels only —
 * no EXIF (GPS, camera), no PNG text chunks — downscaled and re-encoded
 * until its data URL fits {@link TARGET_DATA_URL_LENGTH}, which keeps a reply
 * with every image under the server's total cap.
 *
 * Imported by the panel's thread only, so it ships in the lazy panel chunk.
 */

import { COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH, MAX_COMMENT_ATTACHMENTS } from "@siteping/core";

/** The image types a reply takes — the ones the server accepts. */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** A file larger than this is refused before it is decoded: a 20 MB photo is already far past what is sent. */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

/** Longest data URL one encoded image may be, so a reply with every image stays under the server's total. */
export const TARGET_DATA_URL_LENGTH = Math.floor(
  (COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH * 0.9) / MAX_COMMENT_ATTACHMENTS,
);

/** Longest side of an encoded image, in pixels — a screenshot stays legible, a photo stays light. */
export const MAX_IMAGE_SIDE = 1600;

/** The shortest side an image is shrunk to before giving up on fitting it. */
const MIN_IMAGE_SIDE = 320;

/** JPEG qualities tried in turn at one size. */
const JPEG_QUALITIES = [0.85, 0.72, 0.6, 0.5] as const;

/** Why an image could not be attached. */
export type CommentImageFailure = "type" | "size" | "decode";

export class CommentImageError extends Error {
  constructor(readonly reason: CommentImageFailure) {
    super(`[siteping] Image not attached: ${reason}`);
    this.name = "CommentImageError";
  }
}

/** A decoded image, ready to draw. */
export interface DecodedImage {
  width: number;
  height: number;
  /** Release what decoding held (an `ImageBitmap`). */
  close(): void;
}

/**
 * The decode/encode primitives — a seam so tests run without a real canvas
 * (jsdom has none).
 */
export interface ImageCodec<Image extends DecodedImage = DecodedImage> {
  decode(file: Blob): Promise<Image>;
  /** Draw `image` at `width`×`height` and encode it; JPEG gets a white background (no alpha). */
  encode(image: Image, width: number, height: number, type: "image/png" | "image/jpeg", quality?: number): string;
}

interface BitmapImage extends DecodedImage {
  source: CanvasImageSource;
}

/** Decode through `createImageBitmap`, else an `<img>` over an object URL (older Safari). */
async function decodeInBrowser(file: Blob): Promise<BitmapImage> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The browser's codec: a canvas per encode. */
export const browserImageCodec: ImageCodec<BitmapImage> = {
  decode: decodeInBrowser,
  encode(image, width, height, type, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new CommentImageError("decode");
    if (type === "image/jpeg") {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image.source, 0, 0, width, height);
    return canvas.toDataURL(type, quality);
  },
};

/** Whether `type` is one a reply takes. */
export function isAcceptedImageType(type: string): boolean {
  return (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(type);
}

/**
 * Re-encode `file` into a data URL that fits {@link TARGET_DATA_URL_LENGTH}:
 * at most {@link MAX_IMAGE_SIDE} pixels a side; a PNG stays a PNG when it
 * fits that way (screenshots of text stay crisp), anything else becomes a
 * JPEG, its quality lowered, then its size, until it fits.
 *
 * @throws {@link CommentImageError} — `type` for a file that is not JPEG,
 *   PNG or WebP, `size` for one too large to decode or to fit, `decode` for
 *   one the browser cannot read.
 */
export async function encodeCommentImage<Image extends DecodedImage>(
  file: Blob,
  codec: ImageCodec<Image>,
  target = TARGET_DATA_URL_LENGTH,
): Promise<string> {
  if (!isAcceptedImageType(file.type)) throw new CommentImageError("type");
  if (file.size > MAX_SOURCE_BYTES) throw new CommentImageError("size");

  let image: Image;
  try {
    image = await codec.decode(file);
  } catch {
    throw new CommentImageError("decode");
  }
  try {
    if (!(image.width > 0 && image.height > 0)) throw new CommentImageError("decode");
    let scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
    const size = () => ({
      width: Math.max(1, Math.round(image.width * scale)),
      height: Math.max(1, Math.round(image.height * scale)),
    });

    if (file.type === "image/png") {
      const { width, height } = size();
      const png = codec.encode(image, width, height, "image/png");
      if (png.startsWith("data:image/png") && png.length <= target) return png;
    }
    for (;;) {
      const { width, height } = size();
      for (const quality of JPEG_QUALITIES) {
        const jpeg = codec.encode(image, width, height, "image/jpeg", quality);
        if (!jpeg.startsWith("data:image/jpeg")) throw new CommentImageError("decode");
        if (jpeg.length <= target) return jpeg;
      }
      if (Math.min(width, height) <= MIN_IMAGE_SIDE) throw new CommentImageError("size");
      scale *= 0.75;
    }
  } finally {
    image.close();
  }
}

/** The image files of a paste or a drop — `[]` when it holds none, so text pastes are left alone. */
export function imageFilesOf(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  // Some browsers hand a pasted screenshot through `items` only.
  const pasted =
    files.length > 0
      ? files
      : Array.from(data.items ?? []).flatMap((item) => {
          const file = item.kind === "file" ? item.getAsFile() : null;
          return file ? [file] : [];
        });
  return pasted.filter((file) => file.type.startsWith("image/"));
}
