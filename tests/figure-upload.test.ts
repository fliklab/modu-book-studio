import { strict as assert } from "node:assert";
import test from "node:test";
import { figureSize, validateFigureFile } from "../app/book/figure-upload";

test("figure imports accept only the four image formats with matching signatures", async () => {
  for (const [type, header] of Object.entries({
    "image/png": "\x89PNG\r\n\x1a\n",
    "image/jpeg": "\xff\xd8\xff\xe0",
    "image/gif": "GIF87a",
    "image/webp": "RIFF1234WEBP",
  })) {
    await validateFigureFile(new File([Buffer.from(header, "latin1")], "test", { type }));
    await assert.rejects(validateFigureFile(new File(["<svg/>"], "fake.png", { type })), /일치/);
  }
  await assert.rejects(validateFigureFile(new File(["<svg/>"], "test.svg", { type: "image/svg+xml" })), /PNG/);
});

test("figure import rejects empty and oversized files before decoding", async () => {
  await assert.rejects(validateFigureFile(new File([], "empty.gif", { type: "image/gif" })), /빈 파일/);
  const large = new File([new ArrayBuffer(12 * 1024 * 1024 + 1)], "large.jpg", { type: "image/jpeg" });
  await assert.rejects(validateFigureFile(large), /12MB/);
});

test("figure sizing preserves aspect ratio without upscaling or zero dimensions", () => {
  assert.deepEqual(figureSize(100, 45), { width: 100, height: 45 });
  assert.deepEqual(figureSize(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(figureSize(3000, 4000), { width: 1200, height: 1600 });
  assert.deepEqual(figureSize(1, 16000), { width: 1, height: 1600 });
  for (const [width, height] of [[0, 0], [1, NaN], [20000, 1], [8192, 8192]]) {
    assert.throws(() => figureSize(width, height));
  }
});
