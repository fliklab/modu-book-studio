import assert from "node:assert/strict";
import test from "node:test";
import { plain, renderBook } from "../app/book/content";
import {
  adjacentBlockIndex, blockKind, canConvertToParagraph, InlineDraft, insertedBlockIndex,
  type BlockKind,
} from "../app/book/inline-source";

const convert = (draft: InlineDraft, kind: BlockKind, index = 0) =>
  draft.change({ type: "convert", index, kind });

for (const format of ["md", "mdx"]) {
  test(`${format}: moving visible blocks preserves unsaved text, BOM, CRLF and hidden definitions`, () => {
    const draft = new InlineDraft("\uFEFF첫 문장\r\n\r\n[ref]: /book/\r\n\r\n**둘째** [참고][ref]\r\n\r\n셋째\r\n", format);
    assert.equal(adjacentBlockIndex(draft.blocks, 0, -1), -1);
    assert.equal(adjacentBlockIndex(draft.blocks, 0, 1), 2);
    assert.equal(adjacentBlockIndex(draft.blocks, 2, -1), 0);
    assert.equal(adjacentBlockIndex(draft.blocks, 3, 1), -1);
    draft.update(draft.blocks[0].children![0].position!, "첫 문장", "수정한 문장.");
    draft.update(draft.blocks[3].children![0].position!, "셋째", "마지막");
    const original = draft.source;
    const action = { type: "move" as const, index: 0, to: 3 };
    const moved = draft.change(action);
    assert.equal(insertedBlockIndex(action), 3);
    assert.deepEqual(moved.blocks.map(plain), ["둘째 참고", "", "마지막", "수정한 문장."]);
    assert.ok(moved.source.startsWith("\uFEFF**둘째** [참고][ref]\r\n\r\n[ref]: /book/\r\n"));
    assert.equal(moved.blocks[0].children!.at(-1)?.url, "/book/");
    assert.equal(moved.change({ type: "move", index: 3, to: 0 }).source, original);
    assert.equal(draft.source, original);
    for (const to of [-1, 1, 1.5, 4]) assert.throws(() => draft.change({ ...action, to }));
    assert.throws(() => draft.change({ ...action, index: 1 }));
  });

  test(`${format}: a multiline paragraph converts through every box type and back without losing markup`, () => {
    const source = "첫 줄  \r\n**강조**와 [링크][ref]\r\n둘째 줄\r\n\r\n[ref]: /book/\r\n";
    let draft = new InlineDraft(source, format);
    for (const [kind, label] of [["tip", "팁"], ["warning", "주의"], ["summary", "요약"]] as const) {
      draft = convert(draft, kind);
      assert.equal(blockKind(draft.blocks[0]), kind);
      assert.ok(draft.source.includes(label));
      assert.ok(canConvertToParagraph(draft.blocks[0]));
      assert.doesNotMatch(draft.source, /(?<!\r)\n/);
    }
    assert.equal(convert(draft, "paragraph").source, source);
    const blank = new InlineDraft("&#x20;", format);
    assert.equal(convert(convert(blank, "tip"), "paragraph").source, blank.source);
  });

  test(`${format}: an edited title and body survive a style change, a move and unboxing`, () => {
    const draft = convert(new InlineDraft("첫 줄 **강조**\n\n옆 문장", format), "tip");
    const title = "내 제목 *안내* <a> & {표시}";
    const body = "고친 줄. ";
    renderBook(draft.blocks[0], "box", "", (value, position, attribute) => {
      if (value === "팁") draft.update(position!, value, title, attribute);
      if (value === "첫 줄 ") draft.update(position!, value, body);
      return value;
    });
    const warning = convert(draft, "warning");
    const moved = warning.change({ type: "move", index: 0, to: 1 });
    assert.equal(blockKind(moved.blocks[1]), "warning");
    const paragraph = convert(moved, "paragraph", 1).blocks[1];
    assert.deepEqual(paragraph.children?.map(node => node.type), ["strong", "break", "text", "strong"]);
    assert.equal(plain(paragraph.children![0]), title);
    assert.equal(plain(paragraph), title + body + "강조");
  });

  test(`${format}: a move can separate touching headings but must not merge lists or swallow content`, () => {
    const draft = new InlineDraft("먼저\n# 제목\n마지막", format);
    const moved = draft.change({ type: "move", index: 1, to: 0 });
    assert.deepEqual(moved.blocks.map(plain), ["제목", "먼저", "마지막"]);
    assert.throws(() => convert(draft, "tip", 1));
    for (const source of ["- 목록\n\n구분\n\n- 항목", "단락\n\n~~~\n미완성 코드"]) {
      const unsafe = new InlineDraft(source, format);
      assert.throws(() => unsafe.change({ type: "move", index: 1, to: 0 }));
      assert.equal(unsafe.source, source);
    }
  });

  test(`${format}: multi-paragraph boxes can switch styles without flattening their content`, () => {
    const source = format === "md"
      ? "> [!TIP] 제목\n>\n> 첫째\n>\n> 둘째"
      : '<Callout title="제목" type="tip">\n첫째\n\n둘째\n</Callout>';
    const draft = new InlineDraft(source, format);
    assert.equal(canConvertToParagraph(draft.blocks[0]), false);
    assert.throws(() => convert(draft, "paragraph"));
    assert.equal(convert(convert(draft, "summary"), "tip").source, source);
  });

  test(`${format}: a custom title remains editable when the body was cleared`, () => {
    const draft = convert(new InlineDraft("본문", format), "summary");
    renderBook(draft.blocks[0], "box", "", (value, position, attribute) => {
      draft.update(position!, value, value === "요약" ? "내 제목" : "", attribute);
      return value;
    });
    const paragraph = convert(draft, "paragraph");
    assert.equal(paragraph.source, "**내 제목**");
    assert.equal(plain(paragraph.blocks[0]), "내 제목");
  });
}

test("ambiguous or additional MDX attributes are never discarded", () => {
  for (const extra of ['title="또 다른 제목"', 'id="keep"']) {
    const source = `<Callout type="tip" title="제목" ${extra}>\n본문\n</Callout>`;
    const draft = new InlineDraft(source, "mdx");
    assert.equal(canConvertToParagraph(draft.blocks[0]), false);
    assert.throws(() => convert(draft, "paragraph"));
    assert.equal(draft.source, source);
  }
});
