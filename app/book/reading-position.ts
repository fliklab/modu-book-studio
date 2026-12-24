import type { AstNode } from "./content";

export type BlockPages = Map<number, { first: number; last: number }>;

// The editor indexes the source tree, including invisible link definitions.
// A list, a table or a callout owns its nested paragraphs. Footnote definitions
// are different: renderBook emits each child without a wrapping element.
export function visibleBlocks(root: AstNode) {
  return (root.children ?? []).flatMap((node, index) => {
    if (node.type === "definition") return [];
    if (node.type === "footnoteDefinition") return node.children?.map(() => index) ?? [];
    return [index];
  });
}

export function measureBlocks(
  columns: HTMLElement,
  indices: number[],
  columnWidth: number,
  bodyStart: number,
) {
  const blocks: BlockPages = new Map();
  const origin = columns.getBoundingClientRect().left;
  const page = (left: number) =>
    bodyStart + Math.floor((left - origin + 1) / columnWidth);
  Array.from(columns.children).forEach((element, ordinal) => {
    const rects = element.getClientRects();
    const index = indices[ordinal];
    if (!rects.length || index === undefined) return;
    blocks.set(index, {
      first: blocks.get(index)?.first ?? page(rects[0].left),
      last: page(rects[rects.length - 1].left),
    });
  });
  return blocks;
}

export function readerBlock(
  blocks: BlockPages,
  preferred: number | null,
  page: number,
  visible: number[],
) {
  const span = preferred === null ? undefined : blocks.get(preferred);
  if (span && visible.some(p => span.first <= p && p <= span.last))
    return preferred;
  // A spread can begin with publication information or end with a flap.
  for (const p of [page, ...visible]) {
    for (const [index, { first, last }] of blocks) {
      if (first <= p && p <= last) return index;
    }
  }
  return null;
}

function toolbarBottom() {
  const toolbar = document.querySelector<HTMLElement>(".book-editor-toolbar");
  return toolbar ? (parseFloat(getComputedStyle(toolbar).top) || 0) + toolbar.offsetHeight : 0;
}

export function editorBlock(root: HTMLElement, preferred: number | null) {
  const top = toolbarBottom();
  const visible = (block: Element) => {
    const rect = block.getBoundingClientRect();
    return rect.bottom > top && rect.top < window.innerHeight;
  };
  const selected = root.querySelector<HTMLElement>("[data-inline-selected]") ??
    root.querySelector<HTMLElement>(`[data-inline-block="${preferred}"]`);
  if (selected && visible(selected)) return Number(selected.dataset.inlineBlock);
  // Entering Edit from the cover and going straight back must keep the cover.
  if (!window.scrollY) return null;
  const first = Array.from(root.querySelectorAll<HTMLElement>("[data-inline-block]")).find(visible);
  return first ? Number(first.dataset.inlineBlock) : null;
}

export function revealEditorBlock(root: HTMLElement, index: number | null) {
  const target = root.querySelector<HTMLElement>(`[data-inline-block="${index}"]`);
  if (!target) {
    window.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  // Focus the wrapper, not the text field, to avoid opening a touch keyboard.
  if (target.hasAttribute("tabindex")) target.focus({ preventScroll: true });
  window.scrollBy({
    top: target.getBoundingClientRect().top - toolbarBottom() - 24,
    behavior: "instant",
  });
}
