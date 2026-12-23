import { strToU8, zipSync, type Zippable } from "fflate";
import type { AstNode, Book } from "./content";
import { headingList, imageSource, renderManuscript, xml, type ParsedBook } from "./epub-content";
import { loadEpubImage } from "./epub-images";
import { bookLeaves } from "./structure";
import { epubStyle } from "./epub-style";
import type { Settings } from "./typography";

export const epubType = "application/epub+zip";
const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const container = `${declaration}
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;

function xhtml(label: string, body: string, className: string) {
  // Keep the inset inside the reader's own page box, even when it resets body margins.
  const content =
    className === "cover" || className === "image-page"
      ? body
      : `<div class="page-inset">${body}</div>`;
  return strToU8(`${declaration}
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ko" xml:lang="ko">
<head><title>${xml(label)}</title><link href="book.css" rel="stylesheet" type="text/css"/></head>
<body class="${className}">${content}</body></html>`);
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

// Keep the licence with the two unmodified files. A static host can return
// its HTML fallback with status 200, so verify the responses before packing.
async function cafe24Assets(fetchAsset: typeof fetch) {
  const signal = AbortSignal.timeout(8000);
  const read = async (path: string) => {
    const response = await fetchAsset("/fonts/" + path, { mode: "same-origin", signal });
    if (!response.ok) throw new Error();
    return response;
  };
  const face = async (name: string, weight: number) => {
    const buffer = await (await read(name)).arrayBuffer();
    const view = new DataView(buffer);
    // WOFF header: signature and total length in big-endian order.
    if (buffer.byteLength < 44 || view.getUint32(0) !== 0x774f4646 || view.getUint32(8) !== buffer.byteLength)
      throw new Error();
    return { path: "fonts/" + name, weight, bytes: new Uint8Array(buffer) };
  };
  const [license, regular, bold] = await Promise.all([
    read("OFL.txt").then(response => response.text()),
    face("Cafe24PROSlimFit.woff", 400),
    face("Cafe24PROSlimMax.woff", 700),
  ]);
  if (!/copyright/i.test(license) || !/SIL OPEN FONT LICENSE/i.test(license) || license.includes("*/"))
    throw new Error();
  return { license, faces: [regular, bold] };
}

export async function createEpub(
  book: Book,
  parsed: ParsedBook,
  settings: Settings,
  loadImage = loadEpubImage,
  fetchAsset: typeof fetch | undefined = typeof window === "undefined" ? undefined : fetch,
) {
  if (parsed.error) throw new EpubError("원고 형식을 확인하고 다시 적용해 주세요.");
  const title = xml(book.title).trim() ? book.title.trim().replace(/\s+/g, " ") : "제목 미정";
  const { css, art, embedCafe24 } = epubStyle(settings);
  // OCF requires the first local file header to be mimetype, stored without compression.
  const files: Zippable = {
    mimetype: [strToU8(epubType), { level: 0 }],
    "META-INF/container.xml": strToU8(container),
  };
  const manifest = ['<item id="style" href="book.css" media-type="text/css"/>'];
  // If a font or its licence is unavailable, keep the reader's local fallbacks.
  const assets = embedCafe24 && fetchAsset ? await cafe24Assets(fetchAsset).catch(() => null) : null;
  let fontCss = "";
  if (assets) {
    fontCss = `/*\n${assets.license}\n*/\n`;
    for (const { path, weight, bytes } of assets.faces) {
      files["EPUB/" + path] = [bytes, { level: 0 }];
      manifest.push(`<item id="cafe24-${weight}" href="${path}" media-type="font/woff"/>`);
      fontCss += `@font-face { font-family: "Cafe24 PRO Slim"; font-weight: ${weight}; font-style: normal; src: url("${path}") format("woff"); }\n`;
    }
  }
  files["EPUB/book.css"] = strToU8(fontCss + css);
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

  function page(id: string, label: string, body: string, className = id) {
    const path = id + ".xhtml";
    files["EPUB/" + path] = xhtml(label, body, className);
    manifest.push(
      `<item id="${id}" href="${path}" media-type="application/xhtml+xml"${id === "nav" ? ' properties="nav"' : ""}/>`,
    );
    spine.push(`<itemref idref="${id}"/>`);
  }

  // Follow the reading order and image precedence of BookFace. The spine
  // belongs to the print jacket, and the editor's source notes stay private.
  const jacketImages = {
    frontCover: book.cover,
    frontFlap: book.frontFlapImage,
    backFlap: book.backFlapImage,
    backCover: book.backCover,
    publication: "",
  };
  const matter = {
    frontFlap: [book.author, book.frontFlap],
    backFlap: [book.publisher, book.backFlap],
    backCover: [book.title, book.backCoverText],
  };
  for (const { kind, label } of leaves) {
    if (kind === "body") {
      page("nav", "목차", `<nav epub:type="toc"><h1>목차</h1><ol>${links.join("")}</ol></nav>`);
      const sources = new Map<string, number>();
      collect(parsed.tree, sources);
      for (const [src, line] of sources) await embed(src, `본문 ${line}행`);
      page(kind, title, renderManuscript(parsed, images), "prose");
      continue;
    }
    const src = jacketImages[kind];
    if (src) {
      await embed(src, label);
      const img = `<img src="${images.get(src)}" alt="${xml(title)} ${label}"/>`;
      page(
        kind,
        label,
        kind === "frontCover" ? `<section epub:type="cover">${img}</section>` : img,
        "image-page",
      );
    } else if (kind === "frontCover") {
      files["EPUB/images/cover-art.svg"] = strToU8(art);
      manifest.push(
        '<item id="cover-art" href="images/cover-art.svg" media-type="image/svg+xml"/>',
      );
      page(
        kind,
        label,
        `<section epub:type="cover">
<div class="cover-top"><span>${xml(book.publisher)}</span><span>${xml(book.year)}</span></div>
<h1>${xml(book.title.trim()) || xml(title)}</h1>
${book.subtitle ? `<p class="subtitle">${xml(book.subtitle)}</p>` : ""}
<img class="cover-art" src="images/cover-art.svg" alt=""/>
<div class="cover-bottom"><span>${book.author.trim() ? xml(book.author) + " 지음" : ""}</span>
<span>한 권의 책,<br/>하나의 작은 세계.</span></div>
</section>`,
        "cover",
      );
    } else if (kind === "publication") {
      const fields = [
        ["지은이", book.author],
        ["펴낸곳", book.publisher],
        ["발행 연도", book.year],
      ]
        .filter(([, value]) => value.trim())
        .map(([key, value]) => `<dt>${key}</dt><dd>${xml(value)}</dd>`)
        .join("");
      page(
        kind,
        label,
        `<div class="publication">
<h1>${xml(book.title.trim()) || xml(title)}</h1>
${fields ? `<dl>${fields}</dl>` : ""}
<p class="matter-text">${xml(book.publicationInfo)}</p></div>`,
        "matter",
      );
    } else {
      const [heading, text] = matter[kind];
      const back = kind === "backCover";
      const signature = back ? book.publisher : title;
      page(
        kind,
        label,
        `<h1>${xml(heading || label)}</h1>
<p class="matter-text">${xml(text)}</p>
${signature ? `<p class="signature">${xml(signature)}</p>` : ""}`,
        back ? "matter back-cover" : "matter",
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
