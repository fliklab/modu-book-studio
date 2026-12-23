import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { defaults, mmToPx, ptToPx, validSettings } from "../app/book/typography";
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
  const bytes = await createEpub(input, parseBook(input.source, input.format), defaults);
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
  const { read } = open(await createEpub({ ...book, source }, parseBook(source, "md"), defaults));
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
    await createEpub(input, parseBook(source), defaults, async (src) => {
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
  assert.equal(files["EPUB/images/cover-art.svg"], undefined);
  assert.match(read("frontCover.xhtml"), /class="image-page"/);
  assert.match(read("frontCover.xhtml"), /src="images\/image-1.png"/);
  assert.match(read("nav.xhtml"), /한 장<\/a><ol><li>.*한 절/);
  const body = read("body.xhtml");
  assert.doesNotMatch(body, /<p><(h1|h2|aside|figure)|book-window|data:image/);
  assert.match(body, /<aside class="callout tip">.*내용/);
  assert.match(body, /alt="그림 &amp; 설명".*<figcaption>햇살/);
  assert.equal(body.match(/images\/image-2.png/g)?.length, 2);
});

test("리더가 삽화 폭을 줄여도 그림과 캡션이 함께 가운데 정렬된다", async () => {
  const { read } = open(await createEpub(book, parseBook(book.source), defaults));
  const css = read("book.css");
  assert.match(css, /figure \{[^}]*text-align: center;/);
  assert.match(css, /figure img \{[^}]*margin: 0 auto;/);
  assert.match(css, /figcaption \{[^}]*text-align: center;/);
});

test("잘못된 MDX, 외부 이미지 실패와 잘못된 표지는 누락 없이 중단하고 주소는 노출하지 않는다", async () => {
  await assert.rejects(createEpub(book, parseBook("{bad}"), defaults), /원고 형식/);
  const source = "본문\n\n![외부](https://example.org/image.png?private=1)";
  await assert.rejects(
    createEpub({ ...book, source }, parseBook(source), defaults, async (src) => {
      throw new Error(src);
    }),
    (error: Error) => error.message.includes("본문 3행") && !error.message.includes("private"),
  );
  await assert.rejects(
    createEpub({ ...book, cover: "javascript:bad" }, parseBook(book.source), defaults),
    /앞표지/,
  );
});

