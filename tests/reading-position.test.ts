import assert from "node:assert/strict";
import test from "node:test";
import { parseBook } from "../app/book/content";
import { measureBlocks, readerBlock, visibleBlocks } from "../app/book/reading-position";

const tree = parseBook(`# 첫 장

[참고]: /book/

[여기][참고]를 보세요.

> [!TIP] 팁
>
> 짧은 본문

마지막 줄`, "md").tree;

// CSS columns use a 48px gap. The invisible measurement element starts
// offscreen and a long paragraph has a separate rectangle in each column.
function measure() {
  const columns = {
    getBoundingClientRect: () => ({ left: -100000 }),
    children: [[0], [0, 1], [1], [2]].map(pages => ({
      getClientRects: () => pages.map(page => ({ left: -100000 + page * 448 })),
    })),
  };
  return measureBlocks(columns as unknown as HTMLElement, visibleBlocks(tree), 448, 3);
}

test("measured page spans retain source indices across hidden definitions", () => {
  assert.deepEqual(visibleBlocks(tree), [0, 2, 3, 4]);
  assert.deepEqual([...measure()], [
    [0, { first: 3, last: 3 }],
    [2, { first: 3, last: 4 }],
    [3, { first: 4, last: 4 }],
    [4, { first: 5, last: 5 }],
  ]);
});

test("a multi-paragraph footnote does not offset later blocks", () => {
  const footnote = parseBook("주석[^1]\n\n[^1]: 첫 줄\n\n    둘째 줄\n\n다음 단락", "md");
  assert.deepEqual(visibleBlocks(footnote.tree), [0, 1, 1, 2]);
});

test("a chosen paragraph stays selected across a page break and on either side of a spread", () => {
  const blocks = measure();
  assert.equal(readerBlock(blocks, 2, 4, [4]), 2);
  assert.equal(readerBlock(blocks, 3, 3, [3, 4]), 3);
  assert.equal(readerBlock(blocks, 0, 4, [3, 4]), 0);
  assert.equal(readerBlock(blocks, null, 4, [3, 4]), 2);
});

test("page navigation and non-body pages take precedence over a stale choice", () => {
  const blocks = measure();
  assert.equal(readerBlock(blocks, 2, 5, [5]), 4);
  assert.equal(readerBlock(blocks, 3, 0, [0]), null);
  assert.equal(readerBlock(blocks, null, 6, [5, 6]), 4);
  assert.equal(readerBlock(new Map(), 2, 3, [3]), null);
});
