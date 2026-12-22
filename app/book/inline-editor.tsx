"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderBook, type TextEditor } from "./content";
import { InlineDraft, isPlainParagraph, type ParagraphAction } from "./inline-source";

function readText(element: HTMLElement) {
  // Browsers leave a filler <br> after deleting the last character.
  if (element.childNodes.length === 1 && element.firstChild?.nodeName === "BR") return "";
  const text = element.innerText.replace(/\r\n?/g, "\n");
  // Chromium adds a separate newline for the caret after a final soft break.
  return element.lastChild?.nodeValue === "\n" ? text.slice(0, -1) : text;
}

function splitAtCaret(element: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount ||
      !element.contains(selection.anchorNode)) return;
  const before = selection.getRangeAt(0).cloneRange();
  before.setStart(element, 0);
  const value = readText(element);
  // If a browser represents line breaks with elements, the DOM range can
  // count differently from innerText. Keep native Enter in that case.
  if (element.childElementCount && element.textContent !== value) return;
  const offset = before.toString().length;
  return { left: value.slice(0, offset), right: value.slice(offset) };
}

function ParagraphTools({ draft, selected, change, returnFocus }: {
  draft: InlineDraft;
  selected: number | null;
  change: (action: ParagraphAction) => void;
  returnFocus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tools = useRef<HTMLSpanElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const last = draft.blocks.findLastIndex(block => block.type !== "definition");
  const empty = last < 0;

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!tools.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function run(action: ParagraphAction) {
    if (open) {
      setOpen(false);
      more.current?.focus({ preventScroll: true });
    }
    change(action);
  }

  return (
    <span
      ref={tools}
      className="book-paragraph-tools"
      role="group"
      aria-label="단락 작업"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (open) {
          setOpen(false);
          more.current?.focus();
        } else {
          returnFocus();
        }
      }}
    >
      <button
        type="button"
        aria-label={empty ? "첫 단락 추가" : selected === null ? "맨 끝에 단락 추가" : "아래에 추가"}
        onClick={() => run({ type: "insert", index: (selected ?? last) + 1 })}
      >
        <span aria-hidden="true">＋</span>
        {empty ? "첫 단락 추가" : selected === null ? "끝에 추가" : "아래에 추가"}
      </button>
      {!empty && (
        <button
          ref={more}
          type="button"
          aria-label="단락 더보기"
          aria-keyshortcuts="Alt+F10"
          title="단락 더보기 (Alt+F10)"
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor">
            <circle cx="3" cy="9" r="1.5" />
            <circle cx="9" cy="9" r="1.5" />
            <circle cx="15" cy="9" r="1.5" />
          </svg>
        </button>
      )}
      {open && (
        <span className="book-paragraph-options">
          <button type="button" onClick={() => run({ type: "insert", index: 0 })}>맨 앞에 단락 추가</button>
          {selected !== null && (
            <button type="button" onClick={() => run({ type: "insert", index: last + 1 })}>맨 끝에 단락 추가</button>
          )}
          {selected !== null && draft.blocks[selected]?.type === "paragraph" && (
            <button type="button" className="book-paragraph-delete" onClick={() => run({ type: "delete", index: selected })}>
              단락 삭제
            </button>
          )}
        </span>
      )}
    </span>
  );
}

