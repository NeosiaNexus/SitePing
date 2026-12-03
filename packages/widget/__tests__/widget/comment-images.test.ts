// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
  CommentImageError,
  encodeCommentImage,
  type ImageCodec,
  imageFilesOf,
  MAX_IMAGE_SIDE,
  MAX_SOURCE_BYTES,
  TARGET_DATA_URL_LENGTH,
} from "../../src/comment-images.js";

function fakeCodec(width: number, height: number, bytesPerPixel: number) {
  const close = vi.fn();
  const encode = vi.fn<ImageCodec["encode"]>(
    (_img, w, h, type, quality = 1) =>
      `data:${type};base64,${"A".repeat(Math.round(w * h * bytesPerPixel * (type === "image/jpeg" ? quality : 1)))}`,
  );
  const codec: ImageCodec = { decode: vi.fn(async () => ({ width, height, close })), encode };
  return { codec, encode, close };
}

const file = (type: string, size = 1000) =>
  Object.defineProperty(new File(["x"], "image", { type }), "size", { value: size });

describe("encodeCommentImage & imageFilesOf", () => {
  it("re-encodes PNG/JPEG/WebP, scales down, compresses under target, and rejects invalid/oversized/corrupt files", async () => {
    const small = fakeCodec(100, 80, 1);
    expect((await encodeCommentImage(file("image/png"), small.codec)).startsWith("data:image/png;base64,")).toBe(true);
    expect(small.encode).toHaveBeenCalledWith(expect.anything(), 100, 80, "image/png");
    expect(small.close).toHaveBeenCalled();

    const jpeg = fakeCodec(10, 10, 1);
    await encodeCommentImage(file("image/jpeg"), jpeg.codec);
    expect(jpeg.encode).toHaveBeenCalledWith(expect.anything(), 10, 10, "image/jpeg", 0.85);

    const wide = fakeCodec(4000, 2000, 0.01);
    await encodeCommentImage(file("image/webp"), wide.codec);
    expect(wide.encode).toHaveBeenCalledWith(expect.anything(), MAX_IMAGE_SIDE, MAX_IMAGE_SIDE / 2, "image/jpeg", 0.85);

    const heavy = fakeCodec(1600, 1200, 1);
    const compressed = await encodeCommentImage(file("image/png"), heavy.codec);
    expect(compressed.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(compressed.length).toBeLessThanOrEqual(TARGET_DATA_URL_LENGTH);
    expect(Math.min(...heavy.encode.mock.calls.map(([, w]) => w))).toBeLessThan(1600);

    const { codec } = fakeCodec(10, 10, 1);
    await expect(encodeCommentImage(file("image/gif"), codec)).rejects.toMatchObject({ reason: "type" });
    await expect(encodeCommentImage(file("image/svg+xml"), codec)).rejects.toBeInstanceOf(CommentImageError);
    await expect(encodeCommentImage(file("image/jpeg", MAX_SOURCE_BYTES + 1), codec)).rejects.toMatchObject({
      reason: "size",
    });
    expect(codec.decode).not.toHaveBeenCalled();

    const bad: ImageCodec = { decode: () => Promise.reject(new Error("bad")), encode: () => "" };
    await expect(encodeCommentImage(file("image/png"), bad)).rejects.toMatchObject({ reason: "decode" });

    const huge = fakeCodec(1000, 1000, 50);
    await expect(encodeCommentImage(file("image/jpeg"), huge.codec)).rejects.toMatchObject({ reason: "size" });
    expect(huge.close).toHaveBeenCalled();
  });

  it("extracts image files from DataTransfer files or items", () => {
    const png = file("image/png");
    expect(imageFilesOf({ files: [png, file("text/plain")], items: [] } as unknown as DataTransfer)).toEqual([png]);
    expect(imageFilesOf({ files: [], items: [{ kind: "string" }] } as unknown as DataTransfer)).toEqual([]);
    expect(imageFilesOf(null)).toEqual([]);
    expect(
      imageFilesOf({ files: [], items: [{ kind: "file", getAsFile: () => png }] } as unknown as DataTransfer),
    ).toEqual([png]);
  });
});
