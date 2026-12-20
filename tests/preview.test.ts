import test from "node:test";
import assert from "node:assert/strict";
import {
  fitIndex,
  fitScale,
  previewSize,
  zoomSteps,
} from "../app/book/preview";
import { sizes } from "../app/book/typography";

test("한 쪽과 양쪽 보기는 원래 판형을 보존하고 겉장은 양 날개와 책등을 포함한다", () => {
  const paper = { width: 500, height: 700 };
  assert.deepEqual(previewSize(paper, 1), paper);
  assert.deepEqual(previewSize(paper, 2), { width: 1000, height: 700 });
  const jacket = previewSize(paper, 1, 20);
  assert.equal(jacket.width, 320 * 2.9 + 20);
  assert.equal(jacket.height, 320 * 1.4 + 30);
  assert.deepEqual(previewSize(paper, 2, 70), {
    ...jacket,
    width: jacket.width + 50,
  });
});

test("맞춤은 모바일과 데스크톱에서 모든 판형을 가로와 세로 안에 표시한다", () => {
  for (const paper of Object.values(sizes)) {
    for (const preview of [
      previewSize(paper, 1),
      previewSize(paper, 2),
      previewSize(paper, 2, 70),
    ]) {
      for (const viewport of [
        { width: 296, height: 360 },
        { width: 600, height: 160 },
        { width: 1920, height: 1200 },
      ]) {
        const fit = fitScale(viewport, preview);
        assert.ok(fit > 0 && fit <= 1);
        assert.ok(preview.width * fit <= viewport.width + 0.001);
        assert.ok(preview.height * fit <= viewport.height + 0.001);
        assert.ok(
          fit === 1 ||
            Math.abs(preview.width * fit - viewport.width) < 0.001 ||
            Math.abs(preview.height * fit - viewport.height) < 0.001,
        );
      }
    }
  }
});

test("확대와 축소 단계는 맞춤을 기준으로 순서대로 증가한다", () => {
  assert.equal(zoomSteps[fitIndex], 1);
  assert.ok(zoomSteps[0] > 0 && zoomSteps[0] < 1);
  assert.ok(zoomSteps.at(-1)! > 1);
  zoomSteps.slice(1).forEach((step, i) => assert.ok(step > zoomSteps[i]));
});
