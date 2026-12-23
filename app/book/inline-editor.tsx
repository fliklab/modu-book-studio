"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { BlockControls } from "./block-controls";
import { startBlockDrag } from "./block-drag";
import BlockInsertMenu from "./block-insert-menu";
import { calloutPlaceholder, calloutTypes, type CalloutKind } from "./callouts";
import { renderBook, type AstNode, type TextEditor } from "./content";
import FigureDialog from "./figure-dialog";
import { figureData, type FigureData } from "./figure-source";
import { InlineHistory, type InlineCaret } from "./inline-history";
import { moveInlineCaret, revealInlineCaret } from "./inline-navigation";
import { InlineDraft, insertedBlockIndex, isCalloutBlock, isPlainParagraph, type ParagraphAction } from "./inline-source";
import SelectionTools from "./selection-tools";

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
  // count differently from innerText. Insert after the whole block instead.
  if (element.childElementCount && element.textContent !== value) return;
  const offset = before.toString().length;
  return { left: value.slice(0, offset), right: value.slice(offset) };
}

// Text, links and emphasis have separate editing hosts. A host edge is not
// a paragraph edge if another run, image, line break or code span follows it.
function atParagraphEdge(element: HTMLElement, forward: boolean) {
  const paragraph = element.closest("[data-inline-block] > p");
  if (!paragraph) return false;
  for (let run = element; run !== paragraph; run = run.parentElement!) {
    if (forward ? run.nextSibling : run.previousSibling) return false;
  }
  const parts = splitAtCaret(element);
  return !!parts && !(forward ? parts.right : parts.left);
}

type InsertionOrigin = {
  origin: HTMLElement;
  range?: Range;
  caret: InlineCaret | null;
};

type InsertMenu = InsertionOrigin & {
  anchor: DOMRect | HTMLButtonElement;
  action: Extract<ParagraphAction, { type: "insert" | "split" }>;
};

type FigureRequest = InsertionOrigin & {
  index: number;
  initial?: FigureData;
  file?: File;
  split?: { left: string; right: string };
};

