"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { safeUrl } from "./content";
import type { FigureData } from "./figure-source";
import { figureAccept, uploadFigure } from "./figure-upload";

type FigureDialogProps = {
  initial?: FigureData;
  file?: File;
  onConfirm: (data: FigureData) => void;
  onCancel: () => void;
};

export default function FigureDialog({ initial, file, onConfirm, onCancel }: FigureDialogProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [src, setSrc] = useState(() => safeUrl(initial?.src ?? "", true));
  const [alt, setAlt] = useState(initial?.alt ?? "");
  const [caption, setCaption] = useState(initial?.caption ?? "");
  const [width, setWidth] = useState(initial?.width ?? 100);
  const [busy, setBusy] = useState(!!file);
  const [dragging, setDragging] = useState(false);
  const [optimized, setOptimized] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    return () => node.close();
  }, []);

  const load = useCallback(async (image: File) => {
    const version = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await uploadFigure(image);
      if (version !== request.current) return;
      setSrc(result.src);
      setOptimized(result.optimized);
    } catch (reason) {
      if (version === request.current)
        setError(reason instanceof Error ? reason.message : "이미지를 불러올 수 없습니다.");
    } finally {
      if (version === request.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (file) void load(file);
    return () => { request.current++; };
  }, [file, load]);

  const host = typeof document !== "undefined" && document.querySelector(".book-app.book-editor");
  if (!host) return null;
  return createPortal(
    <dialog
      ref={dialog}
      className="book-figure-dialog"
      aria-labelledby={id}
      onCancel={event => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={event => event.stopPropagation()}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        const files = event.dataTransfer.files;
        if (files.length !== 1) setError("이미지를 한 장씩 놓아 주세요.");
        else void load(files[0]);
      }}
    >
      <form onSubmit={event => {
        event.preventDefault();
        if (!busy && src) onConfirm({ src, alt, caption, width });
      }}>
        <h2 id={id}>{initial ? "이미지 편집" : "이미지 추가"}</h2>
        <input
          hidden
          ref={picker}
          type="file"
          accept={figureAccept}
          aria-label="이미지 파일"
          onChange={event => {
            const image = event.target.files?.[0];
            if (image) void load(image);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          className="book-figure-upload"
          data-dragging={dragging}
          aria-label={src ? "이미지 교체" : "이미지 선택"}
          aria-describedby={id + "-help"}
          onClick={() => picker.current?.click()}
        >
          {src && (
            <img
              src={src}
              alt=""
              referrerPolicy="no-referrer"
              draggable={false}
              style={{ width: width + "%", height: `calc((100% - 40px) * ${width / 100})` }}
              onError={() => setError("미리보기를 불러올 수 없습니다. 이미지 파일을 확인해 주세요.")}
            />
          )}
          <span>{src ? "이미지 교체" : "이미지 선택 또는 여기에 놓기"}</span>
        </button>
        <p id={id + "-help"} role="status">
          {busy ? "이미지를 준비하고 있습니다." : optimized ? "저장 용량에 맞게 이미지를 줄였습니다."
            : "PNG, JPG, WebP, GIF · 최대 12MB"}
        </p>
        {error && <p role="alert">{error}</p>}
        <label className="book-figure-width">
          이미지 폭
          <input
            type="range"
            min="25"
            max="100"
            step="1"
            value={width}
            aria-label="이미지 폭"
            aria-valuetext={width + "%"}
            onChange={event => setWidth(event.target.valueAsNumber)}
          />
          <output>{width}%</output>
        </label>
        <label>
          캡션
          <input type="text" value={caption} placeholder="이미지 아래에 표시할 설명"
            onChange={event => setCaption(event.target.value)} />
        </label>
        <label>
          대체 텍스트
          <input type="text" value={alt} placeholder="화면 읽기 도구로 읽을 설명"
            onChange={event => setAlt(event.target.value)} />
        </label>
        <div className="book-figure-actions">
          <button type="button" onClick={onCancel}>취소</button>
          <button type="submit" className="book-apply-button" disabled={busy || !src}>
            {initial ? "변경하기" : "추가하기"}
          </button>
        </div>
      </form>
    </dialog>,
    host,
  );
}
