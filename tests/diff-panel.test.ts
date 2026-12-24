import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DiffPanel from "../app/book/diff-panel";
import { literalSource } from "../app/book/inline-source";
import { createManuscriptDiff } from "../app/book/patch";
import template from "../content/book.json";

function panel(patch: string, manuscriptDiff = "") {
  return renderToStaticMarkup(
    createElement(DiffPanel, { open: true, patch, manuscriptDiff, onClose() {} }),
  );
}

const guide = "변경사항을 복사해서 AI 에이전트에게 전달하세요.";

test("manuscript preview explains that copy and save include the complete book changes", () => {
  const html = panel("+책 정보와 원고", "-이전 문장\n+새 문장");
  assert.match(html, /적용한 변경사항/);
  assert.match(html, /배포된 원본과 현재 브라우저의 책/);
  assert.match(html, /사이트 원본은 그대로입니다/);
  assert.ok(html.includes(guide));
  assert.match(html, /aria-describedby="book-diff-guide"/);
  assert.match(html, /aria-label="변경사항 창 닫기"/);
  assert.match(html, /aria-label="원고 변경사항"/);
  assert.match(html, /원고 줄별 비교/);
  assert.match(html, />전체 변경사항<\/button>/);
  assert.match(html, /새 문장/);
  assert.doesNotMatch(html, /\+책 정보와 원고|변경 사항|전체 patch|diff 복사하기|unified diff/);
  assert.match(html, /복사하거나 파일로 저장하면 책 정보와 원고 등 전체 변경사항/);
  assert.match(html, /변경사항 복사하기/);
  assert.match(html, /\.patch 파일 저장/);
});

test("book-only changes give the same instructions when the preview is shortened", () => {
  const html = panel("+" + "가".repeat(600) + "긴 줄 끝");
  assert.ok(html.includes(guide));
  assert.match(html, /aria-label="전체 변경사항"/);
  assert.match(html, /미리보기에서만 줄여 표시/);
  assert.doesNotMatch(html, /긴 줄 끝|원고 줄별 비교/);
});

test("an unchanged book offers neither transfer instructions nor copy or file actions", () => {
  const html = panel("");
  assert.match(html, /원본과 같은 책입니다/);
  assert.doesNotMatch(html, /AI 에이전트|aria-describedby|복사|\.patch 파일 저장/);
});

test("manuscript preview skips generated paths and presents punctuation as plain text", () => {
  const snapshot = (source: string) => ({
    ...template,
    book: { ...template.book, source },
  });
  const diff = createManuscriptDiff(
    snapshot(literalSource("새 문장. <script>예시</script> & **강조** &#46;") + "\n"),
    snapshot("바꾸기 전.\n"),
  );
  const html = panel("+책 정보", diff);
  assert.match(html, /<pre [^>]*><span class="hunk">@@ -1,1 \+1,1 @@/);
  assert.match(html, /-바꾸기 전\./);
  assert.ok(html.includes("+새 문장. &lt;script&gt;예시&lt;/script&gt; &amp; **강조** &amp;#46;"));
  assert.doesNotMatch(html, /<script>|={5}|--- |\+\+\+ |\\354/);
});

test("preview leaves non-punctuation references alone and full changes keep their source", () => {
  const raw = "===\n--- 이전\n+++ 수정\n@@ -1 +1 @@\n+끝&#46; &#10; &#65; &#x21; &amp;";
  const preview = panel("+책 정보", raw);
  assert.ok(preview.includes("+끝. &amp;#10; &amp;#65; &amp;#x21; &amp;amp;"));
  const full = panel(raw);
  assert.match(full, /--- 이전/);
  assert.match(full, /\+\+\+ 수정/);
  assert.match(full, /\+끝&amp;#46;/);
});
