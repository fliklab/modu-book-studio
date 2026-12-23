import type { AstNode } from "./content";

export type FigureData = { src: string; alt: string; caption: string; width: number };

// Ordinary Markdown images keep their original rendering. Only a standalone
// image with our explicit title prefix opts into the figure layout.
const widthPrefix = /^\[폭 (\d{1,3})%\] /;
function singleImage(node: AstNode) {
  if (node.type === "paragraph" && node.children?.length === 1 && node.children[0].type === "image")
    return node.children[0];
}

export function isFigure(node: AstNode) {
  return node.name === "Figure" || widthPrefix.test(singleImage(node)?.title ?? "");
}

export function canReplaceFigure(node: AstNode) {
  if (node.name !== "Figure") return !!singleImage(node);
  const names = node.attributes?.map(attr => attr.name) ?? [];
  return !node.children?.length && new Set(names).size === names.length &&
    names.every(name => name && ["src", "alt", "caption", "width"].includes(name));
}

function widthPercent(value?: string) {
  const width = Number(value?.replace(/%$/, ""));
  return Number.isInteger(width) && width >= 25 && width <= 100 ? width : 100;
}

export function figureData(node: AstNode): FigureData | null {
  if (node.name === "Figure") {
    const attr = (name: string) => {
      const value = node.attributes?.find(a => a.name === name)?.value;
      return typeof value === "string" ? value : "";
    };
    return { src: attr("src"), alt: attr("alt"), caption: attr("caption"), width: widthPercent(attr("width")) };
  }
  const image = singleImage(node);
  if (!image) return null;
  const title = image.title ?? "";
  const prefix = title.match(widthPrefix);
  return {
    src: image.url ?? "", alt: image.alt ?? "",
    caption: title.slice(prefix?.[0].length ?? 0), width: widthPercent(prefix?.[1]),
  };
}

// Remark gives the entire image one range. Locate the literal title segment
// in the generated syntax so editing a caption cannot alter its width or URL.
export function markFigureCaption(node: AstNode, source: string) {
  const image = singleImage(node);
  const position = image?.position;
  if (!image?.title || !widthPrefix.test(image.title) || !position?.end ||
      position.start.offset === undefined || position.end.offset === undefined) return;
  const end = position.end.offset - 2;
  const raw = source.slice(position.start.offset, position.end.offset);
  const title = /"\[폭 \d{1,3}%\] ([^"]*)"\)$/.exec(raw);
  if (!title) return;
  const line = position.end.line;
  node.attributes = [{
    type: "markdownCaption", name: "caption", value: figureData(node)?.caption,
    position: { start: { line, offset: end - title[1].length }, end: { line, offset: end } },
  }];
}
