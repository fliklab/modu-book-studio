"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderBook, type TextEditor } from "./content";
import { InlineDraft, isPlainParagraph, type ParagraphAction } from "./inline-source";
import "./inline-editor.css";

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

export default function InlineEditor({ source, format, onChange }: {
  source: string;
  format: string;
  onChange: (source: string) => void;
}) {
  const [draft, setDraft] = useState(() => new InlineDraft(source, format));
  const [revision, setRevision] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const focusIndex = useRef<number | null>(null);
  const composing = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useLayoutEffect(() => {
    if (focusIndex.current === null || !container.current) return;
    const root = container.current;
    const block = root.querySelector(`[data-inline-block="${focusIndex.current}"]`);
    const target = block?.querySelector<HTMLElement>(".book-inline-text, button")
      ?? root.querySelector<HTMLElement>("button");
    focusIndex.current = null;
    target?.focus();
    if (target?.isContentEditable) window.getSelection()?.collapse(target, 0);
  }, [draft]);

  // Keep exactly the same DOM while typing, including during IME composition.
  const content = useMemo(() => {
    function change(action: ParagraphAction) {
      if (composing.current) return;
      if (action.type === "delete" && !window.confirm("이 단락을 삭제할까요? 단락 안의 서식과 이미지도 함께 삭제됩니다.")) return;
      let next: InlineDraft;
      try {
        next = draft.change(action);
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "단락을 변경할 수 없습니다.");
        return;
      }
      focusIndex.current = action.type === "split" ? action.index + 1
        : action.type === "delete" ? Math.min(action.index, next.blocks.length - 1)
        : action.index;
      setDraft(next);
      setRevision(value => value + 1);
      onChangeRef.current(next.source);
    }

    function addButton(index: number, label: string) {
      return (
        <button type="button" onClick={() => change({ type: "insert", index })}>
          <span aria-hidden="true">＋</span>{label}
        </button>
      );
    }

    if (draft.error) return null;
    const last = draft.blocks.findLastIndex(node => node.type !== "definition");
    return (
      <>
        <div className="book-paragraph-actions">
          {addButton(0, last < 0 ? "첫 단락 추가" : "맨 앞에 단락 추가")}
          <span>일반 단락에서 Enter로 단락 나누기 · Shift+Enter로 줄바꿈</span>
        </div>
        {draft.blocks.map((node, index) => {
          if (node.type === "definition") return null;
          const canSplit = isPlainParagraph(node);
          const editText: TextEditor = (value, position, attribute) => {
            if (position?.start.offset === undefined || position.end?.offset === undefined)
              return value;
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
              >{value.replace(/\r\n?/g, "\n")}</span>
            );
          };
          return (
            <div key={index} data-inline-block={index} className={canSplit ? "book-plain-paragraph" : undefined}>
              {renderBook(node, `root-${index}`, "", editText)}
              <div className="book-paragraph-actions">
                {addButton(index + 1, index === last ? "맨 끝에 단락 추가" : "단락 추가")}
                {node.type === "paragraph" && (
                  <button type="button" onClick={() => change({ type: "delete", index })}>단락 삭제</button>
                )}
              </div>
            </div>
          );
        })}
      </>
    );
  }, [draft]);

  return <div key={revision} ref={container} className="book-inline-editor">{content}</div>;
}
