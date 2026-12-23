import type { AstNode } from "./content";

export const calloutTypes = [
  { kind: "tip", label: "팁" },
  { kind: "warning", label: "주의" },
  { kind: "summary", label: "요약" },
] as const;
export type CalloutKind = (typeof calloutTypes)[number]["kind"];

export const calloutPlaceholder = "내용을 입력하세요.";

export function calloutSource(format: string, kind: CalloutKind, newline: string, body = calloutPlaceholder) {
  const { label } = calloutTypes.find((item) => item.kind === kind)!;
  const lines = format === "mdx"
    ? [`<Callout type="${kind}" title="${label}">`, body, "</Callout>"]
    : [`> [!${kind.toUpperCase()}] ${label}`, ">", "> " + body.replace(/\r\n?|\n/g, "$&> ")];
  return lines.join(newline);
}

export function appendCallout(source: string, format: string, kind: CalloutKind) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const gap = !source || source.endsWith(newline + newline) ? ""
    : source.endsWith(newline) ? newline : newline + newline;
  return source + gap + calloutSource(format, kind, newline) + newline;
}

// Keep the marker outside the editable title. Offsets must refer to the
// original Markdown, even if remark decoded entities in the title.
export function parseMarkdownCallout(node: AstNode, source: string) {
  const [header, ...body] = node.children ?? [];
  const start = header?.position?.start;
  const end = header?.position?.end;
  if (header?.type !== "paragraph" || start?.offset === undefined ||
      end?.offset === undefined || start.line !== end.line) return;

  for (const { kind } of calloutTypes) {
    const marker = `[!${kind.toUpperCase()}] `;
    if (!source.startsWith(marker, start.offset)) continue;
    // A reference definition such as [!TIP]: /page can split the marker
    // into a linkReference and the remaining title text.
    const [first, second, extra] = header.children ?? [];
    const linked = first?.type === "linkReference";
    const text = linked ? second : first;
    if (extra || (!linked && second) || text?.type !== "text") return;
    const offset = start.offset + marker.length;
    node.type = "markdownCallout";
    node.calloutKind = kind;
    node.children = [{
      type: "text",
      value: text.value?.slice(linked ? 1 : marker.length),
      position: { start: { line: start.line, offset }, end },
    }, ...body];
    return;
  }
}
