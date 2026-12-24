"use client";
import { useEffect, useMemo, useRef, useState } from "react";

function manuscriptPreview(diff: string) {
  // Omit the generated file names, keeping the first hunk and its line numbers.
  const start = diff.search(/^@@ /m);
  // Decode only literalSource's decimal ASCII punctuation, once, as React text.
  return diff
    .slice(Math.max(0, start))
    .replace(/&#([1-9]\d{1,2});/g, (entity, code) => {
      const char = String.fromCharCode(Number(code));
      return /[!-/:-@\[-`{-~]/.test(char) ? char : entity;
    });
}

export default function DiffPanel({
  open,
  patch,
  manuscriptDiff,
  onApply,
  onClose,
}: {
  open: boolean;
  patch: string;
  manuscriptDiff: string;
  onApply?: () => string | undefined;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [message, setMessage] = useState("");
  const [view, setView] = useState<"manuscript" | "patch">("manuscript");
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open) {
      previousFocus.current = document.activeElement as HTMLElement;
      setMessage("");
      if (!el.open) el.showModal();
    } else if (el.open) {
      el.close();
      previousFocus.current?.focus();
    }
  }, [open]);
  const showManuscript = view === "manuscript" && !!manuscriptDiff;
  const lines = useMemo(
    () => (showManuscript ? manuscriptPreview(manuscriptDiff) : patch).split("\n"),
    [showManuscript, manuscriptDiff, patch],
  );
  const shortened =
    lines.length > 2000 || lines.some((line) => line.length > 600);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("전체 변경사항을 복사했습니다.");
    } catch {
      setMessage("변경사항을 복사하지 못했습니다. .patch 파일로 저장해 주세요.");
    }
  }
  function applyAndCopy() {
    const latest = onApply?.();
    if (latest) void copy(latest);
    else if (latest === "") setMessage("적용 후 원본과 동일해 복사할 변경사항이 없습니다.");
    else setMessage("원고를 적용하지 못해 복사를 중단했습니다.");
  }
  function save() {
    const url = URL.createObjectURL(
      new Blob([patch], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "book-changes.patch";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("전체 변경사항을 book-changes.patch 파일로 저장했습니다.");
  }
  return (
    <dialog
      ref={dialog}
      className="book-diff-panel"
      aria-labelledby="book-diff-title"
      aria-describedby={patch ? "book-diff-guide" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="book-diff-title">적용한 변경사항</h2>
          <p>이 사이트에 배포된 원본과 현재 브라우저의 책을 비교합니다.</p>
        </div>
        <button aria-label="변경사항 창 닫기" onClick={onClose}>
          ×
        </button>
      </header>
      {onApply && (
        <div className="book-diff-pending">
          <strong>적용 전 원고는 아래 변경사항에 포함되지 않습니다.</strong>
          <button type="button" className="book-mode-button" onClick={applyAndCopy}>
            적용 후 변경사항 복사
          </button>
        </div>
      )}
      <div className="book-diff-file">
        <code>content/book.json</code>
        <span>{patch ? "수정됨" : "변경사항 없음"}</span>
      </div>
      {patch && manuscriptDiff && (
        <div className="book-diff-tabs">
          <button
            aria-pressed={view === "manuscript"}
            onClick={() => setView("manuscript")}
          >
            원고 줄별 비교
          </button>
          <button
            aria-pressed={view === "patch"}
            onClick={() => setView("patch")}
          >
            전체 변경사항
          </button>
        </div>
      )}
      {patch ? (
        <div className="book-diff-content">
          <pre aria-label={showManuscript ? "원고 변경사항" : "전체 변경사항"}>
            {lines.slice(0, 2000).map((line, i) => (
              <span
                key={i}
                className={
                  line.startsWith("+") && !line.startsWith("+++")
                    ? "added"
                    : line.startsWith("-") && !line.startsWith("---")
                      ? "removed"
                      : line.startsWith("@@")
                        ? "hunk"
                        : ""
                }
              >
                {line.length > 600 ? line.slice(0, 600) + " …" : line}
                {"\n"}
              </span>
            ))}
          </pre>
        </div>
      ) : (
        <div className="book-diff-empty">
          <h3>{onApply ? "마지막 적용본은 원본과 같습니다." : "원본과 같은 책입니다."}</h3>
          <p>
            {onApply
              ? "방금 고친 원고까지 보내려면 위에서 적용 후 변경사항 복사를 눌러 주세요."
              : message || "원고나 책 정보, 겉장, 스타일, 재료를 바꾼 뒤 다시 적용해 주세요."}
          </p>
        </div>
      )}
      {patch && (
        <footer>
          <p id="book-diff-guide" className="book-diff-guide">
            변경사항을 복사해서 AI 에이전트에게 전달하세요.
          </p>
          <p>
            현재 브라우저에만 적용했으며 사이트 원본은 그대로입니다.{" "}
            {shortened && "긴 내용은 미리보기에서만 줄여 표시합니다. "}
            복사하거나 파일로 저장하면 책 정보와 원고 등 전체 변경사항이 담깁니다.
          </p>
          <div>
            <button className="book-mode-button" onClick={save}>
              .patch 파일 저장
            </button>
            <button className="book-apply-button" onClick={() => copy(patch)}>
              변경사항 복사하기
            </button>
          </div>
          <span role="status">{message}</span>
        </footer>
      )}
    </dialog>
  );
}