test("같은 원고에 적용한 판형·여백·서체·크기·줄간격·종이색·챕터 설정이 EPUB에 반영된다", async () => {
  const source = "# 첫 장\n\n한 문장\n\n# 다음 장";
  const input = { ...book, source };
  const parsed = parseBook(source, input.format);
  const first = open(
    await createEpub(input, parsed, {
      ...defaults,
      size: "a5",
      margin: mmToPx(18),
      fontSize: ptToPx(11),
      lineHeight: 1.75,
      font: "myeongjo",
      theme: "cream",
      chapterBreak: true,
    }),
  );
  const second = open(
    await createEpub(input, parsed, {
      ...defaults,
      size: "square",
      margin: mmToPx(18),
      fontSize: ptToPx(14),
      lineHeight: 2.1,
      font: "kopubDotum",
      theme: "night",
      chapterBreak: false,
      accent: "#94cda7",
    }),
  );
  const light = first.read("book.css");
  const dark = second.read("book.css");
  assert.equal(first.read("body.xhtml"), second.read("body.xhtml"));
  assert.match(first.read("body.xhtml"), /<body class="prose"><div class="page-inset"><h1/);
  assert.match(light, /padding: 4.29% 6.08%;/);
  assert.match(dark, /padding: 5% 5%;/);
  assert.match(light, /font-family: "Nanum Myeongjo"/);
  assert.match(light, /font-size: 100%;\s+line-height: 1.75;/);
  assert.match(light, /background-color: #fcf8ed;\s+color: #34362f;/);
  assert.ok(light.includes(".prose > .page-inset > * + h1 { page-break-before: always; break-before: page; }"));
  assert.match(
    light,
    /@media screen \{\s+\.prose\[style\*="column-width"\] > \.page-inset > \* \+ h1 \{ break-before: column; \}/,
  );
  assert.match(dark, /font-family: "KoPubWorldDotum"/);
  assert.match(dark, /font-size: 127.27%;\s+line-height: 2.1;/);
  assert.match(dark, /background-color: #343631;\s+color: #e7e4da;/);
  assert.match(dark, /a \{ color: #94cda7;/);
  assert.doesNotMatch(dark, /break-before/);
  for (const css of [light, dark]) {
    assert.doesNotMatch(
      css,
      /!important|position:|overflow: hidden|@page|color-mix|var\(|\d(?:px|mm|pt)\b/,
    );
    assert.match(css, /white-space: pre-wrap/);
    assert.match(css, /table-layout: fixed/);
    assert.match(css, /overflow-wrap: anywhere/);
    assert.match(css, /@media \(max-width: 30em\)/);
  }
});

test("기기 서체는 실명과 대체 서체를 쓰고 카페24를 선택하지 않으면 파일을 요청하지 않는다", async () => {
  const names = {
    kopubBatang: /KoPubWorldBatang.*KoPubWorld바탕체 Medium.*Nanum Myeongjo.*serif;/,
    kopubDotum: /KoPubWorldDotum.*KoPubWorld돋움체 Medium.*Noto Sans KR.*sans-serif;/,
    maruBuri: /MaruBuri.*마루 부리.*serif;/,
    nanumGothic: /NanumGothic.*나눔고딕.*sans-serif;/,
    myeongjo: /Nanum Myeongjo.*serif;/,
    notoSerif: /Noto Serif KR.*serif;/,
    notoSans: /Noto Sans KR.*sans-serif;/,
    serif: /Gowun Batang.*serif;/,
    sans: /Pretendard.*sans-serif;/,
  };
  const requests: string[] = [];
  for (const [font, expected] of Object.entries(names)) {
    const { files, read } = open(
      await createEpub(book, parseBook(book.source), { ...defaults, font, titleFont: font }, undefined,
        async path => {
          requests.push(String(path));
          return new Response(null, { status: 404 });
        }),
    );
    const css = read("book.css");
    assert.match(css.split("}")[0], expected);
    assert.match(css.split("h1, h2, h3, h4, h5, h6 {")[1].split("}")[0], expected);
    assert.match(css.split(".cover h1, .subtitle {")[1].split("}")[0], expected);
    assert.doesNotMatch(css, /@font-face|One Page KoPub|@import|url\(/i);
    assert.ok(!Object.keys(files).some((name) => /\.(woff2?|ttf|otf)$/i.test(name)));
  }
  assert.deepEqual(requests, []);
});

test("제목과 본문 서체를 따로 적용하고 카페24 원본 두 굵기와 라이선스를 한 번씩 포함한다", async () => {
  const source = "# 첫 장\n\n본문\n\n## 소제목";
  const parsed = parseBook(source, book.format);
  const license = readFileSync("public/fonts/OFL.txt", "utf8");
  for (const [titleFont, font] of [
    ["cafe24ProSlim", "myeongjo"],
    ["notoSerif", "cafe24ProSlim"],
    ["cafe24ProSlim", "cafe24ProSlim"],
  ]) {
    const requests: string[] = [];
    const { files, read } = open(await createEpub(
      { ...book, source }, parsed, { ...defaults, titleFont, font }, undefined, async path => {
        requests.push(String(path));
        return new Response(readFileSync("public" + path));
      },
    ));
    const css = read("book.css");
    const opf = read("package.opf");
    assert.equal(requests.length, 3);
    assert.equal(css.split(license).length, 2);
    assert.equal(css.match(/@font-face/g)?.length, 2);
    assert.equal(opf.match(/media-type="font\/woff"/g)?.length, 2);
    for (const [name, weight] of [["Fit", 400], ["Max", 700]]) {
      const path = `fonts/Cafe24PROSlim${name}.woff`;
      assert.deepEqual(files["EPUB/" + path], new Uint8Array(readFileSync("public/" + path)));
      assert.ok(opf.includes(`href="${path}" media-type="font/woff"`));
      assert.ok(css.includes(`font-weight: ${weight}; font-style: normal; src: url("${path}") format("woff");`));
    }
    const heading = titleFont === "cafe24ProSlim" ? "Cafe24 PRO Slim" : "Noto Serif KR";
    const body = font === "cafe24ProSlim" ? "Cafe24 PRO Slim" : "Nanum Myeongjo";
    assert.ok(css.includes(`body {\n  margin: 0;\n  font-family: "${body}"`));
    assert.ok(css.includes(`h1, h2, h3, h4, h5, h6 {\n  font-family: "${heading}"`));
    assert.ok(css.includes(`.cover h1, .subtitle { font-family: "${heading}"`));
    assert.match(css, /h1, h2, h3, h4, h5, h6 \{[^}]*font-weight: 700;/);
    assert.match(css, /\.subtitle \{ font-weight: 400;/);
  }
});

test("이전 설정과 글꼴·라이선스 로드 실패에도 누락된 파일 참조 없이 EPUB을 생성한다", async () => {
  const { titleFont: _old, ...legacy } = defaults;
  const parsed = parseBook(book.source);
  for (const failed of ["OFL.txt", "Cafe24PROSlimFit.woff", "Cafe24PROSlimMax.woff"]) {
    const { files, read } = open(await createEpub(book, parsed, validSettings(legacy), undefined,
      async path => {
        if (String(path).endsWith(failed)) {
          if (failed === "OFL.txt") throw new Error("offline");
          return new Response("<html>missing</html>", { status: failed.includes("Max") ? 404 : 200 });
        }
        return new Response(readFileSync("public" + path));
      },
    ));
    assert.match(read("book.css"), /font-family: "Cafe24 PRO Slim", .*sans-serif;/);
    assert.doesNotMatch(read("book.css"), /@font-face|url\(/);
    assert.doesNotMatch(read("package.opf"), /font\/woff/);
    assert.ok(!Object.keys(files).some(name => name.startsWith("EPUB/fonts/")));
  }
});

test("표지 그래픽·날개·출간정보는 특수문자를 보존하고 텍스트로 읽힌다", async () => {
  const input = {
    ...book,
    author: "저자 & <글>",
    publisher: '출판사 "이름"',
    frontFlap: "소개 & <태그>",
    backCoverText: "한 줄\n<끝>",
  };
  const { read } = open(
    await createEpub(input, parseBook(book.source), {
      ...defaults,
      accent: "#305a94",
    }),
  );
  assert.match(read("package.opf"), /href="images\/cover-art.svg" media-type="image\/svg\+xml"/);
  assert.match(read("images/cover-art.svg"), /fill="#305a94"/);
  assert.equal(read("images/cover-art.svg").match(/<path /g)?.length, 5);
  assert.match(read("frontCover.xhtml"), /<h1>한글\n책 &amp; 기록<\/h1>/);
  assert.match(read("frontCover.xhtml"), /저자 &amp; &lt;글&gt; 지음/);
  assert.match(read("frontFlap.xhtml"), /소개 &amp; &lt;태그&gt;/);
  assert.match(read("publication.xhtml"), /<dt>펴낸곳<\/dt><dd>출판사 &quot;이름&quot;<\/dd>/);
  assert.match(read("backFlap.xhtml"), /class="signature">한글 책 &amp; 기록/);
  assert.match(read("backCover.xhtml"), /한 줄\n&lt;끝&gt;/);
  assert.match(read("backCover.xhtml"), /class="signature">출판사 &quot;이름&quot;/);
});

test("외부 설정값을 검증하고 큰 글자와 넓은 여백, 낮은 색 대비를 보정한다", async () => {
  const unsafe = JSON.parse(
    '{"font":"__proto__","theme":"night;evil","accent":"#123456;evil","size":"constructor","lineHeight":"evil","chapterBreak":"evil"}',
  );
  assert.equal(validSettings({ accent: ["#010203"] }).accent, defaults.accent);
  assert.equal(validSettings({ accent: { toString: null } }).accent, defaults.accent);
  const parsed = parseBook(book.source);
  const sanitized = open(await createEpub(book, parsed, unsafe));
  assert.doesNotMatch(sanitized.read("book.css"), /evil|__proto__|constructor|NaN|undefined/);
  assert.doesNotMatch(sanitized.read("images/cover-art.svg"), /evil/);
  for (const [theme, accent] of [
    ["white", "#ffffff"],
    ["night", "#000000"],
  ]) {
    const { read } = open(
      await createEpub(book, parsed, {
        ...defaults,
        theme,
        accent,
        size: "pocket",
        margin: 10000,
        fontSize: 10000,
        lineHeight: 10,
      }),
    );
    const css = read("book.css");
    assert.match(css, /padding: 10.14% 14.29%;/);
    assert.match(css, /padding: 5.07% 7.14%;/);
    assert.match(css, /font-size: 181.82%;\s+line-height: 2.4;/);
    assert.ok(css.includes("border-left: 0.14em solid " + accent));
    assert.notEqual(css.match(/^a \{ color: (#[a-f0-9]+);/m)![1], accent);
    assert.ok(css.includes(".back-cover { background-color: " + accent));
    for (const [kind, day, night] of [
      ["tip", "#237356", "#87d9b9"],
      ["warning", "#ad4d1a", "#ffbc86"],
      ["summary", "#435eaa", "#afc2ff"],
    ]) {
      const rule = css.split(".callout." + kind + " {")[1].split("}")[0];
      assert.ok(rule.includes(theme === "night" ? night : day));
    }
  }
});

test("리더가 body 여백을 없애도 판형 내 여백 차이가 남고 작은 화면에서는 줄어든다", async () => {
  const parsed = parseBook(book.source);
  for (const mm of [8, 18, 30]) {
    const { read } = open(
      await createEpub(book, parsed, {
        ...defaults,
        size: "a5",
        margin: mmToPx(mm),
      }),
    );
    assert.match(read("body.xhtml"), /<div class="page-inset"><p>한 문장 📖<\/p><\/div>/);
    assert.doesNotMatch(read("frontCover.xhtml"), /page-inset/);
    const css = read("book.css");
    assert.match(css, /body \{\s+margin: 0;/);
    const sides = [...css.matchAll(/\.page-inset \{ padding: [\d.]+% ([\d.]+)%;/g)].map((m) =>
      Number(m[1]),
    );
    assert.deepEqual(
      sides,
      [50, 25].map((factor) => Number(((factor * mm) / 148).toFixed(2))),
    );
    assert.match(css, /@media \(max-width: 30em\) \{\s+\.page-inset \{ padding:/);
  }
});
