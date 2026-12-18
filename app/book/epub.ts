import { strToU8, zipSync, type Zippable } from "fflate";
import type { AstNode, Book } from "./content";
import { headingList, imageSource, renderManuscript, xml, type ParsedBook } from "./epub-content";
import { loadEpubImage } from "./epub-images";
import { bookLeaves } from "./structure";

export const epubType = "application/epub+zip";
const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const container = `${declaration}
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

const styles = `
body { line-height: 1.75; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.35; break-after: avoid; }
h1 { page-break-before: always; }
h1:first-child { page-break-before: auto; }
.cover { text-align: center; }
.cover h1 { margin-top: 20%; }
.matter, pre { white-space: pre-wrap; }
img { max-width: 100%; height: auto; }
figure { margin: 1em 0; text-align: center; page-break-inside: avoid; }
figcaption { font-size: 0.9em; }
blockquote, .callout { margin: 1em 0; padding: 0.5em 1em; border-left: 0.2em solid; }
.tip { border-color: #43846f; }
.warning { border-color: #b7472d; }
.summary { border-color: #4872a0; }
table { border-collapse: collapse; width: 100%; }
th, td { padding: 0.4em; border: 1px solid; }
nav ol { list-style: none; padding-left: 1em; }
`;

function xhtml(label: string, body: string) {
  return strToU8(`${declaration}
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko">
<head><title>${xml(label)}</title><link href="book.css" rel="stylesheet" type="text/css"/></head>
<body>${body}</body></html>`);
}

export function epubFilename(title: string) {
  const safe = title
    .replace(/[\x00-\x1f/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (
    (Array.from(safe)
      .slice(0, 60)
      .join("")
      .replace(/[. ]+$/, "") || "제목 미정") + ".epub"
  );
}

export class EpubError extends Error {}

export async function createEpub(book: Book, parsed: ParsedBook, loadImage = loadEpubImage) {
  if (parsed.error) throw new EpubError("원고 형식을 확인하고 다시 적용해 주세요.");
  const title = xml(book.title).trim() ? book.title.trim().replace(/\s+/g, " ") : "제목 미정";
  // OCF requires the first local file header to be mimetype, stored without compression.
  const files: Zippable = {
    mimetype: [strToU8(epubType), { level: 0 }],
    "META-INF/container.xml": strToU8(container),
    "EPUB/book.css": strToU8(styles),
  };
  const manifest = ['<item id="style" href="book.css" media-type="text/css"/>'];
  const spine: string[] = [];
  const leaves = bookLeaves(book, [{ label: "본문", excerpt: "" }]);
  const links = leaves.map(({ kind, label }) => {
    const nested = kind === "body" ? headingList(parsed.headings) : "";
    return `<li><a href="${kind}.xhtml">${xml(label)}</a>${nested}</li>`;
  });
  const images = new Map<string, string>();

  async function embed(src: string, label: string) {
    if (images.has(src)) return;
    try {
      const { type, bytes } = await loadImage(src);
      const id = `image-${images.size + 1}`;
      const path = `images/${id}.${type}`;
      const cover = src === book.cover ? ' properties="cover-image"' : "";
      manifest.push(`<item id="${id}" href="${path}" media-type="image/${type}"${cover}/>`);
      files["EPUB/" + path] = [bytes, { level: 0 }];
      images.set(src, path);
    } catch {
      throw new EpubError(
        `${label} 이미지를 담지 못했습니다. 주소와 접근 권한을 확인하거나 로컬 이미지로 바꿔 주세요.`,
      );
    }
  }

  function collect(node: AstNode, sources: Map<string, number>) {
    const src = imageSource(node);
    if (src !== undefined && !sources.has(src)) sources.set(src, node.position?.start.line ?? 1);
    for (const child of node.children ?? []) collect(child, sources);
  }

  function page(id: string, label: string, body: string) {
    const path = id + ".xhtml";
    files["EPUB/" + path] = xhtml(label, body);
    manifest.push(
      `<item id="${id}" href="${path}" media-type="application/xhtml+xml"${id === "nav" ? ' properties="nav"' : ""}/>`,
    );
    spine.push(`<itemref idref="${id}"/>`);
  }

  // Follow the reading order and image precedence of BookFace. The spine
  // belongs to the print jacket, and the editor's source notes stay private.
  const art = {
    frontCover: book.cover,
    frontFlap: book.frontFlapImage,
    backFlap: book.backFlapImage,
    backCover: book.backCover,
    publication: "",
  };
  const publication = [
    book.author && "지은이 · " + book.author,
    book.publisher && "펴낸곳 · " + book.publisher,
    book.year && "발행 연도 · " + book.year,
    "\n" + book.publicationInfo,
  ]
    .filter(Boolean)
    .join("\n");
  const matter = {
    frontFlap: [book.author, book.frontFlap],
    publication: [title, publication],
    backFlap: [book.publisher, book.backFlap],
    backCover: [title, book.backCoverText],
  };
  for (const { kind, label } of leaves) {
    if (kind === "body") {
      page("nav", "목차", `<nav epub:type="toc"><h1>목차</h1><ol>${links.join("")}</ol></nav>`);
      const sources = new Map<string, number>();
      collect(parsed.tree, sources);
      for (const [src, line] of sources) await embed(src, `본문 ${line}행`);
      page(kind, title, renderManuscript(parsed, images));
      continue;
    }
    const src = art[kind];
    if (src) await embed(src, label);
    const img = `<img src="${images.get(src)}" alt="${xml(title)} ${label}"/>`;
    if (kind === "frontCover") {
      const text = `<h1>${xml(book.title.trim()) || xml(title)}</h1>
<p>${xml(book.subtitle)}</p><p>${xml(book.author)}</p><p>${xml(book.publisher)} ${xml(book.year)}</p>`;
      page(
        kind,
        label,
        `<section epub:type="cover" class="cover matter">${src ? img : text}</section>`,
      );
    } else {
      const [heading, text] = matter[kind];
      page(
        kind,
        label,
        src ? img : `<h1>${xml(heading || label)}</h1><p class="matter">${xml(text)}</p>`,
      );
    }
  }

  const modified = new Date().toISOString().slice(0, 19) + "Z";
  const optional = (name: string, value: string) =>
    xml(value).trim() ? `<dc:${name}>${xml(value.trim())}</dc:${name}>` : "";
  const uuid = crypto.getRandomValues(new Uint8Array(16));
  uuid[6] = (uuid[6] & 15) | 64;
  uuid[8] = (uuid[8] & 63) | 128;
  const uid = Array.from(
    uuid,
    (byte, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + byte.toString(16).padStart(2, "0"),
  ).join("");
  files["EPUB/package.opf"] = strToU8(`${declaration}
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:identifier id="book-id">urn:uuid:${uid}</dc:identifier>
  <dc:title>${xml(title)}</dc:title>
  ${xml(book.subtitle).trim() ? `<dc:title id="subtitle">${xml(book.subtitle)}</dc:title><meta refines="#subtitle" property="title-type">subtitle</meta>` : ""}
  <dc:language>ko</dc:language>
  ${optional("creator", book.author)}
  ${optional("publisher", book.publisher)}
  ${/^\d{4}$/.test(book.year.trim()) ? optional("date", book.year) : ""}
  <meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>${manifest.join("\n")}</manifest>
<spine>${spine.join("")}</spine>
</package>`);
  return zipSync(files, { level: 6 });
}