function restoreOrigin({ origin, range }: InsertionOrigin) {
  if (!origin.isConnected) return;
  origin.focus({ preventScroll: true });
  if (range) {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

// Drop before or after a whole block. A gap belongs to the following block,
// including when the pointer is over a nested caption, list or table cell.
function imageDrop(event: DragEvent<HTMLDivElement>) {
  const root = event.currentTarget;
  const block = (event.target as Element).closest<HTMLElement>("[data-inline-block]") ??
    Array.from(root.querySelectorAll<HTMLElement>(":scope > [data-inline-block]"))
      .find(item => event.clientY < item.getBoundingClientRect().bottom) ??
    root.querySelector<HTMLElement>(":scope > [data-inline-block]:last-child");
  if (!block) return { target: root, side: "empty", index: 0 };
  const rect = block.getBoundingClientRect();
  const after = event.clientY >= rect.top + rect.height / 2;
  return { target: block, side: after ? "after" : "before", index: Number(block.dataset.inlineBlock) + Number(after) };
}

export type InsertionTarget = { insert: (kind: CalloutKind) => void };

function caretIn(element: HTMLElement): InlineCaret | null {
  const block = element.closest<HTMLElement>("[data-inline-block]");
  const selection = window.getSelection();
  if (!block || !selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!element.contains(range.commonAncestorContainer)) return null;
  const before = range.cloneRange();
  before.setStart(element, 0);
  const end = before.toString().length;
  return {
    index: Number(block.dataset.inlineBlock),
    field: Array.from(block.querySelectorAll(".book-inline-text")).indexOf(element),
    start: end - range.toString().length,
    end,
  };
}

// Only a simple, untitled or default-titled empty box is disposable.
// Extra paragraphs, inline formatting and images all require confirmation.
function emptyBlock(node: AstNode, element: HTMLElement) {
  const value = readText(element);
  if (isPlainParagraph(node)) return !value;
  if (!isCalloutBlock(node) || node.attributes?.some(attr =>
    attr.name !== "type" && attr.name !== "title")) return false;
  const box = element.closest<HTMLElement>(".book-callout");
  if (!box || box.querySelector(":scope > p > .book-inline-text") !== element) return false;
  const body = node.children?.slice(node.type === "markdownCallout" ? 1 : 0);
  if (body?.length !== 1 || !isPlainParagraph(body[0])) return false;
  const title = box.querySelector(":scope > strong")?.textContent;
  const label = calloutTypes.find(item => item.kind === box.dataset.kind)?.label;
  if (title && title !== label) return false;
  return !value || (value === calloutPlaceholder && window.getSelection()?.toString() === value);
}

function ParagraphTools({ draft, selected, change, showInsert, editFigure, returnFocus }: {
  draft: InlineDraft;
  selected: number | null;
  change: (action: ParagraphAction) => void;
  showInsert: (button: HTMLButtonElement, index: number) => void;
  editFigure: (button: HTMLButtonElement, index: number) => void;
  returnFocus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tools = useRef<HTMLSpanElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const last = draft.blocks.findLastIndex(block => block.type !== "definition");
  const empty = last < 0;
  const box = selected !== null && isCalloutBlock(draft.blocks[selected]);
  const image = open && selected !== null && !!figureData(draft.blocks[selected]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!tools.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function insertAt(index: number) {
    setOpen(false);
    // The option disappears when this disclosure closes. Anchor the second
    // menu to the persistent button so Escape can always return focus.
    if (more.current) showInsert(more.current, index);
  }

  function run(action: ParagraphAction) {
    setOpen(false);
    more.current?.focus({ preventScroll: true });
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
        if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(
            ".book-paragraph-options button:enabled",
          ));
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const direction = event.key === "ArrowUp" ? -1 : 1;
          const next = current === -1 ? (direction === 1 ? 0 : -1) : (current + direction) % buttons.length;
          buttons.at(next)?.focus();
          return;
        }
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
        aria-haspopup="menu"
        aria-expanded={false}
        onClick={event => showInsert(event.currentTarget, (selected ?? last) + 1)}
      >
        <span aria-hidden="true">＋</span>
        {empty ? "첫 블록 추가" : selected === null ? "끝에 추가" : "아래에 추가"}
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
          {selected !== null && (
            <BlockControls blocks={draft.blocks} index={selected} run={run} editFigure={() => {
              setOpen(false);
              if (more.current) editFigure(more.current, selected);
            }} />
          )}
          {selected !== null && (
            <button type="button" aria-haspopup="menu" onClick={() => insertAt(selected)}>위에 추가</button>
          )}
          <button type="button" aria-haspopup="menu" onClick={() => insertAt(0)}>맨 앞에 추가</button>
          {selected !== null && (
            <button type="button" aria-haspopup="menu" onClick={() => insertAt(last + 1)}>맨 끝에 추가</button>
          )}
          {selected !== null && (draft.blocks[selected]?.type === "paragraph" || box || image) && (
            <button type="button" className="book-paragraph-delete"
              onClick={() => run({ type: "delete", index: selected })}>
              {image ? "이미지 삭제" : box ? "박스 삭제" : "단락 삭제"}
            </button>
          )}
        </span>
      )}
    </span>
  );
}