export default function InlineEditor({ source, format, onChange, toolbar, editing }: {
  editing: boolean;
  toolbar: HTMLSpanElement | null;
  source: string;
  format: string;
  onChange: (source: string) => void;
}) {
  const [draft, setDraft] = useState(() => new InlineDraft(source, format));
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const keyboardOrigin = useRef<HTMLElement | null>(null);
  const focusIndex = useRef<number | null>(null);
  const composing = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useLayoutEffect(() => {
    if (!editing) {
      setSelected(null);
      keyboardOrigin.current = null;
      composing.current = false;
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (selected === null) return;
    const block = container.current?.querySelector(`[data-inline-block="${selected}"]`);
    block?.setAttribute("data-inline-selected", "");
    return () => block?.removeAttribute("data-inline-selected");
  }, [draft, selected]);

  useLayoutEffect(() => {
    const index = focusIndex.current;
    if (index === null || !container.current) return;
    const blocks = Array.from(container.current.querySelectorAll<HTMLElement>("[data-inline-block]"));
    const block = blocks.find(item => Number(item.dataset.inlineBlock) >= index)
      ?? blocks.at(-1);
    const target = block?.querySelector<HTMLElement>(".book-inline-text") ?? block
      ?? toolbar?.querySelector("button");
    focusIndex.current = null;
    target?.focus({ preventScroll: true });
    if (target?.isContentEditable) window.getSelection()?.collapse(target, 0);
    target?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [draft, toolbar]);

  const change = useCallback((action: ParagraphAction) => {
    if (composing.current) return;
    if (action.type === "delete") {
      const paragraph = container.current?.querySelector(`[data-inline-block="${action.index}"] > p`);
      if (!paragraph) return;
      const value = paragraph.textContent?.trim().replace(/\s+/g, " ")
        || paragraph.querySelector("img")?.alt || (paragraph.querySelector("img") ? "이미지" : "빈 단락");
      const chars = Array.from(value);
      const preview = chars.slice(0, 46).join("") + (chars.length > 46 ? "…" : "");
      if (!window.confirm(`이 단락을 삭제할까요?\n\n“${preview}”\n\n단락 안의 서식과 이미지도 함께 삭제됩니다.`)) return;
    }
    let next: InlineDraft;
    try {
      next = draft.change(action);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "단락을 변경할 수 없습니다.");
      return;
    }
    focusIndex.current = action.type === "split" ? action.index + 1 : action.index;
    setSelected(null);
    setDraft(next);
    setRevision(value => value + 1);
    onChangeRef.current(next.source);
  }, [draft]);

  // Both modes keep the same keyed spans. Native edits stay in the DOM until
  // a structural change, including across mode switches and IME composition.
  const content = useMemo(() => {
    if (draft.error) return null;
    return draft.blocks.map((node, index) => {
      if (node.type === "definition") return null;
      const canSplit = isPlainParagraph(node);
      const editText: TextEditor = (value, position, attribute) => {
        if (position?.start.offset === undefined || position.end?.offset === undefined)
          return value;
        const text = value.replace(/\r\n?/g, "\n");
        if (!editing) {
          return <span key={position.start.offset} className="book-inline-text">{text}</span>;
        }
        const update = (element: HTMLElement) => {
          draft.update(position, value, readText(element), attribute);
          onChangeRef.current(draft.source);
        };
        return (
          <span
            key={position.start.offset}
            className="book-inline-text"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            role="textbox"
            aria-label={attribute === "caption" ? "이미지 캡션 편집" : attribute === "title" ? "박스 제목 편집" : value ? `본문 편집: ${value.slice(0, 40)}` : "새 단락 입력"}
            aria-multiline="true"
            tabIndex={0}
            spellCheck={false}
            onInput={event => update(event.currentTarget)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={event => {
              composing.current = false;
              update(event.currentTarget);
            }}
            onKeyDown={event => {
              if (!canSplit || event.key !== "Enter" || event.shiftKey || event.altKey ||
                  event.metaKey || event.ctrlKey || event.nativeEvent.isComposing ||
                  composing.current || event.keyCode === 229) return;
              const parts = splitAtCaret(event.currentTarget);
              if (!parts) return;
              event.preventDefault();
              change({ type: "split", index, ...parts });
            }}
          >{text}</span>
        );
      };
      return (
        <div
          key={index}
          data-inline-block={index}
          tabIndex={editing ? -1 : undefined}
          className={canSplit ? "book-plain-paragraph" : undefined}
          onFocus={editing ? () => setSelected(index) : undefined}
          onClick={editing ? event => {
            const target = event.target as Element;
            if (target.closest("a")) event.preventDefault();
            if (!target.closest("button")) setSelected(index);
          } : undefined}
        >
          {renderBook(node, `root-${index}`, "", editText)}
          {editing && (
            <button
              type="button"
              className="book-paragraph-plus"
              aria-label="아래에 단락 추가"
              onClick={() => change({ type: "insert", index: index + 1 })}
            >
              ＋
            </button>
          )}
        </div>
      );
    });
  }, [draft, change, editing]);

  return (
    <>
      {editing && toolbar && !draft.error && createPortal(
        <ParagraphTools
          draft={draft}
          selected={selected}
          change={change}
          returnFocus={() => keyboardOrigin.current?.focus()}
        />,
        toolbar,
      )}
      <div
        key={revision}
        ref={container}
        className="book-inline-editor"
        onFocus={editing ? event => { keyboardOrigin.current = event.target; } : undefined}
        onKeyDown={editing ? event => {
          if (event.altKey && event.key === "F10" && !composing.current &&
              !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            toolbar?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus({ preventScroll: true });
          }
        } : undefined}
      >
        {content}
      </div>
    </>
  );
}
