import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyPatch } from "diff";
import template from "../content/book.json";
import { appendCallout, calloutTypes } from "../app/book/callouts";
import { parseBook, plain, renderBook } from "../app/book/content";
import { BookHeading, ManuscriptTools } from "../app/book/editor-tools";
import InlineEditor from "../app/book/inline-editor";
import { InlineHistory } from "../app/book/inline-history";
import { InlineDraft, isCalloutBlock } from "../app/book/inline-source";
import { createBookPatch, serializeSnapshot } from "../app/book/patch";
import { normalizeBook } from "../app/book/structure";
import { fonts, validSettings } from "../app/book/typography";

for (const format of ["md", "mdx"]) {
  test(`${format} inserts around whole edited blocks and restores their text and caret`, () => {
    const draft = new InlineDraft("처음\n\n**중간** 뒤\n\n마지막\n\n[id]: /book/", format);
    const run = draft.blocks[1].children![1];
    draft.update(run.position!, " 뒤", " 방금 쓴 글");
    const caret = { index: 1, field: 1, start: 3, end: 3 };
    for (const index of [0, 1, 2, 3]) {
      const history = new InlineHistory();
      const next = draft.change({ type: "insert", index, kind: "warning" });
      history.record(draft.source, caret);
      assert.ok(isCalloutBlock(next.blocks[index]));
      assert.deepEqual(next.blocks.filter(block => !isCalloutBlock(block)).slice(0, 3).map(plain),
        ["처음", "중간 방금 쓴 글", "마지막"]);
      assert.ok(next.source.endsWith("[id]: /book/"));
      const undo = history.undo(next.source);
      assert.deepEqual(undo, { source: draft.source, caret });
      assert.equal(history.redo(undo.source)?.source, next.source);
    }
    const first = new InlineDraft("", format).change({ type: "insert", index: 0, kind: "summary" });
    assert.equal(first.blocks.length, 1);
    assert.ok(isCalloutBlock(first.blocks[0]));
  });

  test(`${format} keeps pending edits and round-trips editable boxes through JSON and patches`, () => {
    const before = "\uFEFF# 제목\r\n\r\n[링크](https://example.org) **강조**\r\n\r\n";
    const session = new InlineDraft(before + "기존", format);
    const text = session.blocks.at(-1)!.children![0];
    session.update(text.position!, "기존", "직전 입력");
    let source = session.source;
    for (const { kind, label } of calloutTypes) {
      const next = appendCallout(source, format, kind);
      assert.ok(next.startsWith(source));
      assert.doesNotMatch(next, /(?<!\r)\n/);
      const draft = new InlineDraft(next, format);
      assert.equal(draft.error, "");
      const edited: string[] = [];
      renderBook(draft.blocks.at(-1)!, "root", "", (value, position, attribute) => {
        assert.ok(position);
        edited.push(value);
        draft.update(position, value, value === label
          ? `${label} "제목" & <안전>`
          : "새 본문 {내용}\n*기호* 📖", attribute);
        return value;
      });
      assert.deepEqual(edited.sort(), [label, "내용을 입력하세요."].sort());
      source = draft.source;
    }
    assert.ok(source.startsWith(before + "직전 입력"));
    if (format === "md") assert.doesNotMatch(source, /<Callout/);
    const snapshot = structuredClone(template);
    Object.assign(snapshot.book, { source, format, title: "새 책\n제목", subtitle: "부제" });
    snapshot.settings.font = "maruBuri";
    snapshot.settings.titleFont = "notoSans";
    const patch = createBookPatch(snapshot);
    const patched = applyPatch(serializeSnapshot(template), patch);
    assert.equal(patched, serializeSnapshot(snapshot));
    const data = JSON.parse(patched as string);
    assert.deepEqual(validSettings(data.settings), snapshot.settings);
    const restored = normalizeBook(data.book);
    assert.deepEqual(restored, snapshot.book);
    const parsed = parseBook(restored.source, restored.format);
    assert.equal(parsed.error, "");
    const html = renderToStaticMarkup(renderBook(parsed.tree));
    assert.equal(html.match(/<aside/g)?.length, 3);
    for (const { kind, label } of calloutTypes) {
      assert.ok(html.includes(`data-kind="${kind}"`));
      assert.ok(html.includes(`${label} &quot;제목&quot; &amp; &lt;안전&gt;`));
    }
    assert.equal(html.match(/새 본문 \{내용\}\n\*기호\* 📖/g)?.length, 3);
    const reopened = new InlineDraft(restored.source, format);
    renderBook(reopened.blocks.at(-1)!, "root", "", (value, position, attribute) => {
      if (value.startsWith("요약")) reopened.update(position!, value, "다시 쓴 제목", attribute);
      return value;
    });
    assert.match(renderToStaticMarkup(renderBook(parseBook(reopened.source, format).tree)),
      /<strong>다시 쓴 제목<\/strong>/);
  });
}

