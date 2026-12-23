import type { KeyboardEvent } from "react";

const lastColumn = new WeakMap<HTMLElement, number>();

function lines(field: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(field);
  const rects = Array.from(range.getClientRects()).filter(r => r.height);
  // An empty paragraph has a placeholder but no text range.
  if (rects.length) return rects;
  const { x, y, height } = field.getBoundingClientRect();
  return [new DOMRect(x, y, 0, height)];
}

function caretRect(field: HTMLElement, range: Range, rects: DOMRect[]) {
  // A wrapped line has two possible caret positions at the same text offset.
  // Preserve the side approached by the previous vertical arrow.
  const points = Array.from(range.getClientRects());
  const x = lastColumn.get(field) ?? rects[0].left;
  if (points.length) return points.reduce((a, b) =>
    Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b);
  // Chromium has no collapsed range rect in the filler after Shift+Enter.
  return range.startContainer === field.lastChild && range.startContainer.nodeValue === "\n"
    ? rects[rects.length - 1] : rects[0];
}

function revealLine(field: HTMLElement, rect: DOMRect) {
  const bar = field.closest(".book-editor")?.querySelector(".book-editor-toolbar");
  const top = (bar?.getBoundingClientRect().bottom ?? 0) + 8;
  const bottom = window.innerHeight - 8;
  const delta = rect.top < top ? rect.top - top : Math.max(0, rect.bottom - bottom);
  const before = window.scrollY;
  if (delta) window.scrollBy({ top: delta, behavior: "instant" });
  return rect.y + rect.height / 2 - (window.scrollY - before);
}

// A joined paragraph may span both edges of the viewport. Scrolling the
// entire element into view then does nothing, even with its caret obscured.
export function revealInlineCaret(field: HTMLElement, selection: Selection) {
  const range = selection.getRangeAt(0);
  // At an exact wrap, keep both possible visual positions in view.
  const rects = Array.from(range.getClientRects()).filter(rect => rect.height);
  if (!rects.length) return revealLine(field, caretRect(field, range, lines(field)));
  const top = Math.min(...rects.map(rect => rect.top));
  const bottom = Math.max(...rects.map(rect => rect.bottom));
  revealLine(field, new DOMRect(0, top, 0, bottom - top));
}

// Each formatted run is its own editing host. Look past runs on this same
// line and find the closest editable position on the adjoining visual line.
function verticalTarget(next: () => HTMLElement | null, caret: DOMRect, forward: boolean) {
  let best: { field: HTMLElement; line: DOMRect; distance: number } | undefined;
  for (let field = next(); field; field = next()) {
    const rects = lines(field);
    for (const line of forward ? rects : rects.reverse()) {
      const y = line.y + line.height / 2;
      if (forward ? y <= caret.bottom : y >= caret.top) continue;
      if (best && (y < best.line.top || y > best.line.bottom)) return best;
      const distance = Math.max(0, line.left - caret.x, caret.x - line.right);
      if (!best || distance < best.distance) best = { field, line, distance };
      if (!distance) return best;
    }
  }
  return best;
}

function placeAtEdge(selection: Selection, field: HTMLElement, start: boolean) {
  const child = start ? field.firstChild : field.lastChild;
  const node = child instanceof Text ? child : field;
  const end = node instanceof Text ? node.length : node.childNodes.length;
  selection.collapse(node, start || node.nodeValue === "\n" ? 0 : end);
}

function placeOnLine(selection: Selection, field: HTMLElement, line: DOMRect, x: number) {
  const y = revealLine(field, line);
  const left = Math.max(line.left + 0.5, Math.min(x, line.right - 0.5));
  const point = document.caretPositionFromPoint?.(left, y);
  const range = point ? null : document.caretRangeFromPoint?.(left, y);
  const node = point?.offsetNode ?? range?.startContainer;
  if (node && field.contains(node)) {
    selection.collapse(node, point?.offset ?? range?.startOffset);
  } else {
    placeAtEdge(selection, field, x < line.x + line.width / 2);
  }
}

export function moveInlineCaret(event: KeyboardEvent<HTMLElement>) {
  const { key, currentTarget: field } = event;
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  if (!vertical) lastColumn.delete(field);
  if ((!vertical && key !== "ArrowLeft" && key !== "ArrowRight") ||
      event.defaultPrevented || event.shiftKey || event.metaKey || event.ctrlKey ||
      event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return;

  const selection = window.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount || !field.contains(selection.anchorNode)) return;
  const range = selection.getRangeAt(0).cloneRange();
  const forward = key === "ArrowRight" || key === "ArrowDown";
  if (!vertical) {
    if (forward) range.setEnd(field, field.childNodes.length);
    else range.setStart(field, 0);
    if (range.toString() && !(forward && field.lastChild?.nodeValue === "\n" &&
        range.startContainer === field.lastChild)) return;
  }

  const root = field.closest(".book-inline-editor");
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: node => (node as Element).matches(".book-inline-text[contenteditable]")
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  });
  walker.currentNode = field;
  const next = () => (forward ? walker.nextNode() : walker.previousNode()) as HTMLElement | null;

  if (vertical) {
    const rects = lines(field);
    const caret = caretRect(field, range, rects);
    lastColumn.set(field, caret.x);
    const edge = forward ? rects[rects.length - 1] : rects[0];
    if (forward ? edge.top >= caret.bottom : edge.bottom <= caret.top) return;
    const target = verticalTarget(next, caret, forward);
    if (!target) return;
    event.preventDefault();
    lastColumn.set(target.field, caret.x);
    target.field.focus({ preventScroll: true });
    placeOnLine(selection, target.field, target.line, caret.x);
  } else {
    const target = next();
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    placeAtEdge(selection, target, forward);
    revealInlineCaret(target, selection);
  }
}
