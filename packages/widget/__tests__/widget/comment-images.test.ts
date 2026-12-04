import { describe, expect, it, vi } from "vitest";
import {
  browserImageCodec,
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
    await expect(encodeCommentImage(file("image/png"), fakeCodec(0, 10, 1).codec)).rejects.toMatchObject({
      reason: "decode",
    });
    const wrongPrefix: ImageCodec = {
      decode: async () => ({ width: 10, height: 10, close: () => {} }),
      encode: () => "data:text/plain;base64,AA==",
    };
    await expect(encodeCommentImage(file("image/jpeg"), wrongPrefix)).rejects.toMatchObject({ reason: "decode" });

    const huge = fakeCodec(1000, 1000, 50);
    await expect(encodeCommentImage(file("image/jpeg"), huge.codec)).rejects.toMatchObject({ reason: "size" });
    expect(huge.close).toHaveBeenCalled();
  });

  it("decodes and encodes through browserImageCodec (ImageBitmap, Image fallback, canvas JPEG/PNG, and missing 2d context)", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 20, height: 10, close })),
    );
    const bmp = await browserImageCodec.decode(file("image/png"));
    expect([bmp.width, bmp.height]).toEqual([20, 10]);
    bmp.close();
    expect(close).toHaveBeenCalled();

    vi.stubGlobal("createImageBitmap", undefined);
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:1");
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        naturalWidth = 30;
        naturalHeight = 15;
        decode = vi.fn(async () => {});
      },
    );
    const fallback = await browserImageCodec.decode(file("image/png"));
    expect([fallback.width, fallback.height]).toEqual([30, 15]);
    fallback.close();
    expect(revoke).toHaveBeenCalledWith("blob:1");

    const ctx = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
    const toDataURL = vi.fn((type: string) => `data:${type};base64,AA==`);
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({ width: 0, height: 0, getContext: () => ctx, toDataURL })),
    });
    expect(browserImageCodec.encode(fallback, 30, 15, "image/jpeg", 0.85)).toBe("data:image/jpeg;base64,AA==");
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 30, 15);
    expect(browserImageCodec.encode(fallback, 30, 15, "image/png")).toBe("data:image/png;base64,AA==");
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);

    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => null }) });
    expect(() => browserImageCodec.encode(fallback, 10, 10, "image/png")).toThrow(CommentImageError);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("extracts image files from DataTransfer files or items", () => {
    const png = file("image/png");
    expect(imageFilesOf({ files: [png, file("text/plain")], items: [] } as unknown as DataTransfer)).toEqual([png]);
    expect(imageFilesOf({ files: [], items: [{ kind: "string" }] } as unknown as DataTransfer)).toEqual([]);
    expect(imageFilesOf(null)).toEqual([]);
    expect(imageFilesOf({} as DataTransfer)).toEqual([]);
    expect(
      imageFilesOf({ files: [], items: [{ kind: "file", getAsFile: () => png }] } as unknown as DataTransfer),
    ).toEqual([png]);
  });
});
