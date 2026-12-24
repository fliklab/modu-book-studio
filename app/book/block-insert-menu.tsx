"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { calloutTypes, type CalloutKind } from "./callouts";

type InsertKind = "paragraph" | CalloutKind | "figure";
type MenuProps = {
  anchor: DOMRect | HTMLButtonElement;
  onPick: (kind: InsertKind) => void;
  onCancel: (restoreFocus: boolean) => void;
};

const choices = [
  { kind: "paragraph", label: "단락" },
  ...calloutTypes,
  { kind: "figure", label: "이미지" },
] as const;
const icons: Record<InsertKind, string> = {
  paragraph: "M19 4H9a5 5 0 0 0 0 10h2M11 4v16M16 4v16",
  tip: "M9 16c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8H9Zm0 3h6m-5 3h4",
  warning: "M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z M12 9v5m0 3v.1",
  summary: "M4 5h16M4 10h16M4 15h16M4 20h9",
  figure: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 17l5-5 4 4 4-5 5 6M9 8.5a1 1 0 1 0-2 0 1 1 0 1 0 2 0",
};

export default function BlockInsertMenu({ anchor, onPick, onCancel }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    // Opening or hiding a software keyboard can move the visible viewport.
    const viewport = window.visualViewport;
    const scrollTop = window.scrollY;
    const place = () => {
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const width = (viewport?.width ?? window.innerWidth) - 16;
      const height = (viewport?.height ?? window.innerHeight) - 16;
      // A toolbar trigger can stick to the viewport while the manuscript scrolls.
      const button = anchor instanceof HTMLButtonElement;
      const rect = button ? anchor.getBoundingClientRect() : anchor;
      const caret = button ? rect.top : rect.top + scrollTop - window.scrollY;
      const below = caret + rect.height + 6;
      const above = caret - 6;
      el.style.maxWidth = `${width}px`;
      el.style.maxHeight = `${height}px`;
      const x = Math.min(rect.left, left + width - el.offsetWidth);
      const bottom = top + height - el.offsetHeight;
      const y = below <= bottom ? below : above - el.offsetHeight;
      el.style.left = `${Math.max(left, x)}px`;
      el.style.top = `${Math.max(top, Math.min(y, bottom))}px`;
    };
    place();
    el.querySelector("button")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [anchor]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      // Let the trigger's click close its own menu without reopening it.
      if (anchor instanceof HTMLButtonElement && anchor.hasAttribute("aria-haspopup") &&
          anchor.contains(event.target as Node)) return;
      if (!menu.current?.contains(event.target as Node)) onCancel(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [anchor, onCancel]);

  const host = typeof document !== "undefined" && document.querySelector(".book-app.book-editor");
  if (!host) return null;
  return createPortal(
    <div
      ref={menu}
      className="book-block-insert-menu"
      role="menu"
      aria-label="블록 삽입"
      onKeyDown={event => {
        event.stopPropagation();
        const { key } = event;
        if (key === "Escape" || key === "Tab") {
          if (key === "Escape") event.preventDefault();
          onCancel(key === "Escape");
          return;
        }
        if (key === "Enter" && event.repeat) event.preventDefault();
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
        event.preventDefault();
        const items = Array.from(event.currentTarget.querySelectorAll("button"));
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = key === "Home" ? 0 : key === "End" ? -1
          : (current + (key === "ArrowDown" ? 1 : -1)) % items.length;
        items.at(next)?.focus();
      }}
    >
      {choices.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          role="menuitem"
          tabIndex={-1}
          data-kind={kind}
          onClick={() => onPick(kind)}
        >
          <svg
            width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"
            fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round"
          >
            <path d={icons[kind]} />
          </svg>
          {label}
          <span aria-hidden="true">↵</span>
        </button>
      ))}
    </div>,
    host,
  );
}
