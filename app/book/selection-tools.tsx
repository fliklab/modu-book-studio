"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { calloutPlaceholder } from "./callouts";
import type { InlineCaret } from "./inline-history";
import type { InlineDraft } from "./inline-source";
import { formatSelection, type SelectionAction } from "./selection-format";

type Props = {
  root: RefObject<HTMLDivElement | null>;
  draft: InlineDraft;
  format: string;
  onApply: (next: InlineDraft, before: InlineCaret, after: InlineCaret) => void;
};

function selectedText(root: HTMLElement) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0).cloneRange();
  const start = range.startContainer;
  const field = (start instanceof Element ? start : start.parentElement)
    ?.closest<HTMLElement>(".book-inline-text[contenteditable]");
  const block = field?.closest<HTMLElement>("[data-inline-block]");
  if (!field || !block || !root.contains(block) || !field.contains(range.endContainer) ||
      !field.isContentEditable || !range.toString().trim() ||
      field.closest("figcaption, .book-callout > strong")) return;

  const before = range.cloneRange();
  before.setStart(field, 0);
  const end = before.toString().length;
  const caret: InlineCaret = {
    index: Number(block.dataset.inlineBlock),
    field: Array.from(block.querySelectorAll(".book-inline-text")).indexOf(field),
    start: end - range.toString().length,
    end,
  };
  const text = field.textContent ?? "";
  const value = field.lastChild?.nodeValue === "\n" ? text.slice(0, -1) : text;
  // InlineEditor selects the placeholder element itself when inserting a box.
  // A deliberate drag or Shift+Arrow selects the text node inside it.
  if (value === calloutPlaceholder && field.closest(".book-callout") &&
      range.startContainer === field && range.endContainer === field) return;
  if (value.slice(caret.start, caret.end) !== range.toString()) return;
  return { field, range, caret, value, href: field.closest("a")?.getAttribute("href") };
}

type Pick = NonNullable<ReturnType<typeof selectedText>>;

export default function SelectionTools({ root, draft, format, onApply }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Pick>();
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const editor = root.current;
    if (!editor) return;
    let composing = false;
    const refresh = () => {
      if (composing || panel.current?.contains(document.activeElement)) return;
      setPick(selectedText(editor));
      setUrl(undefined);
      setError("");
    };
    function outside(event: Event) {
      if (!panel.current?.contains(event.target as Node)) setPick(undefined);
    }
    function begin() {
      composing = true;
      setPick(undefined);
    }
    function finish() {
      composing = false;
    }
    // selectionchange is queued. A fast Tab or click after extending the
    // selection must use the last highlighted character, too.
    function keyboardSelection(event: KeyboardEvent) {
      if (event.shiftKey && !event.isComposing && event.key !== "Escape") refresh();
    }
    refresh();
    document.addEventListener("selectionchange", refresh);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    editor.addEventListener("compositionstart", begin);
    editor.addEventListener("compositionend", finish);
    editor.addEventListener("pointerup", refresh);
    editor.addEventListener("keyup", keyboardSelection);
    return () => {
      document.removeEventListener("selectionchange", refresh);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      editor.removeEventListener("compositionstart", begin);
      editor.removeEventListener("compositionend", finish);
      editor.removeEventListener("pointerup", refresh);
      editor.removeEventListener("keyup", keyboardSelection);
    };
  }, [root, draft]);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!pick || !el) return;
    const view = window.visualViewport;
    const position = () => {
      const rect = pick.range.getBoundingClientRect();
      const left = (view?.offsetLeft ?? 0) + 8;
      const top = (view?.offsetTop ?? 0) + 8;
      const width = (view?.width ?? window.innerWidth) - 16;
      const height = (view?.height ?? window.innerHeight) - 16;
      el.style.maxWidth = width + "px";
      el.style.maxHeight = height + "px";
      const x = rect.left + (rect.width - el.offsetWidth) / 2;
      const above = rect.top - el.offsetHeight - 8;
      const y = above >= top ? above : rect.bottom + 8;
      el.style.left = Math.max(left, Math.min(left + width - el.offsetWidth, x)) + "px";
      el.style.top = Math.max(top, Math.min(top + height - el.offsetHeight, y)) + "px";
      if (url === undefined && (rect.bottom < top || rect.top > top + height)) setPick(undefined);
    };
    position();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    view?.addEventListener("scroll", position);
    view?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      view?.removeEventListener("scroll", position);
      view?.removeEventListener("resize", position);
    };
  }, [pick, url, error]);

  useEffect(() => {
    if (!pick) return;
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setPick(undefined);
        if (panel.current?.contains(document.activeElement)) {
          pick.field.focus({ preventScroll: true });
          window.getSelection()?.collapse(pick.range.endContainer, pick.range.endOffset);
        }
      } else if (event.key === "Tab" && !event.shiftKey && event.target === pick.field) {
        event.preventDefault();
        panel.current?.querySelector("button")?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [pick]);

  if (!pick) return null;
  const host = root.current?.closest(".book-app.book-editor") ?? document.body;
  const linked = pick.href != null;
  function apply(action: SelectionAction) {
    if (!pick || !root.current?.contains(pick.field)) return;
    try {
      const { next, after } = formatSelection(draft, format, pick.caret, action, pick.value);
      setPick(undefined);
      onApply(next, pick.caret, after);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "서식을 적용할 수 없습니다.");
    }
  }

  return createPortal(
    <div ref={panel} className="book-selection-tools" role="group" aria-label="선택한 글자 서식"
      onMouseDown={event => {
        if ((event.target as Element).closest("button")) event.preventDefault();
      }}>
      {url === undefined ? (
        <>
          <button type="button" aria-pressed={!!pick.field.closest("strong")}
            onClick={() => apply({ type: "strong" })}><b>굵게</b></button>
          <button type="button" aria-pressed={!!pick.field.closest("em")}
            onClick={() => apply({ type: "emphasis" })}><i>강조</i></button>
          <button type="button" onClick={() => { setError(""); setUrl(pick.href ?? ""); }}>
            {linked ? "링크 수정" : "링크 추가"}
          </button>
          {linked && <button type="button" onClick={() => apply({ type: "unlink" })}>링크 해제</button>}
        </>
      ) : (
        <form onSubmit={event => { event.preventDefault(); apply({ type: "link", url }); }}>
          <input autoFocus type="text" inputMode="url" autoComplete="off" spellCheck={false}
            aria-label="링크 주소" placeholder="https://" value={url}
            onChange={event => { setError(""); setUrl(event.target.value); }} />
          <button type="submit">적용</button>
          <button type="button" onClick={() => { setUrl(undefined); setError(""); }}>취소</button>
        </form>
      )}
      {error && <span role="alert">{error}</span>}
    </div>,
    host,
  );
}
