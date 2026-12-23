import { calloutTypes } from "./callouts";
import { safeUrl, type AstNode, type parseBook } from "./content";
import { figureData, isFigure } from "./figure-source";

export type ParsedBook = ReturnType<typeof parseBook>;

export function xml(value: string) {
  return value
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function attribute(node: AstNode, name: string) {
  const value = node.attributes?.find((attr) => attr.name === name)?.value;
  return typeof value === "string" ? value : "";
}

export function imageSource(node: AstNode) {
  if (node.type === "image") return node.url ?? "";
  if (node.name === "Figure") return attribute(node, "src");
}

export function renderManuscript(parsed: ParsedBook, images: Map<string, string>) {
  const targets = new Map(parsed.headings.map(({ id }) => [id, id]));
  for (const { id, title } of parsed.headings) {
    const slug = title.trim().toLowerCase().replace(/\s+/g, "-");
    if (!targets.has(slug)) targets.set(slug, id);
  }

  function link(value: string) {
    if (!safeUrl(value)) return "";
    try {
      if (value.startsWith("#")) {
        const key = decodeURIComponent(value.slice(1)).toLowerCase().replace(/\s+/g, "-");
        const id = targets.get(key);
        return id ? "#" + id : "";
      }
      const url = new URL(value, globalThis.document?.baseURI);
      return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? xml(url.href) : "";
    } catch {
      return "";
    }
  }

  // Single-line MDX components can arrive inside Markdown paragraphs.
  // Split around them to avoid placing figures, headings or asides in <p>.
  function paragraph(children: AstNode[]) {
    let output = "";
    let text = "";
    function flush() {
      if (text.trim()) output += `<p>${text}</p>`;
      text = "";
    }
    for (const child of children) {
      if (child.name) {
        flush();
        output += render(child);
      } else text += render(child, true);
    }
    flush();
    return output;
  }

  function render(node: AstNode, inline = false): string {
    // A Markdown figure owns the whole paragraph. Consume its width marker
    // here, leaving ordinary and linked images in their original text flow.
    const figure = isFigure(node) ? figureData(node) : null;
    if (figure) {
      const { src, alt, caption, width } = figure;
      const description = alt || caption || "참고 이미지";
      const img = `<img src="${images.get(src)}" alt="${xml(description)}" />`;
      if (inline) return img + xml(caption);
      const size = width < 100 ? ` style="width: ${width}%;"` : "";
      return `<figure${size}>${img}${caption ? `<figcaption>${xml(caption)}</figcaption>` : ""}</figure>`;
    }
    const nodes = node.children ?? [];
    const children = (phrasing = inline) => nodes.map((n) => render(n, phrasing)).join("");
    const value = xml(node.value ?? "");
    const attr = (key: string) => attribute(node, key);
    switch (node.name ?? node.type) {
      case "definition":
        return "";
      case "paragraph":
        return inline ? children() : paragraph(nodes);
      case "heading":
      case "Chapter":
      case "Section": {
        const tag = inline ? "span" : "h" + (node.depth ?? (node.name === "Chapter" ? 1 : 2));
        return `<${tag} id="${node.identifier}">${children(true)}</${tag}>`;
      }
      case "Callout":
      case "markdownCallout": {
        const markdown = node.type === "markdownCallout";
        const title = markdown ? render(nodes[0], true) : xml(attr("title"));
        const body = markdown
          ? nodes
              .slice(1)
              .map((n) => render(n))
              .join("")
          : children();
        const kind = calloutTypes.find(
          ({ kind }) => kind === (node.calloutKind ?? attr("type")),
        )?.kind;
        const tag = inline ? "span" : "aside";
        return `<${tag} class="callout${kind ? " " + kind : ""}">${title ? `<strong>${title}</strong> ` : ""}${body}</${tag}>`;
      }
      case "image": {
        const title = node.title ? ` title="${xml(node.title)}"` : "";
        return `<img src="${images.get(node.url ?? "")}" alt="${xml(node.alt ?? "")}"${title} />`;
      }
      case "link": {
        const href = link(node.url ?? "");
        const text = children(true);
        return href ? `<a href="${href}">${text}</a>` : text;
      }
      case "strong":
        return `<strong>${children(true)}</strong>`;
      case "emphasis":
        return `<em>${children(true)}</em>`;
      case "delete":
        return `<del>${children(true)}</del>`;
      case "break":
        return "<br />";
      case "thematicBreak":
        return inline ? "<br />" : "<hr />";
      case "inlineCode":
        return `<code>${value}</code>`;
      case "code":
        return inline ? `<code>${value}</code>` : `<pre><code>${value}</code></pre>`;
      case "blockquote":
        return inline ? children() : `<blockquote>${children()}</blockquote>`;
      case "list":
        if (inline) return children();
        return node.ordered
          ? `<ol start="${node.start ?? 1}">${children()}</ol>`
          : `<ul>${children()}</ul>`;
      case "listItem":
        return inline ? children() : `<li>${children()}</li>`;
      case "table": {
        if (inline) return children();
        const rows = nodes.map((row, i) => {
          const tag = i ? "td" : "th";
          const cells = row.children
            ?.map((cell) => `<${tag}>${render(cell, true)}</${tag}>`)
            .join("");
          return `<tr>${cells}</tr>`;
        });
        return `<table><thead>${rows[0]}</thead><tbody>${rows.slice(1).join("")}</tbody></table>`;
      }
      default:
        return value || children();
    }
  }
  return render(parsed.tree);
}

export function headingList(headings: ParsedBook["headings"]) {
  let index = 0;
  function list(parentDepth: number) {
    let items = "";
    while (index < headings.length && headings[index].depth > parentDepth) {
      const { id, title, depth } = headings[index++];
      const label = xml(title).trim() || `제목 ${index}`;
      items += `<li><a href="body.xhtml#${id}">${label}</a>${list(depth)}</li>`;
    }
    return items ? `<ol>${items}</ol>` : "";
  }
  return list(0);
}
