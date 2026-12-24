import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BlockControls } from "../app/book/block-controls";
import { dropPosition } from "../app/book/block-drag";
import { InlineDraft } from "../app/book/inline-source";
import InlineEditor from "../app/book/inline-editor";

function controls(source: string, index: number, format = "mdx") {
  const draft = new InlineDraft(source, format);
  assert.equal(draft.error, "");
  return renderToStaticMarkup(createElement(BlockControls, {
    blocks: draft.blocks, index, run() {}, editFigure() {},
  }));
}

test("move commands respect document edges and hidden link definitions", () => {
  const source = "[link]: /book/\n\n# 제목\n\n본문\n\n[end]: /end/";
  const first = controls(source, 1, "md");
  const last = controls(source, 2, "md");
  assert.match(first, /<button [^>]*disabled="">[^<]*<span [^>]+>↑/);
  assert.doesNotMatch(first, /<button [^>]*disabled="">[^<]*<span [^>]+>↓/);
  assert.doesNotMatch(first, /유형 변경/);
  assert.match(last, /<button [^>]*disabled="">[^<]*<span [^>]+>↓/);
  assert.match(last, /aria-pressed="true" disabled="">단락/);
  assert.match(last, /aria-pressed="false">팁/);
});

test("duplicate is available on all blocks and only standalone images offer image editing", () => {
  const text = controls("본문과 ![그림](/image.svg)", 0, "md");
  assert.match(text, />블록 복제<\/button>/);
  assert.doesNotMatch(text, /이미지 수정/);
  for (const html of [
    controls('<Figure src="/image.svg" alt="창가" />', 0),
    controls("![그림](/image.svg)", 0, "md"),
  ]) {
    assert.match(html, />블록 복제<\/button>/);
    assert.match(html, /aria-haspopup="dialog">이미지 수정<\/button>/);
    assert.doesNotMatch(html, /유형 변경/);
  }
});

test("only offered types can be selected, with multi-paragraph flattening disabled", () => {
  const simple = controls("> [!TIP] 팁\n>\n> 본문", 0, "md");
  assert.match(simple, /aria-pressed="true" disabled="">팁/);
  assert.match(simple, /aria-pressed="false">단락/);
  const complex = controls('<Callout type="warning" title="주의">\n본문\n\n두 번째\n</Callout>', 0);
  assert.match(complex, /aria-pressed="false" disabled="" [^>]+>단락/);
  assert.match(complex, /aria-pressed="true" disabled="">주의/);
  assert.match(complex, /aria-pressed="false">요약/);
});

test("drop gaps map to final visible positions in both directions", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(gap => dropPosition(2, gap)), [0, 1, 2, 2, 3, 4]);
  assert.equal(dropPosition(4, 0), 0);
  assert.equal(dropPosition(0, 5), 4);
});

test("grips appear only in editable manuscripts with multiple visible blocks", () => {
  const render = (source: string, editing: boolean) => renderToStaticMarkup(createElement(InlineEditor, {
    editing, source, format: "md", toolbar: null, onChange() {},
  }));
  assert.doesNotMatch(render("본문\n\n[link]: /book/", true), /book-block-grip/);
  assert.doesNotMatch(render("본문\n\n다음", false), /book-block-grip/);
  assert.equal(render("본문\n\n[link]: /book/\n\n다음", true).match(/book-block-grip/g)?.length, 2);
});
