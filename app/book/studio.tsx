"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  readSources,
  sourceStorageKey,
  validateSources,
} from "../sources/model";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { DocsBody, DocsPage } from "fumadocs-ui/layouts/docs/page";
import { initialBook, parseBook, renderBook, type Book } from "./content";
import {
  bookLeaves,
  normalizeBook,
  spreadPages,
  type ImageField,
} from "./structure";
import { BookFace, BookPartsEditor, JacketPreview } from "./parts";
import template from "../../content/book.json";
import { createBookPatch, createManuscriptDiff, type BookSnapshot } from "./patch";
import DiffPanel from "./diff-panel";
import { downloadDraft, useDraftRecovery } from "./draft-recovery";
import { bookStorageKey, compatibleSnapshot } from "./draft-storage";
import InlineEditor, { type InsertionTarget } from "./inline-editor";
import { InlineHistory } from "./inline-history";
import "./inline-editor.css";
import "./diff-panel.css";
import "./block-insert-menu.css";
import "./draft-recovery.css";
import "./figure-dialog.css";
import "./selection-tools.css";
import { fitIndex, fitScale, previewSize, zoomSteps } from "./preview";
import {
  editorBlock, measureBlocks, readerBlock, revealEditorBlock, visibleBlocks,
  type BlockPages,
} from "./reading-position";
import PrintBook from "./print-book";
import ExportMenu from "./export-menu";
import { createEpub, EpubError, epubFilename, epubType } from "./epub";
import { appendCallout, type CalloutKind } from "./callouts";
import { BookHeading, FontPicker, ManuscriptTools } from "./editor-tools";

import { sizes, fonts, defaults, validSettings, printPresets, matchingPreset,
  ptToPx, pxToPt, mmToPx, pxToMm, displayNumber, type Settings } from "./typography";
