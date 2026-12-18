import type { Leaf } from "./structure";
import { sizes, type Settings } from "./typography";

export type PagesPerSheet = 1 | 2;

export function printLayout(
  leaves: readonly Leaf[],
  size: Settings["size"],
  perSheet: PagesPerSheet,
) {
  const paper = sizes[size as keyof typeof sizes];
  const sheets: Leaf[][] = [];
  for (let i = 0; i < leaves.length; i += perSheet)
    sheets.push(leaves.slice(i, i + perSheet));

  return {
    sheets,
    paper,
    widthMm: paper.widthMm * perSheet,
    heightMm: paper.heightMm,
  };
}

// A paragraph may start several columns before the one being printed.
// Replay it from its original vertical offset so widows and orphans still match.
export function printColumns(source: HTMLElement, clips: HTMLElement[]) {
  const origin = source.getBoundingClientRect();
  const step = origin.width + parseFloat(getComputedStyle(source).columnGap);
  const blocks = clips.map(() => [] as HTMLElement[]);
  const column = (rect: DOMRect) =>
    Math.floor((rect.left - origin.left + 1) / step);

  for (const child of Array.from(source.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const occupied = new Set(Array.from(child.getClientRects(), column));
    for (const index of occupied) blocks[index]?.push(child);
  }

  const columns = blocks.map((items, index) => {
    // A trailing heading can split differently when its following paragraph
    // is absent. Preserve the browser's break-after decision across the edge.
    let last = items.at(-1);
    while (
      last?.nextElementSibling instanceof HTMLElement &&
      getComputedStyle(last).breakAfter === "avoid"
    ) {
      last = last.nextElementSibling;
      items.push(last);
    }
    const first = items[0]?.getClientRects()[0];
    const flow = source.cloneNode(false) as HTMLElement;
    for (const block of items) flow.append(block.cloneNode(true));
    const start = flow.firstElementChild as HTMLElement | null;
    if (first && start) {
      start.style.marginTop = `${first.top - origin.top}px`;
      start.style.breakBefore = "auto";
      flow.style.transform = `translateX(-${(index - column(first)) * step}px)`;
    }
    flow.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    return flow;
  });
  clips.forEach((clip, index) => {
    clip.style.width = source.style.width;
    clip.style.height = source.style.height;
    clip.replaceChildren(columns[index]);
  });
}
