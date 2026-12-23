import type { Book } from "./content";

export const bookStorageKey = "onepage-book-v1";
const draftPrefix = "onepage-draft-v1:";

type Base = Pick<Book, "title" | "format" | "source">;
export type DraftRecord = {
  key: string;
  savedAt: number;
  title: string;
  format: string;
  base: string;
  source: string;
};

export function canRestore(record: DraftRecord, book: Base) {
  return record.format === book.format && record.base === book.source;
}

// Keep the complete draft so it can still be downloaded after a different
// manuscript is opened. The original text is an exact, format-aware baseline.
export function readDrafts(storage: Storage, book: Base) {
  const records: DraftRecord[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(draftPrefix)) continue;
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const value = JSON.parse(raw);
      if (typeof value?.base !== "string" || typeof value.source !== "string" ||
          typeof value.title !== "string" || !["md", "mdx"].includes(value.format) ||
          !Number.isFinite(value.savedAt) || value.key !== key) continue;
      if (value.source === book.source && value.format === book.format) continue;
      records.push(value);
    } catch {
      // A malformed entry must not hide other drafts or be silently removed.
    }
  }
  return records.sort((a, b) => Number(canRestore(b, book)) - Number(canRestore(a, book)) ||
    b.savedAt - a.savedAt);
}

export function discardDraft(storage: Storage, record: DraftRecord) {
  if (storage.getItem(record.key) !== JSON.stringify(record)) return false;
  storage.removeItem(record.key);
  return true;
}

// Each tab starts with its own key. Two tabs can reopen the same recovery
// record. Fork before writing and never discard another tab's newer text.
export class DraftSlot {
  current: DraftRecord | null = null;

  write(storage: Storage, book: Base, source: string) {
    const old = this.current;
    const key = old && storage.getItem(old.key) === JSON.stringify(old)
      ? old.key
      : draftPrefix + (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
    const next = { key, savedAt: Date.now(), title: book.title, format: book.format, base: book.source, source };
    storage.setItem(key, JSON.stringify(next));
    this.current = next;
  }

  clear(storage: Storage) {
    if (this.current) discardDraft(storage, this.current);
    this.current = null;
  }
}

// Page turns in another tab are harmless. Book or style edits must not be
// overwritten by a stale tab's page timer or Apply button.
export function compatibleSnapshot(
  baseline: string | null,
  current: string | null,
  target: { book: Book; settings: unknown },
) {
  if (baseline === current) return true;
  if (!current) return false;
  const previous = baseline && JSON.parse(baseline);
  const saved = JSON.parse(current);
  const matches = (snapshot: typeof target) =>
    JSON.stringify(snapshot.book) === JSON.stringify(saved.book) &&
    JSON.stringify(snapshot.settings) === JSON.stringify(saved.settings);
  return matches(target) || !!previous && matches(previous);
}
