import type { PointerEvent as ReactPointerEvent } from "react";

// The insertion gap either precedes the hovered block or follows it. Removing
// the source shifts later gaps back one slot. Work in visible positions here,
// then map back to the source indices (which include hidden definitions).
export function dropPosition(from: number, gap: number) {
  return gap > from ? gap - 1 : gap;
}

export function startBlockDrag(
  event: ReactPointerEvent<HTMLButtonElement>,
  move: (to: number) => void,
) {
  if (!event.isPrimary || event.button !== 0 || event.pointerType !== "mouse") return;
  const grip = event.currentTarget;
  const source = grip.parentElement!;
  const root = source.parentElement!;
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(":scope > [data-inline-block]"));
  const from = blocks.indexOf(source);
  const bar = root.closest(".book-editor")?.querySelector(".book-editor-toolbar");
  const { pointerId, clientX, clientY } = event;
  let x = clientX, y = clientY, frame = 0;
  let target: HTMLElement | undefined;

  // Capture only the grip. No draggable text or native drops into an editing
  // host, and the live caret survives both a move and an Escape cancellation.
  event.preventDefault();
  grip.setPointerCapture(pointerId);

  function mark(next?: HTMLElement) {
    if (next === target) return;
    target?.removeAttribute("data-block-drop");
    target = next;
    target?.setAttribute("data-block-drop", Number(target.dataset.inlineBlock) <
      Number(source.dataset.inlineBlock) ? "before" : "after");
  }

  function position() {
    const rect = root.getBoundingClientRect();
    const top = bar?.getBoundingClientRect().bottom ?? 0;
    if (x < rect.left - 28 || x > rect.right + 12 || y < top || y > window.innerHeight) {
      mark();
      return;
    }
    let low = 0, high = blocks.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const box = blocks[mid].getBoundingClientRect();
      if (y < box.top + box.height / 2) high = mid;
      else low = mid + 1;
    }
    const to = dropPosition(from, low);
    mark(to === from ? undefined : blocks[to]);
    return y < top + 36 ? -10 : y > window.innerHeight - 36 ? 10 : 0;
  }

  function scroll() {
    const dy = position();
    if (!dy) return;
    const before = window.scrollY;
    window.scrollBy({ top: dy, behavior: "instant" });
    if (before !== window.scrollY) frame = requestAnimationFrame(scroll);
  }

  function drag(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    x = e.clientX;
    y = e.clientY;
    if (!source.hasAttribute("data-drag-source")) {
      if (Math.hypot(x - clientX, y - clientY) < 4) return;
      source.setAttribute("data-drag-source", "");
    }
    cancelAnimationFrame(frame);
    scroll();
  }

  function finish() {
    cancelAnimationFrame(frame);
    source.removeAttribute("data-drag-source");
    mark();
    grip.removeEventListener("pointermove", drag);
    grip.removeEventListener("pointerup", drop);
    grip.removeEventListener("lostpointercapture", finish);
    grip.removeEventListener("pointercancel", finish);
    window.removeEventListener("blur", finish);
    document.removeEventListener("keydown", key, true);
    if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
  }
  function drop(e: PointerEvent) {
    if (e.pointerId !== pointerId) return;
    const dragged = source.hasAttribute("data-drag-source");
    if (dragged) {
      x = e.clientX;
      y = e.clientY;
      position();
    }
    const destination = target;
    finish();
    if (destination) move(Number(destination.dataset.inlineBlock));
    else if (!dragged) grip.click();
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") e.preventDefault();
    finish();
  }
  grip.addEventListener("pointermove", drag);
  grip.addEventListener("pointerup", drop);
  grip.addEventListener("pointercancel", finish);
  grip.addEventListener("lostpointercapture", finish);
  window.addEventListener("blur", finish);
  document.addEventListener("keydown", key, true);
}
