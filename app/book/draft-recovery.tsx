"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Book } from "./content";
import { canRestore, discardDraft, DraftSlot, readDrafts, type DraftRecord } from "./draft-storage";

export function downloadDraft(record: Pick<DraftRecord, "source" | "format" | "title">) {
  const url = URL.createObjectURL(new Blob([record.source], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${record.title || "원고"}-임시저장.${record.format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RecoveryDialog({ records, book, restore, discard, close }: {
  records: DraftRecord[];
  book: Book;
  restore: (record: DraftRecord) => void;
  discard: (record: DraftRecord) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState("");
  const record = records.find(item => item.key === key) ?? records[0];
  const compatible = canRestore(record, book);
  useEffect(() => {
    const el = dialog.current!;
    const previous = document.activeElement;
    el.showModal();
    el.querySelector<HTMLElement>("h2")?.focus();
    return () => {
      el.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={dialog} className="book-recovery" aria-labelledby="book-recovery-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id="book-recovery-title" tabIndex={-1}>임시저장한 원고</h2>
      {records.length > 1 && (
        <select aria-label="임시저장본 선택" value={record.key} onChange={e => setKey(e.target.value)}>
          {records.map(item => (
            <option key={item.key} value={item.key}>
              {new Date(item.savedAt).toLocaleString("ko-KR")} · {item.title}
            </option>
          ))}
        </select>
      )}
      <strong>{record.title}</strong>
      <p>{new Date(record.savedAt).toLocaleString("ko-KR")} · {record.source.length.toLocaleString("ko-KR")}자</p>
      <p>{compatible
        ? "복구하면 편집기에서 이어 쓸 수 있습니다. 적용하기를 누르기 전까지 기존 원고는 그대로입니다."
        : "현재 원고와 임시저장 당시의 원본이 다릅니다. 임시저장본을 파일로 저장해 비교해 주세요."}</p>
      <div>
        <button type="button" className="book-text-button" onClick={() => downloadDraft(record)}>원고 파일 저장</button>
        <button type="button" className="book-text-button" onClick={() => discard(record)}>버리기</button>
      </div>
      <div>
        <button type="button" className="book-mode-button" onClick={close}>나중에</button>
        {compatible && <button type="button" className="book-apply-button" onClick={() => restore(record)}>복구하기</button>}
      </div>
    </dialog>
  );
}

export function useDraftRecovery(
  ready: boolean, book: Book, draft: string, recover: (source: string) => boolean,
) {
  const [slot] = useState(() => new DraftSlot());
  const [records, setRecords] = useState<DraftRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const started = useRef(false);
  const pendingSave = useRef<(() => boolean) | null>(null);
  const dirty = draft !== book.source;

  // A Next.js link can unmount the studio without a browser pagehide event.
  useLayoutEffect(() => () => { pendingSave.current?.(); }, []);

  useLayoutEffect(() => {
    if (!ready) return;
    if (!started.current) {
      started.current = true;
      try {
        const saved = readDrafts(localStorage, book);
        setRecords(saved);
        setOpen(saved.length > 0);
      } catch {
        setStatus("임시저장본 확인 실패");
      }
    }
    if (!dirty) {
      pendingSave.current = null;
      setStatus(old => old.endsWith("적용 전") ? "" : old);
      if (slot.current) {
        try {
          slot.clear(localStorage);
          setStatus("");
        } catch {
          setStatus("임시저장본 정리 실패");
        }
      }
      return;
    }

    const current = slot.current;
    let pending = !current || current.source !== draft || current.title !== book.title;
    const flush = () => {
      if (!pending) return true;
      try {
        slot.write(localStorage, book, draft);
        pending = false;
        setStatus("임시저장됨 · 적용 전");
      } catch {
        setStatus("임시저장 실패 · 적용 전");
      }
      return !pending;
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const changed = (event: StorageEvent) => {
      if (slot.current && event.key === slot.current.key) {
        // Another tab has taken ownership or discarded this version.
        slot.current = null;
        pending = true;
        flush();
      }
    };
    const leaving = (event: BeforeUnloadEvent) => {
      flush();
      if (pending) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    setStatus(pending ? "수정 중 · 적용 전" : "임시저장됨 · 적용 전");
    // Start the first recovery point immediately. Batch subsequent keystrokes,
    // especially in manuscripts that carry embedded images.
    if (!current && !pendingSave.current) flush();
    pendingSave.current = flush;
    const id = setTimeout(flush, 250);
    window.addEventListener("storage", changed);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("beforeunload", leaving);
    return () => {
      clearTimeout(id);
      window.removeEventListener("storage", changed);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [ready, dirty, draft, book, slot]);

  const remove = (record: DraftRecord) => {
    setRecords(items => items.filter(item => item !== record));
    setOpen(false);
  };
  const refresh = () => {
    try {
      const saved = readDrafts(localStorage, book).filter(row => row.key !== slot.current?.key);
      setRecords(saved);
      setOpen(saved.length > 0);
    } catch {
      window.alert("임시저장본을 확인할 수 없습니다.");
    }
  };
  return {
    status,
    flush: () => pendingSave.current?.() ?? !dirty,
    button: records.length > 0 && (
      <button type="button" onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        refresh();
      }}>
        임시저장본
      </button>
    ),
    dialog: open && records.length > 0 && (
      <RecoveryDialog
        records={records}
        book={book}
        close={() => setOpen(false)}
        restore={record => {
          if (dirty) {
            window.alert("지금 작성 중인 원고를 먼저 적용하거나 파일로 보관해 주세요.");
            return;
          }
          try {
            if (localStorage.getItem(record.key) !== JSON.stringify(record)) {
              window.alert("다른 탭에서 임시저장본이 바뀌었습니다. 다시 선택해 주세요.");
              refresh();
              return;
            }
          } catch {
            window.alert("임시저장본을 확인할 수 없습니다.");
            return;
          }
          if (!recover(record.source)) return;
          slot.current = record;
          remove(record);
        }}
        discard={record => {
          if (!window.confirm("이 임시저장본을 버릴까요? 버린 내용은 복구할 수 없습니다.")) return;
          try {
            if (discardDraft(localStorage, record)) remove(record);
            else refresh();
          } catch {
            window.alert("임시저장본을 지우지 못했습니다.");
          }
        }}
      />
    ),
  };
}
