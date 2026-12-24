import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { plain, renderBook, safeUrl } from "../app/book/content";
import { figureData, isFigure } from "../app/book/figure-source";
import { blockKind, InlineDraft, insertedBlockIndex } from "../app/book/inline-source";

const figure = {
  src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  alt: "창가 [책] & 꽃", caption: '그림 "하나" {둘} <셋> & 넷', width: 75,
};
const duplicate = { type: "duplicate", index: 0 } as const;
const insert = { type: "figure", index: 0, figure } as const;

for (const format of ["md", "mdx"]) {
  test(`${format}: duplicate the live paragraph, keeping links, styles and hidden reference definitions`, () => {
    const draft = new InlineDraft("\uFEFF첫 줄 **강조** [참고][ref]\r\n\r\n[ref]: /book/\r\n", format);
    draft.update(draft.blocks[0].children![0].position!, "첫 줄 ", "바꾼 문장. ");
    const next = draft.change(duplicate);
    assert.equal(insertedBlockIndex(duplicate), 1);
    assert.deepEqual(next.blocks.map(plain), ["바꾼 문장. 강조 참고", "바꾼 문장. 강조 참고", ""]);
    assert.equal(next.blocks[1].children!.at(-1)?.url, "/book/");
    assert.equal(next.change({ type: "delete", index: 1 }).source, draft.source);
    assert.throws(() => draft.change({ ...duplicate, index: 1 }));
    assert.throws(() => new InlineDraft("~~~\ncode", format).change(duplicate));
  });

  test(`${format}: duplicate boxes and lists as two independent blocks`, () => {
    const box = new InlineDraft("본문", format).change({ type: "convert", index: 0, kind: "tip" });
    assert.deepEqual(box.change(duplicate).blocks.map(blockKind), ["tip", "tip"]);
    for (const source of ["1. 첫째\n2. 둘째\n   - 안쪽", "  - 하나\n  - 둘"]) {
      const lists = new InlineDraft(source, format).change(duplicate);
      assert.equal(lists.blocks.length, 2);
      assert.equal(plain(lists.blocks[0]), plain(lists.blocks[1]));
    }
  });

  test(`${format}: insert, edit, duplicate, resize, move and delete an image without changing adjacent text`, () => {
    const draft = new InlineDraft("\uFEFF# 제목\r\n첫 문장\r\n\r\n**둘째**\r\n", format);
    draft.update(draft.blocks[1].children![0].position!, "첫 문장", "고친 문장.");
    const next = draft.change({ ...insert, index: 2 });
    const block = next.blocks[2];
    assert.deepEqual(figureData(block), figure);
    assert.equal(blockKind(block), undefined);
    assert.ok(isFigure(block));
    assert.doesNotMatch(next.source, /(?<!\r)\n/);
    const markup = renderToStaticMarkup(renderBook(block));
    assert.match(markup, /<figure style="width:75%;margin-inline:auto">/);
    assert.match(markup, /<figcaption>그림 &quot;하나&quot; \{둘\} &lt;셋&gt; &amp; 넷<\/figcaption>/);
    assert.match(markup, /alt="창가 \[책\] &amp; 꽃"/);
    assert.doesNotMatch(markup, /\[폭 |<p>/);
    const caption = '수정한 "설명" {그림} <script> & ](';
    renderBook(block, "box", "", (value, position, attribute) => {
      next.update(position!, value, caption, attribute);
      return value;
    });
    const edited = { ...figure, caption };
    assert.deepEqual(next.figureAt(2), edited);
    const pair = next.change({ ...duplicate, index: 2 });
    assert.deepEqual(pair.figureAt(2), edited);
    assert.deepEqual(pair.figureAt(3), edited);
    const resized = { ...edited, width: 25, src: "/그림 (1).png?a=1&b=2" };
    const moved = pair.change({ ...insert, index: 2, replace: true, figure: resized })
      .change({ type: "move", index: 2, to: 3 });
    assert.deepEqual(moved.figureAt(2), edited);
    assert.deepEqual(moved.figureAt(3), resized);
    assert.equal(moved.change({ type: "delete", index: 2 }).change({ type: "delete", index: 2 }).source, draft.source);
  });

  test(`${format}: insert a figure at the caret or either edge without an extra blank paragraph`, () => {
    for (const [left, right] of [["첫", " 문장"], ["", "처음"], ["마지막", ""], ["", ""]]) {
      const draft = new InlineDraft((left + right) || "&#x20;", format);
      const action = { ...insert, split: { left, right } };
      const next = draft.change(action);
      const index = insertedBlockIndex(action);
      assert.equal(index, left ? 1 : 0);
      assert.deepEqual(next.figureAt(index), figure);
      assert.deepEqual(next.blocks.filter((_, i) => i !== index).map(plain), [left, right].filter(Boolean));
    }
  });

  test(`${format}: reject unsafe or structurally ambiguous image changes`, () => {
    const draft = new InlineDraft("**문장**", format);
    assert.throws(() => draft.change({ ...insert, replace: true }));
    assert.throws(() => draft.change({ ...insert, split: { left: "", right: "문장" } }));
    for (const src of ["javascript:alert(1)", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,abc<script>", "//host/img.png"]) {
      assert.equal(safeUrl(src, true), "");
      assert.throws(() => draft.change({ ...insert, figure: { ...figure, src } }));
    }
    for (const width of [0, 24, 101, NaN])
      assert.throws(() => draft.change({ ...insert, figure: { ...figure, width } }));
    assert.equal(draft.source, "**문장**");
  });
}

test("ordinary Markdown images keep their original display until explicitly edited", () => {
  const source = '![꽃](/flower.png "사진 제목")\n\n앞 ![그림](/image.png) 뒤';
  const draft = new InlineDraft(source, "md");
  assert.equal(isFigure(draft.blocks[0]), false);
  assert.match(renderToStaticMarkup(renderBook(draft.blocks[0])), /<p[^>]*><img [^>]*title="사진 제목"/);
  assert.equal(draft.figureAt(0)?.caption, "사진 제목");
  assert.equal(draft.figureAt(1), null);
  assert.throws(() => draft.change({ ...insert, index: 1, replace: true }));
  assert.equal(draft.change({ ...insert, replace: true }).figureAt(0)?.width, 75);
});

test("an imported Figure with additional metadata cannot be silently overwritten", () => {
  const draft = new InlineDraft('<Figure src="/a" credit="사진가" />', "mdx");
  assert.throws(() => draft.change({ ...insert, replace: true }));
});