function Icon({
  name,
  size = 19,
}: {
  name:
    | "single"
    | "spread"
    | "jacket"
    | "sources"
    | "collapse"
    | "expand"
    | "minus"
    | "plus"
    | "book"
    | "edit"
    | "arrowLeft"
    | "arrowRight"
    | "settings"
    | "close"
    | "copy"
    | "upload"
    | "download"
    | "check"
    | "list";
  size?: number;
}) {
  const paths: Record<string, ReactNode> = {
    single: <rect x="5" y="3" width="14" height="18" rx="1.5" />,
    spread: <path d="M2 4h20v16H2zM12 4v16" />,
    jacket: <path d="M1 5h22v14H1zM5 5v14M11 5v14M13 5v14M19 5v14" />,
    sources: <path d="M3 20V5h4v15zm7-16v16h4V4zm6 3 4-1 3 13-4 1z" />,
    collapse: <path d="m6 15 6-6 6 6" />,
    expand: <path d="m6 9 6 6 6-6" />,
    minus: <path d="M5 12h14" />,
    plus: <path d="M5 12h14M12 5v14" />,
    book: (
      <>
        <path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z" />
        <path d="M12 5v15" />
      </>
    ),
    edit: (
      <>
        <path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15v5Z" />
      </>
    ),
    arrowLeft: <path d="m14 6-6 6 6 6" />,
    arrowRight: <path d="m10 6 6 6-6 6" />,
    settings: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
        <path d="M8 3v6M16 9v6M10 15v6" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    copy: (
      <>
        <rect x="8" y="8" width="12" height="13" rx="2" />
        <path d="M15 8V3H3v13h5" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v13m-5-5 5 5 5-5M4 18v3h16v-3" />
      </>
    ),
    check: <path d="m4 12 5 5L20 6" />,
    list: (
      <>
        <path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="book-field">
      <span>
        {label}
        <output>
          {value}
          {suffix}
        </output>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
export default function BookStudio() {
  const [book, setBook] = useState<Book>(initialBook);
  const [settings, setSettings] = useState<Settings>(defaults);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState<{ label: string; excerpt: string }[]>([]);
  const [headingPages, setHeadingPages] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [panel, setPanel] = useState(false);
  const [tab, setTab] = useState<"style" | "pages">("style");
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState("이 브라우저에 자동 저장");
  const [exporting, setExporting] = useState(false);
  const [printTarget, setPrintTarget] = useState<"pdf" | "print" | null>(null);
  const addressDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState(initialBook.source);
  const [inlineHistory] = useState(() => new InlineHistory());
  const [editorRevision, setEditorRevision] = useState(0);
  const documentRef = useRef<HTMLDivElement>(null);
  const position = useRef<number | null>(null);
  const blockPages = useRef<BlockPages>(new Map());
  const focusBox = useRef(false);
  const [showSource, setShowSource] = useState(false);
  const [insertionTarget, setInsertionTarget] = useState<InsertionTarget | null>(null);
  const [paragraphTools, setParagraphTools] = useState<HTMLSpanElement | null>(null);
  const [jump, setJump] = useState("");
  const [compact, setCompact] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [narrow, setNarrow] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const showOutline = narrow ? drawerOpen : outlineOpen;
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(fitIndex);
  const [turning, setTurning] = useState(false);
  const [jacket, setJacket] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [patch, setPatch] = useState("");
  const [manuscriptDiff, setManuscriptDiff] = useState("");
  const [measured, setMeasured] = useState(false);
  const imageTarget = useRef<ImageField>("cover");
  const columnsRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef<{ book: Book; settings: Settings; page: number } | null>(null);
  const baseline = useRef<string | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const appliedParsed = useMemo(
    () => parseBook(book.source, book.format),
    [book.source, book.format],
  );
  const deferredDraft = useDeferredValue(draft);
  const previewSource = mode === "read" ? draft : deferredDraft;
  const draftParsed = useMemo(
    () => previewSource === book.source ? appliedParsed : parseBook(previewSource, book.format),
    [previewSource, appliedParsed, book.source, book.format],
  );
  // Drafts participate in pagination and exports only. The browser's saved
  // manuscript remains the applied book until the user chooses Apply.
  const previewing = mode === "read" && draft !== book.source && !draftParsed.error;
  const readingBook = previewing ? { ...book, source: draft } : book;
  const parsed = previewing ? draftParsed : appliedParsed;
  const blockIndices = useMemo(() => visibleBlocks(parsed.tree), [parsed]);
  const content = useMemo(() => renderBook(parsed.tree), [parsed]);
  const title = book.title.replace(/\n/g, " ");
  const paper = sizes[settings.size as keyof typeof sizes];
  const width = paper.width - 2 * settings.margin;
  const height = paper.height - 2 * settings.margin - 40;
  const leaves = useMemo(() => bookLeaves(book, pages), [book, pages]);
  const total = leaves.length;
  const bodyStart = bookLeaves(book, [{ label: "", excerpt: "" }]).findIndex(
    (p) => p.kind === "body",
  );
  const visible = spreadPages(page, leaves, settings.layout === "spread");
  const firstVisible = visible[0] ?? 0;
  const lastVisible = visible.at(-1) ?? 0;
  const pageDisplay =
    visible.length > 1
      ? `${firstVisible + 1}–${lastVisible + 1}`
      : String(firstVisible + 1);
  const active = jacket ? "겉장 펼침" : leaves[firstVisible]?.label || "앞표지";
  const spreadWidth =
    settings.layout === "spread" &&
    leaves[firstVisible]?.kind !== "frontCover" &&
    leaves[firstVisible]?.kind !== "backCover"
      ? 2
      : 1;
  const preview = previewSize(
    paper,
    spreadWidth,
    jacket ? settings.spineWidth : undefined,
  );
  const scale = fitScale(viewport, preview) * zoomSteps[zoom];
  const enlarged = zoom > fitIndex;
  const modeLabel = mode === "read" ? "Edit" : "책으로 읽기";
  const uploadImage = (field: ImageField) => {
    imageTarget.current = field;
    coverRef.current?.click();
  };
  useEffect(() => {
    if (measured) setPage((p) => Math.max(0, Math.min(p, total - 1)));
  }, [total, measured]);
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((s) => ({ ...s, [key]: value }));
  const updateBook = (key: keyof Book, value: string) =>
    setBook((b) => ({ ...b, [key]: value }));
  const toast = useCallback((message: string) => setNotice(message), []);
  const closePanel = useCallback(() => {
    setPanel(false);
    triggerRef.current?.focus();
  }, []);

  const recovery = useDraftRecovery(ready, book, draft, source => {
    const { error } = parseBook(source, book.format);
    if (error) {
      window.alert(`${error}\n임시저장본을 파일로 저장해 주세요.`);
      return false;
    }
    inlineHistory.clear();
    position.current = null;
    setDraft(source);
    setEditorRevision(value => value + 1);
    setShowSource(true);
    setMode("edit");
    setPanel(false);
    setDrawerOpen(false);
    return true;
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(bookStorageKey);
      if (raw) {
        const saved = JSON.parse(raw);
        const restored = normalizeBook(saved.book);
        if (parseBook(restored.source, restored.format).error) throw new Error();
        setBook(restored);
        setDraft(restored.source);
        setSettings(validSettings(saved.settings));
        if (Number.isInteger(saved.page) && saved.page >= 0)
          setPage(saved.page);
      }
      baseline.current = raw;
    } catch {
      setSaveState("저장한 내용을 불러오지 못했습니다");
    }
    setReady(true);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const saveBook = useCallback((target: Book, style = settings, at = page) => {
    const snapshot = { book: target, settings: style, page: at };
    try {
      if (!compatibleSnapshot(baseline.current, localStorage.getItem(bookStorageKey), snapshot)) {
        setSaveState("다른 탭에서 변경됨 · 저장 중단");
        return "conflict";
      }
      const raw = JSON.stringify(snapshot);
      localStorage.setItem(bookStorageKey, raw);
      baseline.current = raw;
      lastSaved.current = snapshot;
      setSaveState("이 브라우저에 저장됨");
      return true;
    } catch {
      setSaveState("브라우저 저장 실패 · 책 파일을 내보내 주세요");
      return false;
    }
  }, [settings, page]);
  useEffect(() => {
    if (!ready) return;
    const saved = lastSaved.current;
    if (saved?.book === book && saved.settings === settings && saved.page === page) return;
    const id = setTimeout(() => {
      pendingSave.current = null;
      saveBook(book);
    }, 500);
    pendingSave.current = id;
    return () => clearTimeout(id);
  }, [book, settings, page, ready, saveBook]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    if (panel) closeRef.current?.focus();
  }, [panel]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 800px)");
    const resize = () => {
      setNarrow(query.matches);
      setDrawerOpen(false);
    };
    resize();
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setViewport({ width, height });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [mode]);

  // Page turns start at the leading edge. Zoom around the area being read.
  const focusPoint = useRef<{ x: number; y: number } | null>(null);
  function changeZoom(next: number) {
    const stage = stageRef.current;
    if (!stage || next === zoom) return;
    focusPoint.current = {
      x: (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth,
      y: (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight,
    };
    setZoom(next);
  }
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const point = focusPoint.current;
    stage.scrollLeft = point
      ? point.x * stage.scrollWidth - stage.clientWidth / 2
      : 0;
    stage.scrollTop = point
      ? point.y * stage.scrollHeight - stage.clientHeight / 2
      : 0;
    focusPoint.current = null;
  }, [zoom, page, jacket, settings.layout, mode]);

  useLayoutEffect(() => {
    // Wait for the sticky toolbar's portal to establish its final height.
    if (mode === "edit" && paragraphTools && documentRef.current)
      revealEditorBlock(documentRef.current, position.current);
  }, [mode, paragraphTools]);

  function rememberBlock(event: { target: EventTarget }) {
    const block = (event.target as Element).closest<HTMLElement>("[data-inline-block]");
    if (block) position.current = Number(block.dataset.inlineBlock);
  }

  function toggleMode() {
    if (timer.current) clearTimeout(timer.current);
    setTurning(false);
    setDrawerOpen(false);
    setPanel(false);
    if (mode === "read") {
      position.current = jacket ? null :
        readerBlock(blockPages.current, position.current, page, visible);
      setMode("edit");
    } else {
      const root = documentRef.current;
      position.current = root ? editorBlock(root, position.current) : null;
      if (position.current !== null) setJacket(false);
      setMeasured(false);
      setMode("read");
    }
  }

  useEffect(() => {
    if (mode !== "read") return;
    const el = columnsRef.current;
    if (!el) return;
    let disposed = false;
    const measure = () => {
      if (disposed) return;
      const count = Math.max(
        1,
        Math.round((el.scrollWidth + 48) / (width + 48)),
      );
      const origin = el.getBoundingClientRect().left;
      const headings: Record<string, number> = {};
      const headingList = Array.from(
        el.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"),
      );
      headingList.forEach((h) => {
        const rect = h.getClientRects()[0];
        if (rect)
          headings[h.id] =
            Math.round((rect.left - origin) / (width + 48)) + bodyStart;
      });
      const texts: string[] = Array.from({ length: count }, () => "");
      // Ranges account for paragraphs that flow across multiple columns.
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const text = node.textContent || "";
        if (!text.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        Array.from(range.getClientRects()).forEach((rect) => {
          const i = Math.floor((rect.left - origin + 1) / (width + 48));
          if (i >= 0 && i < count && texts[i].length < 100)
            texts[i] += ` ${text.trim()}`;
        });
      }
      const nextPages = Array.from({ length: count }, (_, i) => {
        const previous = headingList
          .filter((h) => (headings[h.id] ?? bodyStart) <= i + bodyStart)
          .at(-1);
        return {
          label: previous?.textContent || "본문",
          excerpt: texts[i].trim().slice(0, 86),
        };
      });
      const blocks = measureBlocks(el, blockIndices, width + 48, bodyStart);
      blockPages.current = blocks;
      const span = position.current === null ? undefined : blocks.get(position.current);
      if (span) {
        // A paragraph can span columns. Keep its current page when possible.
        setPage(current => current >= span.first && current <= span.last ? current : span.first);
      }
      setPages(nextPages);
      setHeadingPages(headings);
      setMeasured(true);
    };
    const id = requestAnimationFrame(measure);
    document.fonts.ready.then(measure);
    document.fonts.addEventListener("loadingdone", measure);
    const images = Array.from(el.querySelectorAll("img"));
    images.forEach((img) => {
      img.addEventListener("load", measure);
      img.addEventListener("error", measure);
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(id);
      document.fonts.removeEventListener("loadingdone", measure);
      images.forEach((img) => {
        img.removeEventListener("load", measure);
        img.removeEventListener("error", measure);
      });
    };
  }, [content, settings, width, height, mode, bodyStart, blockIndices]);

  const go = useCallback(
    (next: number, block: number | null = null) => {
      setDrawerOpen(false);
      setJacket(false);
      const target = Math.max(0, Math.min(total - 1, next));
      position.current = block ?? readerBlock(blockPages.current, null, target, [target]);
      if (target === page) return;
      if (timer.current) clearTimeout(timer.current);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setPage(target);
        return;
      }
      setTurning(true);
      timer.current = setTimeout(() => {
        setPage(target);
        setTurning(false);
      }, 130);
    },
    [page, total],
  );
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (e.key === "Escape" && panel) {
        e.preventDefault();
        closePanel();
        return;
      }
      if (drawerOpen) {
        if (e.key === "Escape") setDrawerOpen(false);
        return;
      }
      if (
        (enlarged && e.target === stageRef.current) ||
        mode !== "read" ||
        jacket ||
        panel ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable],dialog"))
      )
        return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        go(lastVisible + 1);
      }
      if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(firstVisible - 1);
      }
      if (e.key === "Home") {
        e.preventDefault();
        go(0);
      }
      if (e.key === "End") {
        e.preventDefault();
        go(total - 1);
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [
    go,
    drawerOpen,
    enlarged,
    page,
    mode,
    panel,
    total,
    closePanel,
    firstVisible,
    lastVisible,
    jacket,
  ]);

  // InlineEditor owns its baseline and caret until an external replacement.
  // Applying the draft, changing fonts and typing must not reset that session.
  useEffect(() => {
    if (!focusBox.current) return;
    focusBox.current = false;
    const boxes = documentRef.current?.querySelectorAll<HTMLElement>(".book-callout");
    const box = boxes?.[boxes.length - 1];
    const body = box?.querySelector<HTMLElement>(":scope > p [contenteditable]");
    box?.scrollIntoView({ block: "center", behavior: "instant" });
    body?.focus({ preventScroll: true });
    if (body) window.getSelection()?.selectAllChildren(body);
  }, [editorRevision]);

  function insertCallout(kind: CalloutKind) {
    if (showSource && insertionTarget) {
      insertionTarget.insert(kind);
      return;
    }
    const next = appendCallout(draft, book.format, kind);
    const { tree, error } = parseBook(next, book.format);
    const last = tree.children?.at(-1);
    if (error || !(last?.name === "Callout" || last?.type === "markdownCallout")) {
      toast(error || "원고 끝의 코드 블록이나 인용문 형식을 확인해 주세요.");
      return;
    }
    inlineHistory.record(draft);
    focusBox.current = true;
    setDraft((current) => current === draft ? next : appendCallout(current, book.format, kind));
    setShowSource(true);
    setEditorRevision((value) => value + 1);
  }

  async function importFile(file?: File) {
    if (!file) return;
    if (file.size > (/\.json$/i.test(file.name) ? 32 : 4) * 1024 * 1024) {
      toast("원고는 4MB, 책 JSON은 32MB 이하의 파일을 선택해 주세요.");
      return;
    }
    try {
      const text = await file.text();
      let next: Book;
      let style = settings;
      let materials: ReturnType<typeof validateSources> | undefined;
      if (/\.json$/i.test(file.name)) {
        const data = JSON.parse(text);
        if (data.version !== 1)
          throw new Error("모두의 책공방에서 내보낸 책 JSON 파일을 선택해 주세요.");
        next = normalizeBook(data.book);
        materials = validateSources(data.sources ?? []);
        style = validSettings(data.settings);
      } else {
        if (!/\.mdx?$/i.test(file.name))
          throw new Error(".md, .mdx 또는 책 .json 파일을 선택해 주세요.");
        const format = /\.md$/i.test(file.name) ? "md" : "mdx";
        next = { ...book, source: text, format };
      }
      const { error } = parseBook(next.source, next.format);
      if (error) throw new Error(error);
      if (draft !== book.source && !window.confirm(
        "파일을 불러오면 적용 전 원고와 이 탭의 임시저장본이 사라집니다. 계속할까요?",
      )) return;
      const oldSources = materials && localStorage.getItem(sourceStorageKey);
      if (materials) localStorage.setItem(sourceStorageKey, JSON.stringify(materials));
      const saved = saveBook(next, style, 0);
      if (saved !== true) {
        if (materials) {
          if (oldSources == null) localStorage.removeItem(sourceStorageKey);
          else localStorage.setItem(sourceStorageKey, oldSources);
        }
        throw new Error(saved === "conflict" ? "다른 탭에서 책이 바뀌었습니다. 새로고침 후 다시 불러오세요."
          : "저장 공간을 확인해 주세요. 기존 원고를 유지합니다.");
      }
      setBook(next);
      setDraft(next.source);
      setSettings(style);
      inlineHistory.clear();
      position.current = null;
      blockPages.current.clear();
      setEditorRevision((value) => value + 1);
      setPage(0);
      toast(`${file.name} 파일을 불러왔습니다.`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "파일을 읽지 못했습니다.");
    }
  }
  async function importCover(file?: File) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
        file.type,
      ) ||
      file.size > 2 * 1024 * 1024
    ) {
      toast("2MB 이하의 PNG, JPG, WebP, GIF 이미지를 선택해 주세요.");
      return;
    }
    const field = imageTarget.current;
    const reader = new FileReader();
    reader.onload = () => {
      updateBook(field, String(reader.result));
      if (field === "cover") setPage(0);
      toast("책 이미지를 변경했습니다.");
    };
    reader.onerror = () => toast("표지 파일을 읽지 못했습니다.");
    reader.readAsDataURL(file);
  }
  function applyEdits() {
    const result = parseBook(draft, book.format);
    if (result.error) {
      toast(result.error);
      return;
    }
    // Commit before the click handler returns, even if the page reloads immediately.
    if (pendingSave.current !== null) clearTimeout(pendingSave.current);
    pendingSave.current = null;
    const applied = { ...book, source: draft };
    const saved = saveBook(applied);
    if (saved !== true) {
      const reason = saved === "conflict"
        ? "다른 탭에서 책이 바뀌어 적용을 중단했습니다."
        : "브라우저에 저장하지 못했습니다. 저장 공간과 권한을 확인해 주세요.";
      if (window.confirm(`${reason}\n현재 원고를 파일로 저장할까요?`)) downloadDraft(applied);
      return;
    }
    setBook(applied);
    return showChanges(applied);
  }
  function showChanges(applied: Book) {
    let sources: BookSnapshot["sources"];
    try {
      sources = readSources();
    } catch {
      // When browser storage is blocked, leave the sources unchanged in the patch.
      sources = template.sources;
      window.alert("책의 재료를 읽을 수 없어 재료 변경분은 제외했습니다.");
    }
    try {
      const snapshot = { version: 1, book: applied, settings, sources };
      const changes = createBookPatch(snapshot);
      setPatch(changes);
      setManuscriptDiff(createManuscriptDiff(snapshot));
      setDiffOpen(true);
      return changes;
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : "변경사항을 만들지 못했습니다.",
      );
    }
  }
  async function downloadEpub() {
    if (exporting) return;
    setExporting(true);
    try {
      const bytes = await createEpub(readingBook, parsed, settings);
      const url = URL.createObjectURL(new Blob([bytes], { type: epubType }));
      const link = document.createElement("a");
      link.href = url;
      link.download = epubFilename(book.title);
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      toast("EPUB 다운로드를 시작했습니다.");
    } catch (error) {
      toast(error instanceof EpubError ? error.message : "EPUB을 만들지 못했습니다. 원고와 이미지 크기를 확인해 주세요.");
    } finally {
      setExporting(false);
    }
  }
  function download(type: "book" | "source") {
    let value: string;
    try {
      value =
        type === "book"
          ? JSON.stringify(
              { version: 1, book: readingBook, settings, sources: readSources() },
              null,
              2,
            )
          : draft;
    } catch {
      if (window.confirm("책의 재료를 읽지 못해 JSON 저장을 중단했습니다. 현재 원고만 파일로 저장할까요?"))
        downloadDraft({ ...book, source: draft });
      return;
    }
    const url = URL.createObjectURL(
      new Blob([value], {
        type: type === "book" ? "application/json" : "text/markdown",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${book.title.replace(/[\n/\\:*?"<>|]/g, " ") || "book"}.${type === "book" ? "json" : book.format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(
      type === "book"
        ? "표지·원고·설정·재료가 담긴 책 파일을 내보냈습니다."
        : draft !== book.source ? "적용 전 원고를 내보냈습니다." : "원고를 내보냈습니다.",
    );
  }
  async function copyAddress() {
    const address = window.location.href;
    try {
      await navigator.clipboard.writeText(address);
      toast("현재 주소를 복사했습니다. 이 브라우저에 저장한 원고는 공유되지 않습니다.");
    } catch {
      const dialog = addressDialog.current;
      if (!dialog) return;
      const field = dialog.querySelector("input")!;
      field.value = address;
      dialog.showModal();
      field.select();
    }
  }
  async function copySettings() {
    const value = JSON.stringify(
      {
        version: 1,
        ...settings,
        paper: { widthMm: paper.widthMm, heightMm: paper.heightMm, format: paper.label },
        print: { fontSizePt: displayNumber(pxToPt(settings.fontSize)),
          lineHeightPercent: displayNumber(settings.lineHeight * 100),
          marginMm: displayNumber(pxToMm(settings.margin)) },
      },
      null,
      2,
    );
    try {
      await navigator.clipboard.writeText(value);
      toast("현재 설정을 복사했습니다.");
    } catch {
      toast("클립보드에 접근할 수 없습니다. 상단 내보내기에서 JSON 저장을 선택하세요.");
    }
  }
  const variables = {
    "--book-bar-height": compact ? "42px" : "56px",
    "--book-accent": settings.accent,
    "--paper-width": `${paper.width}px`,
    "--paper-height": `${paper.height}px`,
    "--book-title-font": fonts[settings.titleFont as keyof typeof fonts].value,
    "--book-font": fonts[settings.font as keyof typeof fonts].value,
    "--book-font-size": `${settings.fontSize}px`,
    "--book-line-height": settings.lineHeight,
    "--book-margin": `${settings.margin}px`,
    "--content-height": `${height}px`,
  } as CSSProperties;
  const hiddenInputs = (
    <>
      {recovery.dialog}
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".md,.mdx,.json"
        onChange={(e) => {
          void importFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={coverRef}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          void importCover(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
  const header = (
    <header className="book-topbar studio-bar" data-compact={compact}>
      <title>{title ? `${title} — 모두의 책공방` : "모두의 책공방"}</title>
      <button
        className="book-brand"
        onClick={() => {
          setMode("read");
          go(0);
        }}
        aria-label="책 표지로 이동"
      >
        <Icon name="book" size={23} />
        <span>
          모두의 책공방<span className="brand-dot">.</span>
        </span>
      </button>
      <div className="book-top-title">
        <strong>{title}</strong>
        <span>{book.author}</span>
      </div>
      <div className="book-top-actions">
        <Link
          href="/sources"
          onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (recovery.flush()) return;
            event.preventDefault();
            if (window.confirm("원고를 임시저장하지 못해 페이지 이동을 중단했습니다. 현재 원고를 파일로 저장할까요?"))
              download("source");
          }}
          className="book-text-button book-sources-link"
          aria-label="책의 재료"
        >
          <Icon name="sources" />
          <span>책의 재료</span>
        </Link>
        <button
          className="book-text-button book-import"
          aria-label="불러오기"
          onClick={() => fileRef.current?.click()}
        >
          <Icon name="upload" />
          <span>불러오기</span>
        </button>
        {mode === "read" && (
          <ExportMenu
            ready={ready}
            exporting={exporting}
            printable={ready && measured && leaves.length > 0}
            onOpen={() => {
              setNotice(previewing
                ? "적용 전 원고로 내보냅니다. 브라우저에 저장하려면 Edit에서 적용하기를 누르세요."
                : "");
              setDrawerOpen(false);
            }}
            onJson={() => download("book")}
            onEpub={downloadEpub}
            onPrint={setPrintTarget}
            onCopy={copyAddress}
          />
        )}
        <button
          aria-label={modeLabel}
          className={`book-mode-button ${mode === "edit" ? "selected" : ""}`}
          onClick={toggleMode}
        >
          <Icon name={mode === "read" ? "edit" : "book"} />
          <span>{modeLabel}</span>
        </button>
        <button
          className="book-bar-toggle"
          aria-expanded={!compact}
          aria-label={compact ? "상단 펼치기" : "상단 접기"}
          onClick={() => setCompact((value) => !value)}
        >
          <Icon name={compact ? "expand" : "collapse"} />
        </button>
      </div>
    </header>
  );

  if (mode === "edit")
    return (
      <div
        className="book-app book-editor"
        style={variables}
        data-theme={settings.theme}
      >
        {hiddenInputs}
        {header}
        <DocsLayout
          tree={{
            name: book.title,
            children: draftParsed.headings
              .filter((h) => h.depth <= 2)
              .map((h) => ({
                type: "page" as const,
                name: h.title,
                url: `#${h.id}`,
              })),
          }}
          nav={{ title: "원고 목차", url: "#" }}
          searchToggle={{ enabled: false }}
          themeSwitch={{ enabled: false }}
          sidebar={{ collapsible: false }}
        >
          <DocsPage
            full
            toc={draftParsed.headings.map((h) => ({
              title: h.title,
              url: `#${h.id}`,
              depth: h.depth,
            }))}
            footer={{ enabled: false }}
            breadcrumb={{ enabled: false }}
            tableOfContent={{ enabled: false }}
            tableOfContentPopover={{ enabled: false }}
          >
            <DiffPanel
              open={diffOpen}
              patch={patch}
              manuscriptDiff={manuscriptDiff}
              onApply={draft !== book.source ? applyEdits : undefined}
              onClose={() => setDiffOpen(false)}
            />
            <div className="book-editor-toolbar">
              <span className="book-draft-tools">
                <span title={recovery.status || saveState}><i />{recovery.status || saveState}</span>
                {recovery.button}
                <button type="button" onClick={() => showChanges(book)}>변경사항</button>
              </span>
              <div>
                <span className="book-paragraph-slot" ref={setParagraphTools} />
                <button
                  className="book-text-button"
                  aria-label="원고 내보내기"
                  onClick={() => download("source")}
                >
                  <Icon name="download" />
                  <span>원고 내보내기</span>
                </button>
                <button
                  className="book-mode-button"
                  aria-pressed={showSource}
                  aria-controls="book-editable-document"
                  onClick={() => setShowSource((v) => !v)}
                >
                  <Icon name="edit" />
                  <span>{showSource ? "편집 마치기" : "원문 편집"}</span>
                </button>
                <button className="book-apply-button" onClick={applyEdits}>
                  적용하기
                </button>
              </div>
            </div>
            <BookHeading book={book} onChange={updateBook} />
            <div className="book-cover-tools">
              <div className="book-cover-field">
                <button
                  className="book-mode-button"
                  onClick={() => uploadImage("cover")}
                >
                  <Icon name="upload" />
                  {book.cover ? "표지 교체" : "표지 올리기"}
                </button>
                {book.cover && (
                  <button
                    className="book-text-button"
                    onClick={() => updateBook("cover", "")}
                  >
                    기본 표지로
                  </button>
                )}
              </div>
              <BookPartsEditor
                book={book}
                onChange={updateBook}
                onUpload={uploadImage}
                onPreview={() => {
                  position.current = null;
                  setMode("read");
                  setJacket(true);
                }}
              />
            </div>
            <ManuscriptTools
              titleFont={settings.titleFont}
              onTitleFont={(font) => update("titleFont", font)}
              font={settings.font}
              onFont={(font) => update("font", font)}
              afterSelection={showSource && !!insertionTarget}
              onInsert={insertCallout}
            />
            <div className="book-editor-columns">
              <p className="book-inline-status" role="status">
                {draftParsed.error || (showSource
                  ? "본문을 수정한 뒤 적용하기를 누르세요."
                  : draft !== book.source
                    ? "적용하기를 눌러 변경사항을 반영하세요."
                    : "원문 편집을 눌러 본문을 수정하세요.")}
              </p>
              <DocsBody>
                <div
                  ref={documentRef}
                  id="book-editable-document"
                  className="book-prose book-document"
                  data-editing={showSource}
                  onClickCapture={rememberBlock}
                  onFocusCapture={rememberBlock}
                >
                  <InlineEditor
                    key={editorRevision}
                    history={inlineHistory}
                    editing={showSource}
                    onInsertionTarget={setInsertionTarget}
                    source={draft}
                    format={book.format}
                    onChange={setDraft}
                    toolbar={paragraphTools}
                  />
                </div>
              </DocsBody>
            </div>
          </DocsPage>
        </DocsLayout>
        <div className="book-toast" role="status">
          {exporting ? "EPUB을 만들고 있습니다…" : notice}
        </div>
      </div>
    );

  return (
    <div
      className="book-app book-reader"
      style={variables}
      data-theme={settings.theme}
    >
      {hiddenInputs}
      {header}
      <main className="book-reading" data-outline={showOutline}>
        {drawerOpen && (
          <div
            className="book-drawer-shade"
            onClick={() => setDrawerOpen(false)}
          />
        )}
        <nav className="book-outline" aria-label="책 목차">
          <div className="book-outline-heading">
            {showOutline && <span>목차</span>}
            <button
              className="book-outline-toggle"
              aria-expanded={showOutline}
              aria-controls="book-chapters"
              aria-label={showOutline ? "목차 접기" : "목차 열기"}
              onClick={() =>
                narrow
                  ? setDrawerOpen(!drawerOpen)
                  : setOutlineOpen(!outlineOpen)
              }
            >
              <Icon name={showOutline ? "arrowLeft" : "list"} size={17} />
            </button>
          </div>
          <div id="book-chapters" hidden={!showOutline}>
            <button
              className={page === 0 ? "active" : ""}
              onClick={() => go(0)}
            >
              <span>00</span>앞표지
            </button>
            {parsed.headings
              .filter((h) => h.depth === 1)
              .map((h, i) => (
                <button
                  className={
                    leaves[page]?.kind === "body" &&
                    page >= (headingPages[h.id] ?? bodyStart) &&
                    page <
                      (headingPages[
                        parsed.headings.filter((x) => x.depth === 1)[i + 1]?.id
                      ] || total)
                      ? "active"
                      : ""
                  }
                  key={h.id}
                  onClick={() => {
                    const index = parsed.tree.children?.findIndex(node => node.identifier === h.id);
                    go(headingPages[h.id] ?? bodyStart, index === -1 ? null : index);
                  }}
                >
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {h.title}
                </button>
              ))}
            <div className="book-outline-bottom">
              <span>{book.publisher}</span>
              <span>{book.year} EDITION</span>
            </div>
          </div>
        </nav>
        <section className="book-desk" aria-label="책 읽기" inert={drawerOpen}>
          <div className="book-reading-label">
            <span>{previewing && "적용 전 미리보기 · "}{active}</span>
            <span>{paper.name}</span>
          </div>
          <div
            ref={stageRef}
            className="book-stage"
            tabIndex={enlarged ? 0 : undefined}
            aria-label="책 미리보기"
            onTouchStart={(e) => {
              touchStart.current =
                !enlarged && !jacket && e.touches.length === 1
                  ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
                  : null;
            }}
            onTouchCancel={() => {
              touchStart.current = null;
            }}
            onTouchEnd={(e) => {
              const start = touchStart.current;
              touchStart.current = null;
              if (!start || enlarged || jacket || e.touches.length) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
                go(dx < 0 ? lastVisible + 1 : firstVisible - 1);
            }}
          >
            <div className="book-measure" aria-hidden="true" inert>
              <div
                ref={columnsRef}
                className={`book-prose book-columns ${settings.chapterBreak ? "chapter-break" : ""}`}
                style={{ width, height, columnWidth: width }}
              >
                {content}
              </div>
            </div>
            <div
              className="book-preview-frame"
              style={{
                width: preview.width * scale,
                height: preview.height * scale,
              }}
            >
              <div
                className="book-preview"
                style={{ ...preview, transform: `scale(${scale})` }}
              >
                {jacket ? (
                  <JacketPreview book={book} spineWidth={settings.spineWidth} />
                ) : (
                  <div
                    className={`book-open-spread ${spreadWidth === 2 ? "is-spread" : ""} ${turning ? "turning" : ""}`}
                  >
                    {visible.map((index) => {
                      const leaf = leaves[index];
                      return (
                        <div key={index} className="book-paper-wrap">
                          <article
                            className={`book-paper ${leaf.kind === "frontCover" || leaf.kind === "backCover" ? "is-cover" : ""}`}
                            aria-label={`${index + 1} / ${total} · ${leaf.label}`}
                          >
                            {leaf.kind !== "body" ? (
                              <BookFace book={book} kind={leaf.kind} />
                            ) : (
                              <div className="book-page-interior">
                                <div className="book-running-head">
                                  <span>{title}</span>
                                  <span>{book.author}</span>
                                </div>
                                <div
                                  className="book-page-clip"
                                  style={{ width, height }}
                                >
                                  <div
                                    className={`book-prose book-columns ${settings.chapterBreak ? "chapter-break" : ""}`}
                                    onClick={event => {
                                      const block = (event.target as Element).closest(".book-columns > *");
                                      if (!block) return;
                                      const ordinal = Array.from(event.currentTarget.children).indexOf(block);
                                      position.current = blockIndices[ordinal] ?? null;
                                    }}
                                    onFocusCapture={(e) => {
                                      if (!(e.target instanceof HTMLElement))
                                        return;
                                      const container = e.currentTarget;
                                      const offset =
                                        (e.target.getBoundingClientRect().left -
                                          container.getBoundingClientRect()
                                            .left) /
                                        (scale * (width + 48));
                                      const target =
                                        bodyStart + Math.floor(offset + 0.01);
                                      if (!visible.includes(target)) go(target);
                                    }}
                                    style={{
                                      width,
                                      height,
                                      columnWidth: width,
                                      transform: `translateX(-${(leaf.bodyIndex ?? 0) * (width + 48)}px)`,
                                    }}
                                  >
                                    {renderBook(
                                      parsed.tree,
                                      "root",
                                      `leaf-${index}-`,
                                    )}
                                  </div>
                                </div>
                                <div className="book-page-footer">
                                  <span>{book.publisher}</span>
                                  <span>
                                    {String((leaf.bodyIndex ?? 0) + 1).padStart(
                                      2,
                                      "0",
                                    )}
                                  </span>
                                </div>
                              </div>
                            )}
                          </article>
                        </div>
                      );
                    })}
                    {spreadWidth === 2 && visible.length === 1 && (
                      <div className="book-blank-leaf" aria-hidden="true" />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="book-reading-tools" aria-label="읽기 도구">
        <div className="book-status">
          <span>
            <i />
            {previewing ? recovery.status : saveState}
          </span>
        </div>
        <div className="book-view-modes" role="group" aria-label="책 보기 방식">
          {(
            [
              ["single", "한 페이지"],
              ["spread", "양쪽 페이지"],
              ["jacket", "겉장 펼침"],
            ] as const
          ).map(([view, label]) => (
            <button
              key={view}
              aria-label={label}
              aria-pressed={
                jacket ? view === "jacket" : settings.layout === view
              }
              onClick={() => {
                setJacket(view === "jacket");
                if (view !== "jacket") update("layout", view);
              }}
            >
              <Icon name={view} size={17} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="book-pagination">
          {jacket ? (
            <span>겉장 펼침</span>
          ) : (
            <>
              <button
                aria-label="이전 페이지"
                disabled={firstVisible === 0}
                onClick={() => go(firstVisible - 1)}
              >
                <Icon name="arrowLeft" />
              </button>
              <span aria-live="polite">
                <strong>{pageDisplay}</strong>
                <i />
                {String(total).padStart(2, "0")}
              </span>
              <button
                aria-label="다음 페이지"
                disabled={lastVisible >= total - 1}
                onClick={() => go(lastVisible + 1)}
              >
                <Icon name="arrowRight" />
              </button>
            </>
          )}
        </div>
        <div className="book-zoom" role="group" aria-label="미리보기 배율">
          <button
            aria-label="축소"
            disabled={zoom === 0}
            onClick={() => changeZoom(zoom - 1)}
          >
            <Icon name="minus" />
          </button>
          <output>{Math.round(scale * 100)}%</output>
          <button
            aria-label="확대"
            disabled={zoom === zoomSteps.length - 1}
            onClick={() => changeZoom(zoom + 1)}
          >
            <Icon name="plus" />
          </button>
          <button
            aria-label="맞춤"
            aria-pressed={zoom === fitIndex}
            onClick={() => changeZoom(fitIndex)}
          >
            맞춤
          </button>
        </div>
        <button
          ref={triggerRef}
          className="book-controls-trigger"
          aria-label="책 설정 패널 열기"
          aria-expanded={panel}
          aria-controls="book-control-panel"
          onClick={() => setPanel(true)}
        >
          <Icon name="settings" />
          <span>책 설정</span>
        </button>
      </footer>
      {printTarget && (
        <PrintBook
          target={printTarget}
          book={readingBook}
          settings={settings}
          leaves={leaves}
          measured={measured}
          onClose={() => setPrintTarget(null)}
        />
      )}
      <dialog
        ref={addressDialog}
        className="book-address-dialog"
        aria-labelledby="book-address-title"
        aria-describedby="book-address-help"
      >
        <h2 id="book-address-title">주소 복사</h2>
        <p id="book-address-help">
          자동 복사에 실패했습니다. 아래 주소를 직접 복사하세요.
          이 브라우저에 저장한 원고는 공유되지 않습니다.
        </p>
        <input
          aria-label="현재 페이지 주소"
          readOnly
          onFocus={(event) => event.target.select()}
        />
        <form method="dialog">
          <button className="book-mode-button">닫기</button>
        </form>
      </dialog>
      {panel && (
        <>
          <div className="book-panel-shade" onClick={closePanel} />
          <aside
            ref={panelRef}
            id="book-control-panel"
            className="book-panel"
            role="dialog"
            aria-modal="true"
            aria-label="책 설정"
            onKeyDown={(e) => {
              if (e.key !== "Tab") return;
              const items = panelRef.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input,select,[tabindex="0"]',
              );
              if (!items?.length) return;
              const first = items[0],
                last = items[items.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }}
          >
            <div className="book-panel-header">
              <div>
                <h2>나의 읽는 방식</h2>
                <p>한 권의 책을, 내 취향대로.</p>
              </div>
              <button
                ref={closeRef}
                onClick={closePanel}
                aria-label="설정 패널 닫기"
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="book-tabs" role="tablist" aria-label="설정 유형">
              <button
                role="tab"
                id="style-tab"
                aria-selected={tab === "style"}
                aria-controls="style-controls"
                tabIndex={tab === "style" ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    setTab("pages");
                    document.getElementById("pages-tab")?.focus();
                  }
                }}
                onClick={() => setTab("style")}
              >
                <Icon name="settings" size={16} />
                스타일 컨트롤
              </button>
              <button
                role="tab"
                id="pages-tab"
                aria-selected={tab === "pages"}
                aria-controls="page-controls"
                tabIndex={tab === "pages" ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    setTab("style");
                    document.getElementById("style-tab")?.focus();
                  }
                }}
                onClick={() => setTab("pages")}
              >
                <Icon name="list" size={16} />
                페이지 컨트롤
              </button>
            </div>
            {tab === "style" ? (
              <div
                id="style-controls"
                role="tabpanel"
                aria-labelledby="style-tab"
                className="book-panel-body"
              >
                <div className="book-control-group">
                  <h3>종이책 추천 설정</h3>
                  <label className="book-field">
                    <span>책의 성격</span>
                    <select value={matchingPreset(settings)} onChange={(e) => {
                      const preset = printPresets.find(p => p.id === e.target.value);
                      if (preset) {
                        setSettings(current => ({ ...current, ...preset.values, typographyVersion: 2 }));
                        toast(`${preset.name} 설정을 적용했습니다.`);
                      }
                    }}>
                      <option value="custom" disabled>직접 조정한 설정</option>
                      {printPresets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <p className="book-control-note">
                    {printPresets.find(p => p.id === matchingPreset(settings))?.description || "서체, 글자 크기와 여백을 직접 조정한 상태입니다."}
                  </p>
                  <p className="book-control-note">추천값을 적용한 뒤 책의 분량과 독자에 맞게 조정하세요.</p>
                  <h3>읽기 방식</h3>
                  <label className="book-field">
                    <span>페이지 보기</span>
                    <select
                      value={settings.layout}
                      onChange={(e) => {
                        setJacket(false);
                        update("layout", e.target.value);
                      }}
                    >
                      <option value="single">한 페이지</option>
                      <option value="spread">양쪽 페이지</option>
                    </select>
                  </label>
                  <h3>종이</h3>
                  <label className="book-field">
                    <span>판형</span>
                    <select
                      value={settings.size}
                      onChange={(e) => update("size", e.target.value)}
                    >
                      {Object.entries(sizes).map(([key, size]) => (
                        <option key={key} value={key}>
                          {size.name} — {size.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="book-field">
                    <span>종이 색</span>
                    <div className="book-paper-swatches">
                      {[
                        { id: "cream", name: "크림", color: "#f5efdf" },
                        { id: "white", name: "화이트", color: "#ffffff" },
                        { id: "night", name: "나이트", color: "#343631" },
                      ].map((t) => (
                        <button
                          key={t.id}
                          aria-pressed={settings.theme === t.id}
                          onClick={() => update("theme", t.id)}
                        >
                          <span style={{ background: t.color }}>
                            {settings.theme === t.id && (
                              <Icon name="check" size={16} />
                            )}
                          </span>
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Slider
                    label="페이지 여백"
                    value={displayNumber(pxToMm(settings.margin))}
                    min={8}
                    max={30}
                    step={0.5}
                    suffix=" mm"
                    onChange={(v) => update("margin", mmToPx(v))}
                  />
                </div>
                <div className="book-control-group">
                  <h3>타이포그래피</h3>
                  <FontPicker usage="제목" font={settings.titleFont} onChange={(font) => update("titleFont", font)} />
                  <FontPicker usage="본문" font={settings.font} onChange={(font) => update("font", font)} />
                  <Slider
                    label="글자 크기"
                    value={displayNumber(pxToPt(settings.fontSize))}
                    min={9}
                    max={20}
                    step={0.5}
                    suffix=" pt"
                    onChange={(v) => update("fontSize", ptToPx(v))}
                  />
                  <Slider
                    label="줄간격"
                    value={displayNumber(settings.lineHeight * 100)}
                    min={130}
                    max={240}
                    step={5}
                    suffix="%"
                    onChange={(v) => update("lineHeight", v / 100)}
                  />
                  <div
                    className="book-type-preview"
                    style={{
                      fontFamily:
                        fonts[settings.font as keyof typeof fonts].value,
                      fontSize: Math.max(56 / 3, settings.fontSize),
                      lineHeight: settings.lineHeight,
                    }}
                  >
                    <strong className="book-type-preview-title">문장 사이에 머무는 시간</strong>
                    <br />
                    나에게 맞는 속도로 읽어요.
                  </div>
                </div>
                <div className="book-control-group">
                  <p className="book-control-note">pt와 mm는 종이 기준입니다. 화면은 크기에 맞춰 축소되며, 위 서체 미리보기는 읽기 쉽게 확대합니다. 이 미리보기는 인쇄용 PDF가 아닙니다.</p>
                  <h3>페이지와 표지</h3>
                  <Slider
                    label="책등 너비 (겉장 미리보기)"
                    value={settings.spineWidth}
                    min={20}
                    max={70}
                    suffix=" px"
                    onChange={(v) => update("spineWidth", v)}
                  />
                  <button
                    className="book-text-button"
                    onClick={() => {
                      position.current = null;
                      setMode("edit");
                      setPanel(false);
                    }}
                  >
                    표지 · 날개 · 출간정보 편집 ↗
                  </button>
                  <label className="book-switch">
                    <span>챕터는 새 페이지에서 시작</span>
                    <input
                      type="checkbox"
                      checked={settings.chapterBreak}
                      onChange={(e) => update("chapterBreak", e.target.checked)}
                    />
                  </label>
                  <label className="book-field book-color-field">
                    <span>표지 · 강조 색상</span>
                    <input
                      aria-label="표지 강조 색상"
                      type="color"
                      value={settings.accent}
                      onChange={(e) => update("accent", e.target.value)}
                    />
                  </label>
                  <button
                    className="book-text-button"
                    onClick={() => {
                      uploadImage("cover");
                    }}
                  >
                    <Icon name="upload" size={16} />
                    표지 이미지 올리기
                  </button>
                  <button
                    className="book-reset"
                    onClick={() => {
                      setSettings(defaults);
                      toast("기본 스타일로 되돌렸습니다.");
                    }}
                  >
                    기본 스타일로 되돌리기
                  </button>
                </div>
              </div>
            ) : (
              <div
                id="page-controls"
                role="tabpanel"
                aria-labelledby="pages-tab"
                className="book-panel-body"
              >
                <div className="book-page-summary">
                  <span>
                    전체 <strong>{total}페이지</strong>
                  </span>
                  <span>
                    겉장·출간정보 {total - pages.length} · 본문 {pages.length}
                  </span>
                </div>
                <form
                  className="book-jump"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Number(jump);
                    if (!Number.isInteger(n) || n < 1 || n > total) {
                      toast(`1부터 ${total}까지 입력해 주세요.`);
                      return;
                    }
                    go(n - 1);
                  }}
                >
                  <input
                    type="number"
                    min={1}
                    max={total}
                    placeholder="페이지 번호"
                    aria-label="이동할 페이지 번호"
                    value={jump}
                    onChange={(e) => setJump(e.target.value)}
                  />
                  <button type="submit">
                    이동 <Icon name="arrowRight" size={16} />
                  </button>
                </form>
                <div className="book-page-list">
                  {leaves.map((p, i) => (
                    <button
                      key={i}
                      className={!jacket && visible.includes(i) ? "active" : ""}
                      aria-current={page === i ? "page" : undefined}
                      onClick={() => go(i)}
                    >
                      <span
                        className={`book-mini-page ${p.kind === "frontCover" || p.kind === "backCover" ? "cover" : ""}`}
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span>
                        <strong>{p.label}</strong>
                        <small>{p.excerpt || "본문 계속"}</small>
                      </span>
                      {!jacket && visible.includes(i) && (
                        <Icon name="check" size={16} />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="book-panel-footer">
              <button onClick={copySettings}>
                <Icon name="copy" size={17} />
                현재 설정 복사하기
              </button>
              <span>
                {paper.name} · {fonts[settings.font as keyof typeof fonts].name}{" "}
                · {displayNumber(pxToPt(settings.fontSize))}pt
              </span>
            </div>
          </aside>
        </>
      )}
      <div className="book-toast" role="status">
        {exporting ? "EPUB을 만들고 있습니다…" : notice}
      </div>
    </div>
  );
}
