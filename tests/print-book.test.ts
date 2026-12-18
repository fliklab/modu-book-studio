import test from "node:test";
import assert from "node:assert/strict";
import { initialBook } from "../app/book/content";
import { printLayout } from "../app/book/print-layout";
import { bookLeaves } from "../app/book/structure";
import { sizes } from "../app/book/typography";

const pages = Array.from({ length: 4 }, (_, i) => ({
  label: `장 ${i}`,
  excerpt: "",
}));
const leaves = bookLeaves(
  {
    ...initialBook,
    frontFlap: "앞",
    backFlap: "뒤",
    publicationInfo: "정보",
    backCoverText: "끝",
  },
  pages,
);

test("한 쪽씩 인쇄하면 각 판형의 원래 크기와 모든 면의 순서를 유지한다", () => {
  for (const [size, paper] of Object.entries(sizes)) {
    const { sheets, widthMm, heightMm } = printLayout(leaves, size, 1);
    assert.deepEqual(
      sheets,
      leaves.map((leaf) => [leaf]),
    );
    assert.equal(widthMm, paper.widthMm);
    assert.equal(heightMm, paper.heightMm);
  }
});

test("두 쪽씩 인쇄하면 표지부터 순서대로 짝을 짓고 마지막 홀수 쪽은 한 번만 출력한다", () => {
  const { sheets, widthMm, heightMm } = printLayout(leaves, "a5", 2);
  assert.deepEqual([widthMm, heightMm], [296, 210]);
  assert.deepEqual(
    sheets.map((sheet) => sheet.map((leaf) => leaf.kind)),
    [
      ["frontCover", "frontFlap"],
      ["publication", "body"],
      ["body", "body"],
      ["body", "backFlap"],
      ["backCover"],
    ],
  );
  assert.deepEqual(
    sheets
      .flat()
      .map((leaf) => leaf.bodyIndex)
      .filter((n) => n !== undefined),
    [0, 1, 2, 3],
  );
});

test("짝수 쪽, 표지만 있는 책, 빈 목록에는 여분의 종이를 만들지 않는다", () => {
  for (let n = 0; n <= leaves.length; n++) {
    const input = leaves.slice(0, n);
    const { sheets } = printLayout(input, "square", 2);
    assert.equal(sheets.length, Math.ceil(n / 2));
    assert.deepEqual(sheets.flat(), input);
  }
});