test("box shortcuts state the destination and each visible block has a menu trigger", () => {
  const controls = (afterSelection: boolean) => renderToStaticMarkup(createElement(ManuscriptTools, {
    titleFont: "cafe24ProSlim", font: "maruBuri", afterSelection,
    onTitleFont() {}, onFont() {}, onInsert() {},
  }));
  assert.match(controls(false), /aria-label="본문 끝에 박스 추가"><span>본문 끝에 추가<\/span>/);
  assert.match(controls(true), /aria-label="선택한 단락 아래에 박스 추가"><span>선택한 단락 아래<\/span>/);
  const html = renderToStaticMarkup(createElement(InlineEditor, {
    editing: true, source: "# 제목\n\n**강조**한 단락\n\n[id]: /book/",
    format: "md", toolbar: null, onChange() {},
  }));
  assert.equal(html.match(/class="book-paragraph-plus"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/g)?.length, 2);
});

test("legacy Callout and ordinary quotes keep their rendering and safety checks", () => {
  const mdx = parseBook('<Callout title="기존">\n**본문**\n</Callout>');
  assert.equal(mdx.error, "");
  assert.match(renderToStaticMarkup(renderBook(mdx.tree)), /<aside class="book-callout"><strong>기존<\/strong>.*<strong>본문/);
  assert.ok(parseBook('<Callout type={danger()} />').error);
  const markdown = appendCallout("> 일반 인용\n\n[!TIP]: /example", "md", "tip");
  const html = renderToStaticMarkup(renderBook(parseBook(markdown, "md").tree));
  assert.match(html, /<blockquote.*일반 인용/);
  assert.match(html, /data-kind="tip"><strong>팁<\/strong>/);
});

test("book fields and local font choices are exposed with a preview and fallbacks", () => {
  const heading = renderToStaticMarkup(createElement(BookHeading, {
    book: template.book, onChange() {},
  }));
  assert.ok(heading.includes(template.book.title));
  assert.ok(heading.includes(template.book.subtitle));
  for (const font of ["maruBuri", "nanumGothic"] as const) {
    assert.equal(validSettings({ font }).font, font);
    assert.match(fonts[font].name, /기기 설치/);
    const fallback = font === "maruBuri" ? "Nanum Myeongjo" : "Noto Sans KR";
    assert.ok(fonts[font].value.includes(fallback));
    const tools = renderToStaticMarkup(createElement(ManuscriptTools, {
      titleFont: "cafe24ProSlim", font, onTitleFont() {}, onFont() {}, onInsert() {},
    }));
    assert.equal(tools.match(/<select/g)?.length, 2);
    const pickers = tools.split("</select>");
    assert.match(pickers[0], /제목 서체/);
    assert.match(pickers[0], /value="cafe24ProSlim" selected=""/);
    assert.match(pickers[1], /본문 서체/);
    assert.ok(pickers[1].includes(`value="${font}" selected=""`));
    assert.match(tools, /제목 서체 미리보기/);
    assert.match(tools, /본문 서체 미리보기/);
    assert.equal(tools.match(/<button/g)?.length, 3);
  }
});
