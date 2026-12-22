import assert from "node:assert/strict";
import test from "node:test";
import { calloutTypes } from "../app/book/callouts";
import { plain, renderBook } from "../app/book/content";
import { InlineDraft, insertedBlockIndex, isCalloutBlock } from "../app/book/inline-source";

for (const format of ["md", "mdx"]) {
  test(`${format}: caret insertion preserves pending edits, punctuation, spaces and CRLF`, () => {
    const source = "\uFEFF# 제목\r\n\r\n기존\r\n\r\n**강조** [참고][ref]\r\n\r\n[ref]: /sources/";
    const draft = new InlineDraft(source, format);
    const left = "앞 문장. ";
    const right = " <기호> & *내 글* {본문}\n다음 줄";
    draft.update(draft.blocks[0].children![0].position!, "제목", "바꾼 제목");
    draft.update(draft.blocks[1].children![0].position!, "기존", left + right);
    const original = draft.source;
    for (const { kind, label } of calloutTypes) {
      const action = { type: "split" as const, index: 1, left, right, kind };
      const next = draft.change(action);
      const target = insertedBlockIndex(action);
      assert.equal(target, 2);
      assert.equal(plain(next.blocks[0]), "바꾼 제목");
      assert.equal(plain(next.blocks[1]), left);
      assert.equal(plain(next.blocks[3]), right);
      assert.ok(next.source.startsWith("\uFEFF# 바꾼 제목\r\n"));
      assert.ok(next.source.endsWith(source.slice(source.indexOf("**강조"))));
      assert.doesNotMatch(next.source, /(?<!\r)\n/);
      const box = next.blocks[target];
      assert.ok(isCalloutBlock(box));
      if (format === "md") assert.equal(box.calloutKind, kind);
      else assert.equal(box.attributes?.find(a => a.name === "type")?.value, kind);
      const values: string[] = [];
      renderBook(box, "box", "", (value, position, attribute) => {
        values.push(value);
        next.update(position!, value, "수정한 " + value, attribute);
        return value;
      });
      assert.deepEqual(values.sort(), [label, "내용을 입력하세요."].sort());
      const removed = next.change({ type: "delete", index: target });
      assert.equal(plain(removed.blocks[1]), left);
      assert.equal(plain(removed.blocks[2]), right);
      assert.equal(draft.source, original);
    }
  });

  test(`${format}: a box at a paragraph edge does not leave a phantom paragraph`, () => {
    const source = "# 제목\n본문, &amp; 문장.\n## 다음";
    const draft = new InlineDraft(source, format);
    const text = plain(draft.blocks[1]);
    for (const [left, right] of [["", text], [text, ""]]) {
      const action = { type: "split" as const, index: 1, left, right, kind: "warning" as const };
      const next = draft.change(action);
      const index = insertedBlockIndex(action);
      assert.equal(index, left ? 2 : 1);
      assert.equal(next.blocks.length, 4);
      assert.ok(isCalloutBlock(next.blocks[index]));
      assert.equal(next.change({ type: "delete", index }).source, source);
    }
    const empty = new InlineDraft("&#x20;", format);
    const box = empty.change({ type: "split", index: 0, left: "", right: "", kind: "summary" });
    assert.equal(box.blocks.length, 1);
    assert.ok(isCalloutBlock(box.blocks[0]));
    assert.equal(box.change({ type: "delete", index: 0 }).source, "");
    const normal = empty.change({ type: "split", index: 0, left: "", right: "" });
    assert.deepEqual(normal.blocks.map(plain), ["", ""]);
  });

  test(`${format}: block-boundary insertion and removal round-trip the manuscript`, () => {
    const source = "# 제목\n문장\n\n- 목록\n\n> 인용\n\n[!TIP]: /book/";
    const draft = new InlineDraft(source, format);
    for (let index = 0; index <= draft.blocks.length; index++) {
      const action = { type: "insert" as const, index, kind: "tip" as const };
      const next = draft.change(action);
      assert.equal(insertedBlockIndex(action), index);
      assert.ok(isCalloutBlock(next.blocks[index]));
      assert.equal(next.change({ type: "delete", index }).source, source);
    }
    for (const index of [0, 2, 3, 4]) {
      assert.throws(() => draft.change({ type: "delete", index }));
    }
    const unclosed = new InlineDraft("~~~\n미완성 코드", format);
    assert.throws(() => unclosed.change({ type: "insert", index: 1, kind: "tip" }));
  });
}
