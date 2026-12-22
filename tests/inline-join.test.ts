import assert from "node:assert/strict";
import test from "node:test";
import { plain, type AstNode } from "../app/book/content";
import { InlineDraft } from "../app/book/inline-source";

function edit(draft: InlineDraft, text: AstNode, value: string) {
  draft.update(text.position!, text.value!, value);
}

for (const format of ["md", "mdx"]) {
  test(`${format}: join preserves the manuscript around the boundary and returns a DOM offset`, () => {
    const prefix = "\uFEFF# 제목\r\n\r\n";
    const suffix = "\r\n\r\n마지막.\r\n";
    const draft = new InlineDraft(prefix + "첫 줄\r\n둘 &amp; 🐾  \r\n\r\n  셋" + suffix, format);
    const joined = draft.join(1);
    assert.ok(joined);
    assert.equal(joined.draft.source, prefix + "첫 줄\r\n둘 &amp; 🐾셋" + suffix);
    assert.equal(joined.field, 0);
    assert.equal(joined.offset, "첫 줄\n둘 & 🐾".length);
  });

  test(`${format}: latest edits, including intentional spaces and escaped punctuation, survive join`, () => {
    const draft = new InlineDraft("# 제목\n\n처음\n\n다음\n\n이후", format);
    const left = "공백  📖. ";
    const right = " *기호*와 {내용}\n둘째 줄";
    edit(draft, draft.blocks[0].children![0], "새 제목");
    edit(draft, draft.blocks[1].children![0], left);
    edit(draft, draft.blocks[2].children![0], right);
    edit(draft, draft.blocks[3].children![0], "새 끝");
    const original = draft.source;
    const joined = draft.join(1);
    assert.ok(joined);
    assert.equal(joined.offset, left.length);
    assert.deepEqual(joined.draft.blocks.map(plain), ["새 제목", left + right, "새 끝"]);
    assert.equal(draft.source, original);
  });

  test(`${format}: join handles empty paragraphs and preserves a single intentional space`, () => {
    for (const [source, expected, offset] of [
      ["&#x20;\n\n뒤", "뒤", 0],
      ["앞\n\n&#x20;", "앞", 1],
      ["&#x20;\n\n&#x20;", "&#x20;", 0],
      ["&#32;\n\n뒤", "&#32;뒤", 1],
    ] as const) {
      const joined = new InlineDraft(source, format).join(0);
      assert.ok(joined);
      assert.equal(joined.draft.source, expected);
      assert.equal(joined.offset, offset);
    }
    const draft = new InlineDraft("처음\n\n다음", format);
    edit(draft, draft.blocks[0].children![0], "");
    assert.equal(draft.join(0)?.draft.source, "다음");
    edit(draft, draft.blocks[1].children![0], "");
    assert.equal(draft.join(0)?.draft.source, "&#x20;");
  });

  test(`${format}: joins preserve links, emphasis and the caret field at rich-text boundaries`, () => {
    const source = "처음 **굵게** [링크][ref]\n\n*다음* 끝\n\n[ref]: /book/";
    const draft = new InlineDraft(source, format);
    edit(draft, draft.blocks[0].children!.at(-1)!.children![0], "창가🌿");
    const joined = draft.join(0);
    assert.ok(joined);
    assert.equal(joined.draft.source, source.replace("링크", "창가🌿").replace("]\n\n*", "]*"));
    assert.equal(joined.field, 3);
    assert.equal(joined.offset, "창가🌿".length);
    const bold = new InlineDraft("앞 **여기**\n\n**이어서** 끝", format).join(0);
    assert.ok(bold);
    assert.equal(bold.draft.source, "앞 **여기이어서** 끝");
    assert.equal(bold.field, 1);
    assert.equal(bold.offset, 2);
  });

  test(`${format}: plain text cannot turn into an entity, emphasis or a link at the boundary`, () => {
    for (const source of ["&amp\n\n;abc", "앞 [새\n\n링크](/url)", "*열림\n\n닫힘*"]) {
      const draft = new InlineDraft(source, format);
      const joined = draft.join(0);
      assert.ok(joined);
      assert.equal(joined.draft.blocks[0].children!.length, 1);
      assert.equal(joined.draft.blocks[0].children![0].type, "text");
      assert.equal(plain(joined.draft.blocks[0]), source.replace("\n\n", ""));
      assert.equal(joined.offset, source.indexOf("\n"));
      assert.equal(draft.source, source);
    }
  });

  test(`${format}: unsupported structures leave the session untouched`, () => {
    for (const source of [
      "앞\n\n# 제목", "앞\n\n- 목록", "![그림](/a)\n\n뒤", "앞\n\n그림 ![그림](/b)",
      "앞\n\n> 인용", "앞\n\n`코드`", "앞 **강조** [새\n\n링크](/url)",
    ]) {
      const draft = new InlineDraft(source, format);
      assert.equal(draft.join(0), null, source);
      assert.equal(draft.source, source);
    }
    const draft = new InlineDraft("내용\n\n뒤", format);
    assert.equal(draft.join(-1), null);
    assert.equal(draft.join(1), null);
    assert.equal(draft.join(0.5), null);
  });
}
