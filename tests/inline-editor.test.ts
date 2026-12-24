import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseBook, plain, type AstNode } from "../app/book/content";
import InlineEditor from "../app/book/inline-editor";
import { applyTextEdits, InlineDraft, textEdit } from "../app/book/inline-source";

test("editor modes share the same text, whitespace, block structure and anchors", () => {
  const source = [
    "# 책 제목",
    "말 **굵은 글씨**와 *기울임* 사이    공백을 확인합니다. 여러 줄에\n걸쳐 쓴 문장과 [링크](https://example.com)도요.",
    "평범한   문장 한 줄\n다음 문장",
    "&#x20;",
    "두 번째 단락입니다.",
    "## 작은 제목",
    "> 인용입니다.",
    "- 목록\n- 두 번째 항목",
    "**진한 글** 뒤의 글자.",
    '<Callout title="안내 박스">\n문장입니다.\n</Callout>',
    '<Figure src="/image.svg" caption="사진 설명" />',
    "마지막 문장입니다.",
  ].join("\n\n");
  const render = (editing: boolean) => renderToStaticMarkup(createElement(InlineEditor, {
    editing, source, format: "mdx", toolbar: null, onChange() {},
  }));
  const preview = render(false);
  const editable = render(true);
  assert.doesNotMatch(preview, /contenteditable|role="textbox"|<button|tabindex/i);
  assert.match(preview, /사이    공백/);
  assert.match(preview, /평범한   문장 한 줄\n다음 문장/);
  assert.match(preview, /<span class="book-inline-text"><\/span>/);
  assert.match(preview, /<h2 [^>]*id="section-2"/);
  assert.match(preview, /<a href="https:\/\/example.com"/);
  assert.match(preview, /<img [^>]*alt="사진 설명"/);
  assert.match(editable, /contenteditable="plaintext-only"/i);
  assert.match(editable, /아래에 단락 추가/);
  // Only editing attributes and out-of-flow block controls may differ.
  assert.equal(editable
    .replace(/<button [^>]*>＋<\/button>/g, "")
    .replace(/<button [^>]*class="book-block-grip"[^>]*><\/button>/g, "")
    .replace(/ tabindex="-1"/gi, "")
    .replace(/(<span class="book-inline-text")[^>]*>/g, "$1>"), preview);
});

function nodes(node: AstNode): AstNode[] {
  return [node, ...(node.children || []).flatMap(nodes)];
}

test("inline edits preserve untouched Markdown, formatting, links and MDX", () => {
  const source = '# 제목\n\n문장 **강조**와 [링크](https://example.com).\n\n<Figure src="/image.svg" caption="캡션" />\n';
  const tree = parseBook(source).tree;
  const text = nodes(tree).filter(n => n.type === "text");
  const edit = textEdit(text[1].position, '바뀐 문장 {안전} <태그> & *기호* ');
  assert.ok(edit);
  const updated = applyTextEdits(source, [edit]);
  const parsed = parseBook(updated);
  assert.equal(parsed.error, "");
  assert.ok(plain(parsed.tree).includes('바뀐 문장 {안전} <태그> & *기호* '));
  assert.ok(updated.endsWith('**강조**와 [링크](https://example.com).\n\n<Figure src="/image.svg" caption="캡션" />\n'));
});

test("multiple edits use original offsets even when text lengths change", () => {
  const source = '# 처음\n\n가나다\n\n마지막\n';
  const text = nodes(parseBook(source).tree).filter(n => n.type === "text");
  const edits = [textEdit(text[2].position, '끝'), textEdit(text[0].position, '훨씬 긴 제목'), textEdit(text[1].position, '')];
  assert.equal(applyTextEdits(source, edits.filter(e => e !== null)), '# 훨씬 긴 제목\n\n\n\n끝\n');
  assert.equal(applyTextEdits(source, []), source);
  assert.throws(() => applyTextEdits(source, [{start: 0, end: 3, replacement: ''}, {start: 2, end: 4, replacement: ''}]));
});

