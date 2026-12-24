import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { canRestore, compatibleSnapshot, discardDraft, DraftSlot, readDrafts } from "../app/book/draft-storage";
import DiffPanel from "../app/book/diff-panel";
import { createBookPatch } from "../app/book/patch";
import { normalizeBook } from "../app/book/structure";
import { validSettings } from "../app/book/typography";
import { validateSources } from "../app/sources/model";
import template from "../content/book.json";

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(key) { return values.get(key) ?? null; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

const base = { title: "테스트 원고", format: "mdx", source: "기존 원고" };

test("draft recovery including empty text leaves applied data untouched", () => {
  const db = storage();
  db.setItem("onepage-book-v1", "적용한 내용");
  const slot = new DraftSlot();
  slot.write(db, base, "변경");
  slot.write(db, base, "");
  const records = readDrafts(db, base);
  assert.equal(records.length, 1);
  assert.equal(records[0].source, "");
  assert.equal(canRestore(records[0], base), true);
  assert.equal(db.getItem("onepage-book-v1"), "적용한 내용");
  slot.clear(db);
  assert.equal(db.length, 1);
});

test("an outdated draft can be retrieved but cannot be restored over a different original", () => {
  const db = storage();
  const slot = new DraftSlot();
  slot.write(db, base, "이전 버전의 임시 원고");
  const other = { ...base, source: base.source + " 다른 내용" };
  db.setItem("onepage-draft-v1:broken", "{");
  const [record] = readDrafts(db, other);
  assert.equal(record.source, "이전 버전의 임시 원고");
  assert.equal(canRestore(record, other), false);
  assert.equal(canRestore(record, { ...base, format: "md" }), false);
  assert.equal(readDrafts(db, { ...base, source: record.source }).length, 0);
});

test("two tabs start separate drafts and refuse to discard another tab's newer edit", () => {
  const db = storage();
  const first = new DraftSlot(), second = new DraftSlot();
  first.write(db, base, "가");
  second.write(db, base, "나");
  assert.equal(db.length, 2);
  second.clear(db);
  second.current = readDrafts(db, base)[0];
  first.write(db, base, "가나다");
  assert.equal(discardDraft(db, second.current), false);
  second.write(db, base, "나의 별도 원고");
  assert.equal(db.length, 2);
  second.clear(db);
  assert.equal(readDrafts(db, base)[0].source, "가나다");
});

test("storage failures keep the most recent recoverable manuscript", () => {
  const db = storage();
  const slot = new DraftSlot();
  slot.write(db, base, "처음");
  db.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.throws(() => slot.write(db, base, "다음"), /QuotaExceeded/);
  assert.equal(slot.current?.source, "처음");
  assert.equal(readDrafts(db, base)[0].source, "처음");
});

test("a stale page save cannot overwrite another tab's manuscript or style", () => {
  const { book, settings } = template;
  const snapshot = { book, settings };
  const original = JSON.stringify(snapshot);
  assert.ok(compatibleSnapshot(null, original, snapshot));
  assert.ok(compatibleSnapshot(original, JSON.stringify({ ...snapshot, page: 2 }), snapshot));
  assert.ok(!compatibleSnapshot(original, JSON.stringify({ book: { ...book, source: "수정" }, settings }), snapshot));
  assert.ok(!compatibleSnapshot(original, JSON.stringify({ book, settings: { ...settings, margin: 10 } }), snapshot));
  assert.ok(!compatibleSnapshot(original, null, snapshot));
});

test("reopening the changes panel after a reload produces no settings-only patch", () => {
  const saved = JSON.parse(JSON.stringify(template));
  const settings = validSettings(Object.fromEntries(Object.entries(saved.settings).reverse()));
  assert.equal(createBookPatch({
    version: saved.version,
    book: normalizeBook(saved.book),
    settings,
    sources: validateSources(saved.sources),
  }), "");
});

test("reopened changes distinguish unapplied drafts both with and without a prior patch", () => {
  for (const patch of ["", "+적용된 원고"]) {
    const markup = renderToStaticMarkup(createElement(DiffPanel, {
      open: true, patch, manuscriptDiff: "", onApply: () => "+새 원고", onClose() {},
    }));
    assert.match(markup, /적용 전 원고는 아래 변경사항에 포함되지 않습니다/);
    assert.match(markup, />적용 후 변경사항 복사</);
    assert.equal(markup.includes("변경사항 복사하기"), Boolean(patch));
  }
});
