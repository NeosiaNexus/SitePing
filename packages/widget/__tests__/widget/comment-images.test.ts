// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
  CommentImageError,
  type DecodedImage,
  encodeCommentImage,
  type ImageCodec,
  imageFilesOf,
  MAX_IMAGE_SIDE,
  MAX_SOURCE_BYTES,
  TARGET_DATA_URL_LENGTH,
} from "../../src/comment-images.js";

/** A codec whose output length is `bytesPerPixel × pixels` (scaled by quality for JPEG). */
function fakeCodec(width: number, height: number, bytesPerPixel: number) {
  const close = vi.fn();
  const encode = vi.fn<ImageCodec["encode"]>((_image, w, h, type, quality = 1) => {
    const length = Math.round(w * h * bytesPerPixel * (type === "image/jpeg" ? quality : 1));
    return `data:${type};base64,${"A".repeat(length)}`;
  });
  const codec: ImageCodec = {
    decode: vi.fn(async (): Promise<DecodedImage> => ({ width, height, close })),
    encode,
  };
  return { codec, encode, close };
}

function file(type: string, size = 1000): File {
  const blob = new File(["x"], "image", { type });
  Object.defineProperty(blob, "size", { value: size });
  return blob;
}

describe("encodeCommentImage", () => {
  it("keeps a small PNG a PNG, re-encoded at its own size", async () => {
    const { codec, encode, close } = fakeCodec(100, 80, 1);

    const dataUrl = await encodeCommentImage(file("image/png"), codec);

    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(encode).toHaveBeenCalledWith(expect.anything(), 100, 80, "image/png");
    expect(close).toHaveBeenCalled();
  });

  it("re-encodes every file, never sending the bytes it was given (metadata dropped)", async () => {
    const { codec, encode } = fakeCodec(10, 10, 1);

    await encodeCommentImage(file("image/jpeg"), codec);

    expect(encode).toHaveBeenCalledWith(expect.anything(), 10, 10, "image/jpeg", 0.85);
  });

  it(`scales the longest side down to ${MAX_IMAGE_SIDE} px`, async () => {
    const { codec, encode } = fakeCodec(4000, 2000, 0.01);

    await encodeCommentImage(file("image/webp"), codec);

    expect(encode).toHaveBeenCalledWith(expect.anything(), MAX_IMAGE_SIDE, MAX_IMAGE_SIDE / 2, "image/jpeg", 0.85);
  });

  it("turns a PNG too heavy for the target into a JPEG, lowering quality then size until it fits", async () => {
    const { codec, encode } = fakeCodec(1600, 1200, 1);

    const dataUrl = await encodeCommentImage(file("image/png"), codec);

    expect(dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(dataUrl.length).toBeLessThanOrEqual(TARGET_DATA_URL_LENGTH);
    const sizes = encode.mock.calls.map(([, w]) => w);
    expect(Math.min(...sizes)).toBeLessThan(1600);
  });

  it("refuses a type the server does not take, before decoding it", async () => {
    const { codec } = fakeCodec(10, 10, 1);

    await expect(encodeCommentImage(file("image/gif"), codec)).rejects.toMatchObject({ reason: "type" });
    await expect(encodeCommentImage(file("image/svg+xml"), codec)).rejects.toBeInstanceOf(CommentImageError);
    expect(codec.decode).not.toHaveBeenCalled();
  });

  it("refuses a file too large to decode", async () => {
    const { codec } = fakeCodec(10, 10, 1);

    await expect(encodeCommentImage(file("image/jpeg", MAX_SOURCE_BYTES + 1), codec)).rejects.toMatchObject({
      reason: "size",
    });
    expect(codec.decode).not.toHaveBeenCalled();
  });

  it("reports a file the browser cannot decode", async () => {
    const codec: ImageCodec = { decode: () => Promise.reject(new Error("bad")), encode: () => "" };

    await expect(encodeCommentImage(file("image/png"), codec)).rejects.toMatchObject({ reason: "decode" });
  });

  it("gives up with `size` when even the smallest size does not fit", async () => {
    const { codec, close } = fakeCodec(1000, 1000, 50);

    await expect(encodeCommentImage(file("image/jpeg"), codec)).rejects.toMatchObject({ reason: "size" });
    expect(close).toHaveBeenCalled();
  });
});

describe("imageFilesOf", () => {
  it("keeps the image files of a paste or drop, and nothing for a text paste", () => {
    const png = file("image/png");
    const text = file("text/plain");
    expect(imageFilesOf({ files: [png, text], items: [] } as unknown as DataTransfer)).toEqual([png]);
    expect(imageFilesOf({ files: [], items: [{ kind: "string" }] } as unknown as DataTransfer)).toEqual([]);
    expect(imageFilesOf(null)).toEqual([]);
  });

  it("reads a pasted screenshot from `items` when `files` is empty", () => {
    const png = file("image/png");
    const data = { files: [], items: [{ kind: "file", getAsFile: () => png }] } as unknown as DataTransfer;
    expect(imageFilesOf(data)).toEqual([png]);
  });
});