test("editing MDX captions and box titles preserves attributes and safely encodes quotes", () => {
  const source = '<Callout title="원래 제목">\n본문\n</Callout>\n\n<Figure src="/image.svg" alt="그림" caption="원래 캡션" />\n';
  const elements = nodes(parseBook(source).tree).filter(n => n.name);
  const title = elements[0].attributes?.find(a => a.name === "title");
  const caption = elements[1].attributes?.find(a => a.name === "caption");
  const edits = [textEdit(title?.position, '새 "제목" & 내용', 'title'), textEdit(caption?.position, '새 캡션 {text}', 'caption')];
  const updated = applyTextEdits(source, edits.filter(e => e !== null));
  const parsed = parseBook(updated);
  assert.equal(parsed.error, "");
  const result = nodes(parsed.tree).filter(n => n.name);
  assert.equal(result[0].attributes?.find(a => a.name === "title")?.value, '새 "제목" & 내용');
  assert.equal(result[1].attributes?.find(a => a.name === "caption")?.value, '새 캡션 {text}');
  assert.ok(updated.includes('src="/image.svg" alt="그림"'));
});

function editBlock(draft: InlineDraft, index: number, value: string) {
  const text = nodes(draft.blocks[index]).find(node => node.type === "text");
  assert.ok(text?.position);
  draft.update(text.position, text.value ?? "", value);
}

function reopen(draft: InlineDraft, format = "mdx") {
  const saved = JSON.stringify({ source: draft.source, format });
  const book = JSON.parse(saved);
  const reopened = new InlineDraft(book.source, book.format);
  assert.equal(reopened.error, "");
  return reopened;
}

test("an empty manuscript accepts a first paragraph, blank saves and deleting the last paragraph", () => {
  let draft = new InlineDraft("", "mdx").change({ type: "insert", index: 0 });
  draft = reopen(draft);
  assert.deepEqual(draft.blocks.map(plain), [""]);
  editBlock(draft, 0, "처음");
  assert.equal(draft.source, "처음");
  editBlock(draft, 0, "");
  assert.deepEqual(reopen(draft).blocks.map(plain), [""]);
  editBlock(draft, 0, "지우기 전 마지막 입력");
  const empty = draft.change({ type: "delete", index: 0 });
  assert.equal(empty.source, "");
  assert.equal(reopen(empty).blocks.length, 0);
  assert.equal(draft.source, "지우기 전 마지막 입력");
});

test("insertion before, between and after blocks preserves adjacent edits and CRLF", () => {
  const original = "\uFEFF# 제목\r\n첫 문장\r\n\r\n  **강조**와 [링크](/path)\r\n";
  let draft = new InlineDraft(original, "md");
  editBlock(draft, 1, "수정한 첫 문장");
  draft = draft.change({ type: "insert", index: 0 });
  editBlock(draft, 0, "맨 앞");
  draft = draft.change({ type: "insert", index: 2 });
  editBlock(draft, 2, "제목 바로 아래");
  draft = draft.change({ type: "insert", index: 5 });
  editBlock(draft, 5, "맨 끝");
  const opened = reopen(draft, "md");
  assert.equal(opened.source, "\uFEFF맨 앞\r\n\r\n# 제목\r\n제목 바로 아래\r\n\r\n수정한 첫 문장\r\n\r\n  **강조**와 [링크](/path)\r\n\r\n맨 끝\r\n");
  assert.deepEqual(opened.blocks.map(plain), ["맨 앞", "제목", "제목 바로 아래", "수정한 첫 문장", "강조와 링크", "맨 끝"]);
});

