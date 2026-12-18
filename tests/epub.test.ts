import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { parseBook, type Book } from "../app/book/content";
import { createEpub, epubFilename, epubType } from "../app/book/epub";

const book: Book = {
  title: "한글\n책 & 기록",
  subtitle: "부제 <첫판>",
  author: "가 & 나",
  publisher: "출판사",
  year: "2026",
  publicationInfo: "판권\n둘째 줄",
  frontFlap: "지은이 소개",
  backFlap: "출판사 소개",
  backCoverText: "뒤표지",
  cover: "",
  frontFlapImage: "",
  spineImage: "",
  backFlapImage: "",
  backCover: "",
  spineText: "인쇄용 책등",
  source: "한 문장 📖",
  format: "md",
};

function open(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  return { files, read: (path: string) => strFromU8(files["EPUB/" + path]) };
}

test("EPUB 3 컨테이너, 한글 제목 표지, 출간 정보, 제목이 없는 본문과 재료 제외", async () => {
  const input = { ...book, sources: [{ body: "비공개 재료" }] };
  const bytes = await createEpub(input, parseBook(input.source, input.format));
  const { files, read } = open(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  assert.equal(view.getUint16(8, true), 0);
  assert.equal(view.getUint16(28, true), 0);
  assert.equal(strFromU8(bytes.slice(30, 58)), "mimetype" + epubType);
  assert.match(strFromU8(files["META-INF/container.xml"]), /full-path="EPUB\/package.opf"/);
  const opf = read("package.opf");
  assert.match(opf, /version="3.0"/);
  assert.match(opf, /properties="nav"/);
  assert.match(opf, /<dc:title>한글 책 &amp; 기록<\/dc:title>/);
  assert.match(opf, /부제 &lt;첫판&gt;/);
  assert.match(opf, /<dc:language>ko<\/dc:language>/);
  assert.match(opf, /<dc:creator>가 &amp; 나<\/dc:creator>/);
  assert.match(opf, /<dc:publisher>출판사<\/dc:publisher>/);
  assert.match(opf, /<dc:date>2026<\/dc:date>/);
  assert.match(opf, /dcterms:modified">[\d-]+T[\d:]+Z/);
  for (const [, href] of opf.matchAll(/href="([^"]+)"/g)) assert.ok(files["EPUB/" + href]);
  assert.deepEqual(
    [...opf.matchAll(/idref="(.*?)"/g)].map((m) => m[1]),
    ["frontCover", "frontFlap", "publication", "nav", "body", "backFlap", "backCover"],
  );
  assert.match(read("frontCover.xhtml"), /한글\n책 &amp; 기록/);
  assert.match(read("publication.xhtml"), /판권\n둘째 줄/);
  assert.match(read("nav.xhtml"), /href="body.xhtml">본문<\/a>/);
  assert.match(read("body.xhtml"), /한 문장 📖/);
  for (const file of Object.values(files))
    assert.doesNotMatch(strFromU8(file), /비공개 재료|인쇄용 책등/);
  assert.equal(epubFilename("한글\n책 / : 제목"), "한글 책 제목.epub");
  assert.equal(epubFilename(".."), "제목 미정.epub");
});

test("Markdown 제목 계층과 건너뛴 단계, 본문 박스, 표, 인용, 목록, 링크, 코드와 XML 이스케이프", async () => {
  const source = [
    "## 첫 제목",
    "#### 작은 제목",
    "## 다음 제목",
    "# 끝",
    "> [!WARNING] 주의\n>\n> **강조**",
    "> 인용",
    "| 한글 | 숫자 |\n| --- | --- |\n| 가 | 1 |",
    "3. 하나\n4. 둘",
    "[내부](#첫-제목) [외부][url] [위험](javascript:alert)",
    "[url]: https://example.org/?a=1&b=2",
    "`<script>` '따옴표' & \"기호\"\u0001",
  ].join("\n\n");
  const { read } = open(await createEpub({ ...book, source }, parseBook(source, "md")));
  const nav = read("nav.xhtml");
  assert.match(nav, /첫 제목<\/a><ol><li>.*작은 제목<\/a><\/li><\/ol><\/li><li>.*다음 제목/);
  const body = read("body.xhtml");
  for (const [, id] of nav.matchAll(/body.xhtml#(section-\d+)/g))
    assert.ok(body.includes(`id="${id}"`));
  assert.match(body, /<aside class="callout warning"><strong>주의<\/strong>.*<strong>강조/);
  assert.match(body, /<blockquote><p>인용/);
  assert.match(body, /<th>한글<\/th>.*<td>가<\/td>/);
  assert.match(body, /<ol start="3"><li>/);
  assert.match(body, /href="#section-1"/);
  assert.ok(body.includes('href="https://example.org/?a=1&amp;b=2"'));
  assert.match(body, /&lt;script&gt;.*&apos;따옴표&apos; &amp; &quot;기호&quot;/);
  assert.doesNotMatch(body, /javascript:|\u0001|<script>/);
});

test("MDX 한 줄 제목과 박스, 로컬 그림과 캡션, 업로드 표지 및 이미지 중복 제거", async () => {
  const cover =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const source = [
    "<Chapter>한 장</Chapter>",
    "<Section>한 절</Section>",
    '<Callout type="tip" title="팁">내용</Callout>',
    '<Figure src="/book-window.svg" alt="그림 &amp; 설명" caption="햇살" />',
    "![다시](/book-window.svg)",
    `![표지](${cover})`,
  ].join("\n\n");
  const input = { ...book, cover, source, format: "mdx" };
  const requests: string[] = [];
  const png = Uint8Array.from(Buffer.from(cover.split(",")[1], "base64"));
  const { files, read } = open(
    await createEpub(input, parseBook(source), async (src) => {
      requests.push(src);
      return { type: "png", bytes: png };
    }),
  );
  assert.deepEqual(requests, [cover, "/book-window.svg"]);
  assert.deepEqual(files["EPUB/images/image-1.png"], png);
  assert.match(
    read("package.opf"),
    /image-1.png" media-type="image\/png" properties="cover-image"/,
  );
  assert.match(read("frontCover.xhtml"), /src="images\/image-1.png"/);
  assert.match(read("nav.xhtml"), /한 장<\/a><ol><li>.*한 절/);
  const body = read("body.xhtml");
  assert.doesNotMatch(body, /<p><(h1|h2|aside|figure)|book-window|data:image/);
  assert.match(body, /<aside class="callout tip">.*내용/);
  assert.match(body, /alt="그림 &amp; 설명".*<figcaption>햇살/);
  assert.equal(body.match(/images\/image-2.png/g)?.length, 2);
});

test("잘못된 MDX, 외부 이미지 실패와 잘못된 표지는 누락 없이 중단하고 주소는 노출하지 않는다", async () => {
  await assert.rejects(createEpub(book, parseBook("{bad}")), /원고 형식/);
  const source = "본문\n\n![외부](https://example.org/image.png?private=1)";
  await assert.rejects(
    createEpub({ ...book, source }, parseBook(source), async (src) => {
      throw new Error(src);
    }),
    (error: Error) => error.message.includes("본문 3행") && !error.message.includes("private"),
  );
  await assert.rejects(
    createEpub({ ...book, cover: "javascript:bad" }, parseBook(book.source)),
    /앞표지/,
  );
});
