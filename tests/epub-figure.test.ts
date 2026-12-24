import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { parseBook, type Book } from "../app/book/content";
import { createEpub } from "../app/book/epub";
import { InlineDraft } from "../app/book/inline-source";
import { defaults } from "../app/book/typography";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const bytes = Uint8Array.from(Buffer.from(png.split(",")[1], "base64"));

async function exportFigures(source: string, format: "md" | "mdx") {
  const book: Book = {
    title: "그림책",
    subtitle: "",
    author: "",
    publisher: "",
    year: "",
    cover: "",
    frontFlap: "",
    frontFlapImage: "",
    publicationInfo: "",
    spineText: "",
    spineImage: "",
    backFlap: "",
    backFlapImage: "",
    backCoverText: "",
    backCover: "",
    source,
    format,
  };
  const parsed = parseBook(source, format);
  assert.equal(parsed.error, "");
  const requests: string[] = [];
  const files = unzipSync(
    await createEpub(book, parsed, defaults, async (src) => {
      requests.push(src);
      return { type: "png", bytes };
    }),
  );
  return {
    body: strFromU8(files["EPUB/body.xhtml"]),
    css: strFromU8(files["EPUB/book.css"]),
    files,
    requests,
  };
}

for (const format of ["md", "mdx"] as const) {
  test(`${format} 편집 그림의 폭과 설명을 보존하고 같은 업로드는 한 번만 내장한다`, async () => {
    let draft = new InlineDraft("앞\n\n뒤", format);
    const widths = [25, 75, 100];
    for (const [index, width] of widths.entries()) {
      draft = draft.change({
        type: "figure",
        index: index + 1,
        figure: { src: png, alt: '창가 & "꽃"', caption: "그림 <하나> & 둘", width },
      });
    }
    const { body, css, files, requests } = await exportFigures(draft.source, format);
    assert.match(body, /<p>앞<\/p><figure.*<\/figure><p>뒤<\/p>/);
    assert.deepEqual(requests, [png]);
    assert.deepEqual(files["EPUB/images/image-1.png"], bytes);
    assert.doesNotMatch(body, /data:image|\[폭 |<p><figure|undefined/);
    const figures = body.match(/<figure\b.*?<\/figure>/g) ?? [];
    assert.equal(figures.length, 3);
    for (const [index, width] of widths.entries()) {
      assert.ok(
        figures[index].includes(`src="images/image-1.png" alt="창가 &amp; &quot;꽃&quot;"`),
      );
      assert.ok(figures[index].includes(`<figcaption>그림 &lt;하나&gt; &amp; 둘</figcaption>`));
      assert.ok(
        figures[index].startsWith(
          width === 100 ? "<figure>" : `<figure style="width: ${width}%;">`,
        ),
      );
    }
    assert.match(css, /figure \{ margin: 1.4em auto;/);
    assert.match(css, /figure img \{[^}]*margin: 0 auto;/);
  });
}

test("일반 Markdown 이미지의 문단, 제목, 링크와 참조 형식을 그대로 유지한다", async () => {
  const source = [
    '![꽃](/flower.png "사진 제목")',
    "앞 [![꽃][photo]](https://example.org) 뒤",
    '[photo]: /flower.png "참조 제목"',
  ].join("\n\n");
  const { body, requests } = await exportFigures(source, "md");
  assert.deepEqual(requests, ["/flower.png"]);
  assert.match(body, /<p><img [^>]*alt="꽃" title="사진 제목" \/><\/p>/);
  assert.match(body, /<p>앞 <a [^>]+><img [^>]*title="참조 제목" \/><\/a> 뒤<\/p>/);
  assert.doesNotMatch(body, /<figure|<figcaption/);
});

test("외부 원고의 잘못된 폭은 CSS에 넣지 않고 캡션이 없으면 그림만 표시한다", async () => {
  const source = '<Figure src="/flower.png" alt="꽃" width="10%; color: red" />';
  const { body } = await exportFigures(source, "mdx");
  assert.match(body, /<figure><img [^>]*alt="꽃" \/><\/figure>/);
  assert.doesNotMatch(body, /color: red|figcaption/);
});
