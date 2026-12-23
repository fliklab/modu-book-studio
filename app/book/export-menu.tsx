"use client";

import { useEffect, useId, useRef, useState } from "react";

type ExportProps = {
  ready: boolean;
  exporting: boolean;
  printable: boolean;
  onOpen: () => void;
  onJson: () => void;
  onEpub: () => void;
  onPrint: (target: "pdf" | "print") => void;
  onCopy: () => void;
};

export default function ExportMenu({
  ready,
  exporting,
  printable,
  onOpen,
  onJson,
  onEpub,
  onPrint,
  onCopy,
}: ExportProps) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [openAt, setOpenAt] = useState<"first" | "last" | null>(null);

  function open(edge: "first" | "last") {
    onOpen();
    setOpenAt(edge);
  }

  function items() {
    return Array.from(
      menu.current!.querySelectorAll<HTMLButtonElement>("button:enabled"),
    );
  }

  useEffect(() => {
    if (!openAt) return;
    items()
      .at(openAt === "first" ? 0 : -1)
      ?.focus();
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpenAt(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [openAt]);

  function close() {
    setOpenAt(null);
    // Native dialogs return focus to the element active at showModal().
    trigger.current?.focus({ preventScroll: true });
  }

  const actions = [
    {
      label: "JSON 저장",
      run: onJson,
      disabled: !ready,
      path: "M9 3H7a2 2 0 0 0-2 2v5l-2 2 2 2v5a2 2 0 0 0 2 2h2M15 3h2a2 2 0 0 1 2 2v5l2 2-2 2v5a2 2 0 0 1-2 2h-2",
    },
    {
      label: "EPUB 저장",
      run: onEpub,
      disabled: !ready || exporting,
      path: "M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15",
    },
    {
      label: "PDF 저장",
      run: () => onPrint("pdf"),
      disabled: !printable,
      dialog: true,
      path: "M5 2h9l5 5v15H5zM14 2v6h5M9 13h6M9 17h4",
    },
    {
      label: "인쇄",
      run: () => onPrint("print"),
      disabled: !printable,
      dialog: true,
      path: "M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6zM17 11h2",
    },
    {
      label: "주소 복사",
      run: onCopy,
      path: "M10 14l4-4M9 8l3-3a5 5 0 0 1 7 7l-3 3M15 16l-3 3a5 5 0 0 1-7-7l3-3",
    },
  ];

  return (
    <div
      className="book-export"
      ref={container}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpenAt(null);
      }}
      onKeyDown={(event) => {
        const { key } = event;
        if (!openAt) {
          if (key === "ArrowDown" || key === "ArrowUp") {
            event.preventDefault();
            open(key === "ArrowDown" ? "first" : "last");
          }
          return;
        }
        event.stopPropagation();
        if (key === "Tab") {
          close();
        } else if (key === "Escape") {
          event.preventDefault();
          close();
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
          event.preventDefault();
          const buttons = items();
          const current = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            key === "Home"
              ? 0
              : key === "End"
                ? -1
                : (current + (key === "ArrowDown" ? 1 : -1)) % buttons.length;
          buttons.at(next)?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="book-text-button book-export-trigger"
        aria-label="내보내기"
        aria-haspopup="menu"
        aria-expanded={!!openAt}
        aria-controls={openAt ? id : undefined}
        onClick={() => (openAt ? close() : open("first"))}
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v13m-5-5 5 5 5-5M4 18v3h16v-3" />
        </svg>
        <span>내보내기</span>
      </button>
      {openAt && (
        <div
          id={id}
          ref={menu}
          role="menu"
          aria-label="내보내기"
          className="book-export-menu"
        >
          {actions.map(({ label, run, disabled, path, dialog }) => (
            <button
              type="button"
              key={label}
              role="menuitem"
              tabIndex={-1}
              disabled={disabled}
              aria-haspopup={dialog ? "dialog" : undefined}
              onClick={() => {
                close();
                run();
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={path} />
              </svg>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
