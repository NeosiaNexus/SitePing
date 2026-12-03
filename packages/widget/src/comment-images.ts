/** Re-encodes reply images on a canvas (dropping metadata) and downscales to fit {@link TARGET_DATA_URL_LENGTH}. */

import { COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH, MAX_COMMENT_ATTACHMENTS } from "@siteping/core";

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const TARGET_DATA_URL_LENGTH = Math.floor(
  (COMMENT_ATTACHMENTS_TOTAL_MAX_LENGTH * 0.9) / MAX_COMMENT_ATTACHMENTS,
);
export const MAX_IMAGE_SIDE = 1600;

export type CommentImageFailure = "type" | "size" | "decode";

export class CommentImageError extends Error {
  constructor(readonly reason: CommentImageFailure) {
    super(`[siteping] Image not attached: ${reason}`);
    this.name = "CommentImageError";
  }
}

export interface DecodedImage {
  width: number;
  height: number;
  close(): void;
}

export interface ImageCodec<Image extends DecodedImage = DecodedImage> {
  decode(file: Blob): Promise<Image>;
  encode(image: Image, width: number, height: number, type: "image/png" | "image/jpeg", quality?: number): string;
}

export const browserImageCodec: ImageCodec<DecodedImage & { source: CanvasImageSource }> = {
  async decode(file) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    }
    const url = URL.createObjectURL(file);
    try {
      const img = Object.assign(new Image(), { src: url });
      await img.decode();
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  encode(image, width, height, type, quality) {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new CommentImageError("decode");
    if (type === "image/jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image.source, 0, 0, width, height);
    return canvas.toDataURL(type, quality);
  },
};

/** Re-encode `file` to a data URL <= `target` (keeps small PNGs as PNG; otherwise JPEG). */
export async function encodeCommentImage<Image extends DecodedImage>(
  file: Blob,
  codec: ImageCodec<Image>,
  target = TARGET_DATA_URL_LENGTH,
): Promise<string> {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) throw new CommentImageError("type");
  if (file.size > MAX_SOURCE_BYTES) throw new CommentImageError("size");

  const image = await codec.decode(file).catch(() => {
    throw new CommentImageError("decode");
  });
  try {
    if (!(image.width > 0 && image.height > 0)) throw new CommentImageError("decode");
    let scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
    for (let first = true; ; first = false) {
      const w = Math.max(1, Math.round(image.width * scale));
      const h = Math.max(1, Math.round(image.height * scale));
      if (first && file.type === "image/png") {
        const png = codec.encode(image, w, h, "image/png");
        if (png.startsWith("data:image/png") && png.length <= target) return png;
      }
      for (const q of [0.85, 0.72, 0.6, 0.5] as const) {
        const jpeg = codec.encode(image, w, h, "image/jpeg", q);
        if (!jpeg.startsWith("data:image/jpeg")) throw new CommentImageError("decode");
        if (jpeg.length <= target) return jpeg;
      }
      if (Math.min(w, h) <= 320) throw new CommentImageError("size");
      scale *= 0.75;
    }
  } finally {
    image.close();
  }
}

/** Image files from a clipboard paste or drop (`[]` when none). */
export function imageFilesOf(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  const list = files.length
    ? files
    : Array.from(data.items ?? []).flatMap((it) =>
        it.kind === "file" ? [it.getAsFile()].filter((f): f is File => !!f) : [],
      );
  return list.filter((f) => f.type.startsWith("image/"));
}