test("deleting an edited paragraph leaves other pending edits, references and MDX intact", () => {
  const figure = '<Figure src="/img.svg" caption="그림" />';
  const box = '<Callout title="제목">\n상자 안 **강조**\n</Callout>';
  const source = "첫 줄\n\n삭제할 **문장**\n\n" + box + "\n\n" + figure + "\n\n[참고][id]\n\n[id]: /path\n";
  let draft = new InlineDraft(source, "mdx");
  editBlock(draft, 0, "더 길게 고친 첫 줄");
  editBlock(draft, 1, "중간 편집");
  const caption = draft.blocks[3].attributes?.find(a => a.name === "caption");
  assert.ok(caption?.position);
  draft.update(caption.position, "그림", "마지막 캡션", "caption");
  draft = draft.change({ type: "delete", index: 1 });
  draft = draft.change({ type: "insert", index: 2 });
  editBlock(draft, 2, "import 새 단락 {한글} <태그> & **별**");
  const opened = reopen(draft);
  assert.ok(opened.source.startsWith("더 길게 고친 첫 줄\n\n" + box + "\n\n"));
  assert.equal(plain(opened.blocks[2]), "import 새 단락 {한글} <태그> & **별**");
  assert.ok(opened.source.endsWith(figure.replace("그림", "마지막 캡션") + "\n\n[참고][id]\n\n[id]: /path\n"));
  assert.equal(opened.blocks[4].children?.[0].url, "/path");
  assert.equal(opened.blocks[1].children?.[0].children?.[1].type, "strong");
});

test("splitting uses the live caret text, preserves spaces and saves the last composition", () => {
  let draft = new InlineDraft("앞\n\n원래 내용\n\n끝", "mdx");
  editBlock(draft, 1, "조합 중");
  editBlock(draft, 2, "바뀐 끝");
  draft = draft.change({ type: "split", index: 1, left: "한글 😀 ", right: " 뒷문장" });
  assert.deepEqual(reopen(draft).blocks.map(plain), ["앞", "한글 😀 ", " 뒷문장", "바뀐 끝"]);
  draft = draft.change({ type: "split", index: 2, left: " 뒷문장", right: "" });
  for (const input of ["ㅎ", "하", "한", "한글\n마지막 입력"]) editBlock(draft, 3, input);
  assert.deepEqual(reopen(draft).blocks.map(plain), ["앞", "한글 😀 ", " 뒷문장", "한글\n마지막 입력", "바뀐 끝"]);
});

test("unsafe structural edits fail without losing the original or unsaved text", () => {
  const draft = new InlineDraft("# 제목\n\n이전 **강조**\n\n```\n열린 코드", "md");
  editBlock(draft, 1, "수정 ");
  const snapshot = draft.source;
  assert.throws(() => draft.change({ type: "delete", index: 0 }));
  assert.throws(() => draft.change({ type: "split", index: 1, left: "", right: "" }));
  assert.throws(() => draft.change({ type: "insert", index: 3 }));
  assert.equal(draft.source, snapshot);
  assert.equal(plain(reopen(draft, "md").blocks[1]), "수정 강조");
});

test("opening space beside a heading or splitting at a boundary preserves original spelling", () => {
  const source = "# 제목\n본문, &amp; 문장.\n## 다음";
  const draft = new InlineDraft(source, "md");
  for (const index of [0, 1, 2, 3]) {
    const inserted = draft.change({ type: "insert", index });
    assert.equal(inserted.change({ type: "delete", index }).source, source);
  }
  const split = draft.change({ type: "split", index: 1, left: "본문, & 문장.", right: "" });
  assert.equal(split.change({ type: "delete", index: 2 }).source, source);
});

test("deletion cannot silently move indented code into a list", () => {
  const source = "- 목록\n\n가운데 문장\n\n    코드";
  const draft = new InlineDraft(source, "md");
  assert.throws(() => draft.change({ type: "delete", index: 1 }));
  assert.equal(draft.source, source);
});

test("paragraph controls operate on whole blocks and preserve hidden link definitions", () => {
  const source = [
    "# 제목",
    "- 첫 항목\n- 둘째 항목",
    '<Callout title="제목">\n내용\n</Callout>',
    "[남길 문장][ref]",
    "[ref]: /book/",
  ].join("\r\n\r\n");
  const draft = new InlineDraft(source, "mdx");
  assert.equal(draft.blocks.at(-1)?.type, "definition");
  for (const index of [0, 1, 2]) {
    assert.throws(() => draft.change({ type: "delete", index }));
  }
  for (const index of [0, 1, 2, 3, 4]) {
    const inserted = draft.change({ type: "insert", index });
    editBlock(inserted, index, "새 단락");
    assert.equal(plain(inserted.blocks[index + 1]), plain(draft.blocks[index]));
    assert.equal(inserted.change({ type: "delete", index }).source, source);
  }
});
