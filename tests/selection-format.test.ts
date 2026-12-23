import assert from "node:assert/strict";
import test from "node:test";
import { parseBook, plain } from "../app/book/content";
import { InlineHistory } from "../app/book/inline-history";
import { InlineDraft } from "../app/book/inline-source";
import { formatSelection } from "../app/book/selection-format";

const range = (start: number, end: number, field = 0, index = 0) => ({ index, field, start, end });

for (const format of ["md", "mdx"]) {
  test(`${format}: drag selection, nested emphasis, removal and merged caret offsets`, () => {
    const source = "첫 번째 문장입니다.\n\n> 인용";
    const draft = new InlineDraft(source, format);
    const bold = formatSelection(draft, format, range(4, 7), { type: "strong" });
    assert.equal(bold.next.source, "첫 번째 **문장**입니다.\n\n> 인용");
    assert.deepEqual(bold.after, range(0, 2, 1));
    const italic = formatSelection(bold.next, format, bold.after, { type: "emphasis" });
    assert.equal(italic.next.blocks[0].children?.[1].children?.[0].type, "emphasis");
    const plainBold = formatSelection(italic.next, format, italic.after, { type: "emphasis" });
    const removed = formatSelection(plainBold.next, format, plainBold.after, { type: "strong" });
    assert.equal(removed.next.source, source);
    assert.deepEqual(removed.after, range(5, 7));
  });

  test(`${format}: link edit and removal preserve nested label, title and reference definitions`, () => {
    const source = '앞 [**링크** 글][id] 뒤\n\n[id]: /before "기존 제목"\n';
    const url = "https://example.com/a(b)?x=1&y=2";
    const result = formatSelection(new InlineDraft(source, format), format, range(0, 1, 1), { type: "link", url });
    const link = parseBook(result.next.source, format).tree.children![0].children![1];
    assert.equal(link.url, url);
    assert.equal(link.title, "기존 제목");
    assert.equal(link.children![0].type, "strong");
    assert.equal(plain(link), "링크 글");
    const unlinked = formatSelection(result.next, format, result.after, { type: "unlink" });
    assert.equal(unlinked.next.source, '앞 **링크** 글 뒤\n\n[id]: /before "기존 제목"\n');
    assert.deepEqual(unlinked.after, range(0, 1, 1));
  });

  test(`${format}: callout title is protected and body formatting respects field order`, () => {
    const source = format === "md" ? "> [!TIP] 팁\n>\n> 첫 문장"
      : '<Callout type="tip" title="팁">\n첫 문장\n</Callout>';
    const draft = new InlineDraft(source, format);
    assert.throws(() => formatSelection(draft, format, range(0, 1), { type: "strong" }));
    const result = formatSelection(draft, format, range(2, 4, 1), { type: "emphasis" });
    assert.equal(result.next.source, source.replace("첫 문장", "첫 *문장*"));
    assert.deepEqual(result.after, range(0, 2, 2));
  });
}

test("live edits, Korean text and literal MDX survive link insertion, undo and redo", () => {
  const source = "\uFEFF# 처음\r\n\r\n본문\r\n\r\n**끝**\r\n";
  const draft = new InlineDraft(source, "mdx");
  const value = "첫 😀 한글 {태그} & *표시*";
  draft.update(draft.blocks[0].children![0].position!, "처음", "미적용 제목");
  draft.update(draft.blocks[1].children![0].position!, "본문", value);
  const before = range(5, 7, 0, 1);
  const prior = draft.source;
  const { next, after } = formatSelection(draft, "mdx", before, { type: "link", url: "/book" }, value);
  assert.equal(plain(next.blocks[1]), value);
  assert.equal(next.blocks[1].children![1].url, "/book");
  assert.ok(next.source.startsWith("\uFEFF# 미적용 제목\r\n\r\n"));
  assert.ok(next.source.endsWith("\r\n\r\n**끝**\r\n"));
  assert.equal(draft.source, prior);
  assert.deepEqual(after, range(0, 2, 1, 1));
  const history = new InlineHistory();
  history.record(prior, before);
  assert.deepEqual(history.undo(next.source, after), { source: prior, caret: before });
  assert.deepEqual(history.redo(prior, before), { source: next.source, caret: after });
});

test("unsafe links and stale or split selections never replace the original text", () => {
  const source = "문장😀 **다음**";
  const draft = new InlineDraft(source, "mdx");
  for (const url of ["javascript:alert(1)", "data:text/html,test", "//example.com", "/\\host", "https://", "#a\nb"]) {
    assert.throws(() => formatSelection(draft, "mdx", range(0, 2), { type: "link", url }));
  }
  for (const caret of [range(0, 0), range(2, 3), range(0, 6), range(0, 1, 3)]) {
    assert.throws(() => formatSelection(draft, "mdx", caret, { type: "strong" }));
  }
  assert.throws(() => formatSelection(draft, "mdx", range(0, 2), { type: "strong" }, "다른 글"));
  assert.equal(draft.source, source);
});

test("removing bold from part of a run preserves both styled sides", () => {
  const draft = new InlineDraft("**가나다**", "md");
  const result = formatSelection(draft, "md", range(1, 2), { type: "strong" });
  assert.equal(result.next.source, "**가**나**다**");
  assert.deepEqual(result.after, range(0, 1, 1));
});