export default function InlineEditor({ source, format, onChange, toolbar, editing, history: sharedHistory, onInsertionTarget }: {
  history?: InlineHistory;
  editing: boolean;
  toolbar: HTMLSpanElement | null;
  source: string;
  format: string;
  onChange: (source: string) => void;
  onInsertionTarget?: (target: InsertionTarget | null) => void;
}) {
  const [draft, setDraft] = useState(() => new InlineDraft(source, format));
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const keyboardOrigin = useRef<HTMLElement | null>(null);
  const [history] = useState(() => sharedHistory ?? new InlineHistory());
  const [menu, setMenu] = useState<InsertMenu | null>(null);
  const [figure, setFigure] = useState<FigureRequest | null>(null);
  const dropTarget = useRef<HTMLElement | null>(null);
  const focus = useRef<{ index: number; previous?: boolean; box?: boolean; oldFields?: number; caret?: InlineCaret | null } | null>(null);
  const beforeInput = useRef<InlineCaret | null>(null);
  const currentSource = useRef(source);
  const composing = useRef<{ source: string; caret: InlineCaret | null } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useLayoutEffect(() => {
    if (!editing) {
      setSelected(null);
      keyboardOrigin.current = null;
      composing.current = null;
      setMenu(null);
      setFigure(null);
      dropTarget.current?.removeAttribute("data-image-drop");
      dropTarget.current = null;
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (selected === null) return;
    const block = container.current?.querySelector(`[data-inline-block="${selected}"]`);
    block?.setAttribute("data-inline-selected", "");
    return () => block?.removeAttribute("data-inline-selected");
  }, [draft, selected]);

  useLayoutEffect(() => {
    const request = focus.current;
    if (!request || !container.current) return;
    focus.current = null;
    const { index, caret } = request;
    const blocks = Array.from(container.current.querySelectorAll<HTMLElement>("[data-inline-block]"));
    const previous = request.previous && blocks.findLast(item =>
      Number(item.dataset.inlineBlock) < index && item.querySelector(".book-inline-text"));
    const block = previous || blocks.find(item => Number(item.dataset.inlineBlock) >= index)
      || blocks.at(-1);
    const fields = Array.from(block?.querySelectorAll<HTMLElement>(".book-inline-text") ?? []);
    // Conversion adds or removes the default box title before the body.
    const shift = request.oldFields === undefined ? 0 : fields.length - request.oldFields;
    const target = fields.at(previous || request.box ? -1 : Math.max(0, (caret?.field ?? 0) + shift))
      ?? fields[0] ?? block ?? toolbar?.querySelector("button");
    target?.focus({ preventScroll: true });
    if (target?.isContentEditable) {
      const selection = window.getSelection();
      if (request.box) selection?.selectAllChildren(target);
      else {
        const text = target.firstChild instanceof Text ? target.firstChild : target;
        const max = text instanceof Text ? text.length : 0;
        const start = previous ? max : Math.min(caret?.start ?? 0, max);
        selection?.setBaseAndExtent(text, start, text, Math.min(caret?.end ?? start, max));
      }
      history.lastCaret = caretIn(target);
      if (selection?.isCollapsed && selection.rangeCount && target.textContent) {
        revealInlineCaret(target, selection);
        return;
      }
    } else if (block) {
      // Images without a caption have a focusable block but no editing host.
      history.lastCaret = { index: Number(block.dataset.inlineBlock), field: 0, start: 0, end: 0 };
    }
    target?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [draft, toolbar, history]);

  const replace = useCallback((next: InlineDraft) => {
    beforeInput.current = null;
    currentSource.current = next.source;
    setSelected(null);
    setDraft(next);
    setRevision(value => value + 1);
    onChangeRef.current(currentSource.current);
  }, []);

  const applyFormat = useCallback((next: InlineDraft, before: InlineCaret, after: InlineCaret) => {
    if (composing.current || next.source === currentSource.current) return;
    history.record(currentSource.current, before);
    focus.current = { index: after.index, caret: after };
    replace(next);
  }, [history, replace]);

  const change = useCallback((action: ParagraphAction, caret = history.lastCaret, immediate = false) => {
    if (composing.current) return;
    if (action.type === "delete" && !immediate) {
      const paragraph = container.current?.querySelector(`[data-inline-block="${action.index}"] > :is(p, .book-callout, figure)`);
      if (!paragraph) return;
      const image = !!figureData(draft.blocks[action.index]);
      const label = image ? "이미지" : paragraph.matches(".book-callout") ? "박스" : "단락";
      const value = paragraph.textContent?.trim().replace(/\s+/g, " ")
        || paragraph.querySelector("img")?.alt || (paragraph.querySelector("img") ? "이미지" : `빈 ${label}`);
      const chars = Array.from(value);
      const preview = chars.slice(0, 46).join("") + (chars.length > 46 ? "…" : "");
      const note = image ? "이미지와 캡션이 함께 삭제됩니다." : `${label} 안의 서식과 이미지도 함께 삭제됩니다.`;
      if (!window.confirm(`이 ${label}${label === "단락" ? "을" : "를"} 삭제할까요?\n\n“${preview}”\n\n${note}`)) return;
    }
    let next: InlineDraft;
    try {
      next = draft.change(action);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "단락을 변경할 수 없습니다.");
      return;
    }
    if (action.type === "figure" && next.source === currentSource.current) return true;
    const keepCaret = action.type === "move" || action.type === "convert" ||
      action.type === "duplicate" || (action.type === "figure" && action.replace);
    const origin = (keepCaret || action.type === "delete") && container.current?.querySelector<HTMLElement>(
      `[data-inline-block="${action.index}"]`,
    );
    if (origin) {
      const active = origin.querySelector<HTMLElement>(".book-inline-text:focus");
      if (active) caret = caretIn(active) ?? caret;
      if (caret?.index !== action.index) caret = { index: action.index, field: 0, start: 0, end: 0 };
    }
    history.record(currentSource.current, caret);
    focus.current = {
      index: insertedBlockIndex(action),
      previous: immediate,
      box: (action.type === "insert" || action.type === "split") && !!action.kind,
      oldFields: origin && action.type === "convert" ? origin.querySelectorAll(".book-inline-text").length : undefined,
      caret: keepCaret ? caret : null,
    };
    replace(next);
    return true;
  }, [draft, history, replace]);

  useLayoutEffect(() => {
    if (!editing || selected === null || !onInsertionTarget) return;
    onInsertionTarget({
      insert: kind => change({ type: "insert", index: selected + 1, kind }),
    });
    return () => onInsertionTarget(null);
  }, [editing, selected, change, onInsertionTarget]);

  const showInsert = useCallback((button: HTMLButtonElement, index: number) => {
    if (composing.current) return;
    setMenu(current => current?.origin === button ? null : {
      anchor: button,
      origin: button,
      action: { type: "insert", index },
      caret: history.lastCaret,
    });
  }, [history]);

  function clearDrop() {
    dropTarget.current?.removeAttribute("data-image-drop");
    dropTarget.current = null;
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (composing.current || draft.error) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    const { target, side } = imageDrop(event);
    if (dropTarget.current !== target) clearDrop();
    dropTarget.current = target;
    target.dataset.imageDrop = side;
  }

  function dropImage(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    clearDrop();
    if (composing.current || draft.error) return;
    const { files } = event.dataTransfer;
    if (files.length !== 1) {
      window.alert("이미지를 한 장씩 놓아 주세요.");
      return;
    }
    const { target, index } = imageDrop(event);
    const active = event.currentTarget.querySelector<HTMLElement>(".book-inline-text:focus");
    const selection = window.getSelection();
    const range = active && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
    setMenu(null);
    setFigure({ file: files[0], index, origin: active ?? target, range, caret: active ? caretIn(active) : history.lastCaret });
  }

  useLayoutEffect(() => {
    // Only the trigger changes. Keep the editable runs and live DOM intact.
    const button = menu?.anchor;
    if (!(button instanceof HTMLButtonElement)) return;
    button.setAttribute("aria-expanded", "true");
    return () => button.setAttribute("aria-expanded", "false");
  }, [menu]);

  const command = useCallback((element: HTMLElement, key: string) => {
    const index = Number(element.closest<HTMLElement>("[data-inline-block]")?.dataset.inlineBlock);
    const node = draft.blocks[index];
    if (!node) return false;
    if (key === "Backspace" && emptyBlock(node, element)) {
      change({ type: "delete", index }, caretIn(element), true);
      return true;
    }
    if (key === "Backspace" || key === "Delete") {
      const forward = key === "Delete";
      if (node.type !== "paragraph" || !atParagraphEdge(element, forward)) return false;
      const left = forward ? index : index - 1;
      const joined = draft.join(left);
      if (!joined) return false;
      const { field, offset } = joined;
      history.record(currentSource.current, caretIn(element));
      focus.current = {
        index: left,
        caret: { index: left, field, start: offset, end: offset },
      };
      replace(joined.draft);
      return true;
    }
    if (key !== "Enter") return false;
    const parts = isPlainParagraph(node) && splitAtCaret(element);
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
    const rect = range?.getBoundingClientRect();
    setMenu({
      anchor: rect?.height ? rect : element.getBoundingClientRect(),
      action: parts ? { type: "split", index, ...parts } : { type: "insert", index: index + 1 },
      origin: element,
      range,
      caret: caretIn(element),
    });
    return true;
  }, [change, draft, history, replace]);

  useLayoutEffect(() => {
    const root = container.current;
    if (!editing || !root) return;
    function restore(redo: boolean) {
      const active = document.activeElement;
      const caret = active instanceof HTMLElement && active.matches(".book-inline-text")
        ? caretIn(active) : history.lastCaret;
      const step = redo ? history.redo(currentSource.current, caret)
        : history.undo(currentSource.current, caret);
      if (!step) return;
      focus.current = { index: step.caret?.index ?? 0, caret: step.caret };
      replace(new InlineDraft(step.source, format));
    }
    let modified = false;
    function shortcut(event: KeyboardEvent) {
      modified = event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
      if (event.defaultPrevented || event.isComposing || composing.current || event.keyCode === 229 ||
          event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const z = event.key.toLowerCase() === "z" || event.code === "KeyZ";
      const y = event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key.toLowerCase() === "y" || event.code === "KeyY");
      if (!z && !y) return;
      event.preventDefault();
      restore(y || event.shiftKey);
    }
    function release() {
      modified = false;
    }
    // React's synthetic beforeinput omits inputType. Virtual keyboards can
    // dispatch these commands without a corresponding hardware keydown.
    function before(event: InputEvent) {
      const element = event.target;
      if (!(element instanceof HTMLElement) || !element.matches(".book-inline-text") ||
          event.isComposing || composing.current) return;
      if (event.cancelable && (event.inputType === "historyUndo" || event.inputType === "historyRedo")) {
        event.preventDefault();
        restore(event.inputType === "historyRedo");
        return;
      }
      const key = event.inputType === "insertParagraph" ? "Enter"
        : event.inputType === "deleteContentBackward" ? "Backspace"
        : event.inputType === "deleteContentForward" ? "Delete" : null;
      if (!modified && key && event.cancelable && command(element, key)) {
        event.preventDefault();
        return;
      }
      beforeInput.current = caretIn(element);
    }
    root.addEventListener("keydown", shortcut);
    root.addEventListener("keyup", release);
    toolbar?.addEventListener("keydown", shortcut);
    root.addEventListener("beforeinput", before);
    return () => {
      root.removeEventListener("keydown", shortcut);
      root.removeEventListener("keyup", release);
      toolbar?.removeEventListener("keydown", shortcut);
      root.removeEventListener("beforeinput", before);
    };
  }, [command, editing, format, history, replace, toolbar]);

  // Both modes keep the same keyed spans. Native edits stay in the DOM until
  // a structural change, including across mode switches and IME composition.
  const content = useMemo(() => {
    if (draft.error) return null;
    const movable = draft.blocks.filter(node => node.type !== "definition").length > 1;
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
        const update = (element: HTMLElement, inputType: string) => {
          const previous = currentSource.current;
          draft.update(position, value, readText(element), attribute);
          const next = draft.source;
          if (previous !== next) {
            currentSource.current = next;
            if (!composing.current) {
              history.record(previous, beforeInput.current ?? history.lastCaret, caretIn(element), inputType);
            }
            onChangeRef.current(next);
          }
          beforeInput.current = null;
        };
        return (
          <span
            key={position.start.offset}
            className="book-inline-text"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            role="textbox"
            aria-label={attribute === "caption" || attribute === "markdownCaption" ? "이미지 캡션 편집" : attribute === "title" ? "박스 제목 편집" : value ? `본문 편집: ${value.slice(0, 40)}` : "새 단락 입력"}
            aria-multiline="true"
            tabIndex={0}
            spellCheck={false}
            onBlur={event => {
              history.lastCaret = caretIn(event.currentTarget) ?? history.lastCaret;
            }}
            onInput={event => update(event.currentTarget, (event.nativeEvent as InputEvent).inputType)}
            onCompositionStart={event => {
              composing.current = { source: currentSource.current, caret: caretIn(event.currentTarget) };
            }}
            onCompositionEnd={event => {
              const start = composing.current;
              update(event.currentTarget, "insertCompositionText");
              composing.current = null;
              if (start && start.source !== currentSource.current) {
                history.record(start.source, start.caret, caretIn(event.currentTarget), "insertText");
              }
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
              moveInlineCaret(event);
              if (event.defaultPrevented || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
              if ((event.key === "Enter" || event.key === "Backspace" || event.key === "Delete") &&
                  command(event.currentTarget, event.key)) event.preventDefault();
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
          {editing && movable && (
            <button
              type="button"
              className="book-block-grip"
              tabIndex={-1}
              aria-label="블록 이동"
              title="드래그해서 이동하거나 클릭해 메뉴 열기"
              onPointerDown={event => {
                if (composing.current) return;
                startBlockDrag(event, to => change({ type: "move", index, to }));
              }}
              onClick={event => {
                // Pointer release activates only a stationary grip. Native
                // clicks after an aborted drag must not open the menu.
                if (event.detail !== 0 || composing.current) return;
                setSelected(index);
                const more = toolbar?.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="Alt+F10"]');
                more?.focus({ preventScroll: true });
                more?.click();
              }}
            />
          )}
          {editing && (
            <button
              type="button"
              className="book-paragraph-plus"
              aria-label="아래에 단락 추가 또는 박스, 이미지 추가"
              aria-haspopup="menu"
              aria-expanded={false}
              onClick={event => {
                setSelected(index);
                showInsert(event.currentTarget, index + 1);
              }}
            >
              ＋
            </button>
          )}
        </div>
      );
    });
  }, [draft, showInsert, editing, history, command, change, toolbar]);

  return (
    <>
      {editing && figure && (
        <FigureDialog
          initial={figure.initial}
          file={figure.file}
          onConfirm={data => {
            const saved = change({
              type: "figure", figure: data, index: figure.index,
              replace: !!figure.initial, split: figure.split,
            }, figure.caret);
            if (saved) setFigure(null);
          }}
          onCancel={() => {
            setFigure(null);
            // The modal must close before the original editing host can focus.
            requestAnimationFrame(() => restoreOrigin(figure));
          }}
        />
      )}
      {editing && menu && (
        <BlockInsertMenu
          anchor={menu.anchor}
          onPick={kind => {
            setMenu(null);
            if (kind === "figure") {
              const { action, origin, range, caret } = menu;
              setFigure({
                index: action.index, origin, range, caret,
                split: action.type === "split" ? { left: action.left, right: action.right } : undefined,
              });
              return;
            }
            change(kind === "paragraph" ? menu.action : { ...menu.action, kind }, menu.caret);
          }}
          onCancel={restore => {
            setMenu(null);
            if (restore) restoreOrigin(menu);
          }}
        />
      )}
      {editing && toolbar && !draft.error && createPortal(
        <ParagraphTools
          draft={draft}
          selected={selected}
          change={change}
          showInsert={showInsert}
          editFigure={(origin, index) => {
            const initial = draft.figureAt(index);
            if (initial && !composing.current) setFigure({ origin, index, initial, caret: history.lastCaret });
          }}
          returnFocus={() => keyboardOrigin.current?.focus()}
        />,
        toolbar,
      )}
      <div
        key={revision}
        ref={container}
        className="book-inline-editor"
        onDragOver={editing ? dragOver : undefined}
        onDragLeave={editing ? event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clearDrop();
        } : undefined}
        onDrop={editing ? dropImage : undefined}
        onFocus={editing ? event => { keyboardOrigin.current = event.target; } : undefined}
        onKeyDown={editing ? event => {
          if (event.altKey && event.key === "F10" && !composing.current &&
              !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            const more = toolbar?.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="Alt+F10"]');
            more?.focus({ preventScroll: true });
          }
        } : undefined}
      >
        {content}
      </div>
      {/* Bind selection listeners after the keyed editor root has mounted. */}
      {editing && !menu && !figure && (
        <SelectionTools root={container} draft={draft} format={format} onApply={applyFormat} />
      )}
    </>
  );
}
