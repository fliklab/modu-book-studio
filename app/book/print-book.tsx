"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Book } from "./content";
import { BookFace } from "./parts";
import type { Leaf } from "./structure";
import type { Settings } from "./typography";
import { printColumns, printLayout, type PagesPerSheet } from "./print-layout";
import "./print-book.css";

type PrintProps = {
  book: Book;
  settings: Settings;
  leaves: Leaf[];
  measured: boolean;
};

function PrintedPage({ book, leaf }: { book: Book; leaf: Leaf }) {
  const cover = leaf.kind === "frontCover" || leaf.kind === "backCover";
  return (
    <article className={cover ? "book-paper is-cover" : "book-paper"}>
      {leaf.kind === "body" ? (
        <div className="book-page-interior">
          <div className="book-running-head">
            <span>{book.title.replace(/\n/g, " ")}</span>
            <span>{book.author}</span>
          </div>
          <div className="book-page-clip" />
          <div className="book-page-footer">
            <span>{book.publisher}</span>
            <span>{String((leaf.bodyIndex ?? 0) + 1).padStart(2, "0")}</span>
          </div>
        </div>
      ) : (
        <BookFace book={book} kind={leaf.kind} />
      )}
    </article>
  );
}

function PrintOptions({
  app,
  book,
  settings,
  leaves,
  measured,
  onClose,
}: PrintProps & {
  app: HTMLElement;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const title = useId();
  const [count, setCount] = useState<PagesPerSheet>(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const { sheets, paper, widthMm, heightMm } = printLayout(
    leaves,
    settings.size,
    count,
  );

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const finish = () => modal.close();
    window.addEventListener("afterprint", finish);
    return () => window.removeEventListener("afterprint", finish);
  }, []);

  useEffect(() => {
    const root = output.current!;
    const source = app.querySelector<HTMLElement>(
      ".book-measure .book-columns",
    );
    let disposed = false;
    setReady(false);
    setError("");
    if (!measured) return;
    if (!source) {
      setError("본문을 찾지 못했습니다. 읽기 화면을 다시 열어 주세요.");
      return;
    }

    async function prepare(columns: HTMLElement) {
      await Promise.all(
        Array.from(columns.querySelectorAll("img"), (image) =>
          image.decode().catch(() => null),
        ),
      );
      await document.fonts.ready;
      if (disposed) return;

      const clips = Array.from(
        root.querySelectorAll<HTMLElement>(".book-page-clip"),
      );
      printColumns(columns, clips);
      const images = Array.from(root.querySelectorAll("img"));
      await Promise.all(
        images.map((image) => image.decode().catch(() => null)),
      );
      if (disposed) return;

      // Print media queries use sheet width in place of screen width.
      const coverTitle = root.querySelector<HTMLElement>(".book-cover-title");
      const coverArt = root.querySelector<HTMLElement>(".book-cover-art");
      if (coverTitle && coverArt) {
        coverTitle.style.zoom = "";
        coverTitle.style.marginTop = getComputedStyle(coverTitle).marginTop;
        const available = coverArt.offsetTop - coverTitle.offsetTop;
        if (available > 0 && coverTitle.offsetHeight > available)
          coverTitle.style.zoom = String(available / coverTitle.offsetHeight);
      }
      // The reader allows scrolling inside flaps and publication information.
      // Fit long text on its own face without adding unmeasured pages.
      for (const face of root.querySelectorAll<HTMLElement>(".book-matter")) {
        face.style.zoom = "";
        if (face.scrollHeight > face.clientHeight) {
          face.style.zoom = String(face.clientHeight / face.scrollHeight);
        }
      }
      if (images.some((img) => img.src && !img.naturalWidth))
        setError(
          "불러오지 못한 이미지가 있습니다. 이대로 인쇄하면 해당 이미지가 빠집니다.",
        );
      setReady(true);
    }
    prepare(source).catch(() => {
      if (!disposed)
        setError("책을 준비하지 못했습니다. 창을 닫고 다시 시도해 주세요.");
    });
    return () => {
      disposed = true;
    };
  }, [app, book, settings, leaves, measured, count]);

  return (
    <>
      <dialog
        ref={dialog}
        className="book-print-dialog"
        aria-labelledby={title}
        onClose={onClose}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2 id={title}>책 인쇄 · PDF 저장</h2>
        <p>
          {paper.name} · 표지 포함 전체 {leaves.length}쪽
        </p>
        <fieldset>
          <legend>종이 한 장에 인쇄할 쪽수</legend>
          {([1, 2] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="pages-per-sheet"
                checked={count === value}
                onChange={() => setCount(value)}
              />
              {value}쪽씩
            </label>
          ))}
        </fieldset>
        <div role="status">
          <strong>
            총 {sheets.length}장 · {widthMm} × {heightMm} mm
          </strong>
          {count === 2 && leaves.length % 2 === 1 && (
            <p>마지막 장은 왼쪽에만 인쇄합니다.</p>
          )}
          {error ? <p>{error}</p> : !ready && <p>책을 준비하고 있습니다.</p>}
        </div>
        <p>
          인쇄 창에서 한 면에 인쇄할 페이지 수는 1로 두고 배경 그래픽을 켜세요.
          파일로 보관하려면 ‘PDF로 저장’을 선택하세요.
        </p>
        <div className="book-print-actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            취소
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => window.print()}
          >
            인쇄 창 열기
          </button>
        </div>
      </dialog>
      <div className="book-print-output" ref={output} aria-hidden="true" inert>
        <style>{`@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }`}</style>
        {sheets.map((sheet, i) => (
          <div className="book-print-sheet" key={i}>
            {sheet.map((leaf, j) => (
              <PrintedPage key={j} book={book} leaf={leaf} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export default function PrintBook(props: PrintProps) {
  const [app, setApp] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        className="book-text-button book-print-trigger"
        aria-label="인쇄"
        disabled={!props.measured || !props.leaves.length}
        aria-haspopup="dialog"
        onClick={(event) =>
          setApp(event.currentTarget.closest<HTMLElement>(".book-app"))
        }
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6zM17 11h2" />
        </svg>
        <span>인쇄</span>
      </button>
      {app &&
        createPortal(
          <PrintOptions {...props} app={app} onClose={() => setApp(null)} />,
          app,
        )}
    </>
  );
}
