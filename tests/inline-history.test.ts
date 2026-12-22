import test from "node:test";
import assert from "node:assert/strict";
import { InlineHistory } from "../app/book/inline-history";
import { InlineDraft } from "../app/book/inline-source";

function at(start: number, index = 0, field = 0, end = start) {
  return { index, field, start, end };
}

test("continuous typing and repeated backspaces each undo in one step", () => {
  const history = new InlineHistory();
  history.record("", at(0), at(1), "insertText", 0);
  history.record("가", at(1), at(2), "insertText", 500);
  history.record("가나", at(2), at(1), "deleteContentBackward", 600);
  history.record("가", at(1), at(0), "deleteContentBackward", 700);
  assert.deepEqual(history.undo(), { source: "가나", caret: at(2) });
  assert.deepEqual(history.undo(), { source: "", caret: at(0) });
  assert.equal(history.undo(), undefined);
});

test("pauses, moving between spans, selection replacement, paste and undo break typing groups", () => {
  const history = new InlineHistory();
  history.record("a", at(1), at(2), "insertText", 0);
  history.record("ab", at(2), at(3), "insertText", 1500);
  history.record("abc", at(3, 0, 1), at(4, 0, 1), "insertText", 1550);
  history.record("abcd", at(4, 1), at(5, 1), "insertText", 1600);
  history.record("abcde", at(0, 1, 0, 5), at(1, 1), "insertText", 1650);
  history.record("x", at(1, 1), at(2, 1), "insertFromPaste", 1700);
  assert.equal(history.undo()?.source, "x");
  assert.deepEqual(history.undo(), { source: "abcde", caret: at(0, 1, 0, 5) });
  history.record("abcde", at(5, 1), at(6, 1), "insertText", 1750);
  for (const source of ["abcde", "abcd", "abc", "ab", "a"]) assert.equal(history.undo()?.source, source);
  assert.equal(history.undo(), undefined);
});

test("block insertion and deletion preserve the original manuscript bytes and caret", () => {
  const history = new InlineHistory();
  const original = "\uFEFF# 제목\r\n\r\n가나다\r\n";
  const draft = new InlineDraft(original, "mdx");
  const withBox = draft.change({ type: "split", index: 1, left: "가", right: "나다", kind: "tip" });
  history.record(draft.source, at(1, 1));
  const selection = at(0, 2, 1, 10);
  history.lastCaret = selection;
  history.record(withBox.source);
  assert.deepEqual(history.undo(), { source: withBox.source, caret: selection });
  assert.deepEqual(history.undo(), { source: original, caret: at(1, 1) });
});

test("step count, text budget and importing a manuscript limit retained history", () => {
  const history = new InlineHistory(2, 6);
  for (const source of ["a", "b", "c"]) history.record(source);
  assert.equal(history.undo()?.source, "c");
  assert.equal(history.undo()?.source, "b");
  assert.equal(history.undo(), undefined);
  history.record("1234");
  history.record("567");
  assert.equal(history.undo()?.source, "567");
  assert.equal(history.undo(), undefined);
  history.record("oversized");
  assert.equal(history.undo()?.source, "oversized");
  history.record("old", at(2), at(3), "insertText", 0);
  history.clear();
  assert.equal(history.lastCaret, null);
  history.record("new", at(3), at(4), "insertText", 10);
  assert.equal(history.undo()?.source, "new");
  assert.equal(history.undo(), undefined);
});
