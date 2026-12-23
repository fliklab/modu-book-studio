import { displayNumber, fonts, ptToPx, sizes, validSettings, type Settings } from "./typography";

// Use device names and fallbacks in the reader, not the studio's private aliases.
const families: Record<keyof typeof fonts, string> = {
  cafe24ProSlim: fonts.cafe24ProSlim.value,
  kopubBatang:
    '"KoPubWorldBatang", "KoPub World Batang", "KoPubWorld바탕체", "KoPubWorldBatang Medium", "KoPubWorldBatangMedium", "KoPubWorld바탕체 Medium", "Nanum Myeongjo", Georgia, serif',
  kopubDotum:
    '"KoPubWorldDotum", "KoPub World Dotum", "KoPubWorld돋움체", "KoPubWorldDotum Medium", "KoPubWorldDotumMedium", "KoPubWorld돋움체 Medium", "Noto Sans KR", Arial, sans-serif',
  maruBuri: fonts.maruBuri.value,
  nanumGothic: fonts.nanumGothic.value,
  myeongjo: '"Nanum Myeongjo", "NanumMyeongjo", "나눔명조", Georgia, serif',
  notoSerif: '"Noto Serif KR", "Noto Serif CJK KR", "Source Han Serif K", Georgia, serif',
  notoSans: '"Noto Sans KR", "Noto Sans CJK KR", "Source Han Sans K", Arial, sans-serif',
  serif: '"Gowun Batang", "GowunBatang", "고운바탕", Georgia, serif',
  sans: fonts.sans.value,
};

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

// Resolve the preview's color-mix in advance for readers with older CSS engines.
function mix(base: string, tint: string, amount: number) {
  const target = rgb(tint);
  return (
    "#" +
    rgb(base)
      .map((v, i) =>
        Math.round(v + (target[i] - v) * amount)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((n) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function readable(text: string, background: string) {
  const bg = luminance(background);
  const target = bg > 0.179 ? "#000000" : "#ffffff";
  for (let i = 0; i < 100; i++) {
    const candidate = mix(text, target, i / 100);
    const fg = luminance(candidate);
    if ((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5) return candidate;
  }
  return target;
}

// The same five curved panels as BookFace. The title stays selectable XHTML.
function coverArt(accent: string) {
  const panels = [0.95, 0.8, 0.65, 0.5, 0.35].map(
    (opacity, i) =>
      `<path transform="translate(${i * 96} ${i * 12})" opacity="${opacity}" d="M0 286 A87 286 0 0 1 87 0 V286 Z"/>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-22 0 516 362" width="516" height="362">
<g transform="rotate(-9 235 143)" fill="${accent}">${panels.join("")}</g></svg>`;
}

export function epubStyle(input: Settings) {
  const settings = validSettings(input);
  const { accent, theme, fontSize, margin, lineHeight, chapterBreak } = settings;
  const font = families[settings.font as keyof typeof families];
  const titleFont = families[settings.titleFont as keyof typeof families];
  const embedCafe24 = settings.font === "cafe24ProSlim" || settings.titleFont === "cafe24ProSlim";
  const size = sizes[settings.size as keyof typeof sizes];
  // 11pt is the editor's standard body size. Keep the reader's base size adjustable.
  const scale = displayNumber((100 * fontSize) / ptToPx(11));
  // Readers add their own gutters. Use half the paper ratio, a quarter on narrow screens.
  const inset = (fraction: number) => {
    const ratio = (dimension: number) => displayNumber((100 * fraction * margin) / dimension);
    return `${ratio(size.height)}% ${ratio(size.width)}%`;
  };
  const night = theme === "night";
  const paper = night ? "#343631" : theme === "white" ? "#ffffff" : "#fcf8ed";
  const ink = night ? "#e7e4da" : "#34362f";
  const line = night ? "#494b45" : "#d9d7ce";
  const muted = readable(night ? "#b0b0a5" : "#88877e", paper);
  const emphasis = readable(accent, paper);
  const box = mix(paper, accent, 0.07);
  const callouts = night
    ? { tip: "#87d9b9", warning: "#ffbc86", summary: "#afc2ff" }
    : { tip: "#237356", warning: "#ad4d1a", summary: "#435eaa" };
  const variants = Object.entries(callouts).map(([kind, color]) => {
    const background = mix(paper, color, 0.08);
    return `.callout.${kind} { background-color: ${background}; border-left: 0.2em solid ${color}; }
.callout.${kind} > strong { color: ${readable(color, background)}; font-size: 1em; }`;
  });

  // epub.js paginates by setting an inline column width on the body.
  const chapterRules = chapterBreak ? `
.prose > .page-inset > * + h1 { page-break-before: always; break-before: page; }
@media screen {
  .prose[style*="column-width"] > .page-inset > * + h1 { break-before: column; }
}` : "";
  const css = `
body {
  margin: 0;
  font-family: ${font};
  font-size: ${scale}%;
  line-height: ${displayNumber(lineHeight)};
  background-color: ${paper};
  color: ${ink};
  word-wrap: break-word;
  overflow-wrap: anywhere;
}
h1, h2, h3, h4, h5, h6 {
  font-family: ${titleFont};
  text-align: left;
  word-break: keep-all;
  line-height: 1.45;
  letter-spacing: -0.04em;
  font-weight: 700;
  page-break-after: avoid;
  break-after: avoid;
}
h1 { font-size: 2em; margin: 0 0 1.05em; padding-top: 1em; }
h2 { font-size: 1.3em; margin: 1.7em 0 0.85em; }
h3 { font-size: 1.15em; margin: 1.5em 0 0.8em; }
h4, h5, h6 { font-size: 1em; margin: 1em 0 0.6em; }
.page-inset { padding: ${inset(0.5)}; }
.prose > .page-inset > :first-child { margin-top: 0; }
${chapterRules}
p { margin: 0 0 1em; orphans: 3; widows: 3; }
a { color: ${emphasis}; text-decoration: underline; }
blockquote {
  margin: 1.5em 0; padding-left: 1em;
  border-left: 0.14em solid ${accent}; color: ${emphasis}; font-style: normal;
}
blockquote, aside.callout, figure { page-break-inside: avoid; break-inside: avoid; }
blockquote p:last-child, .callout p:last-child { margin-bottom: 0; }
.callout { background-color: ${box}; color: ${ink}; font-size: 0.9em; }
aside.callout { margin: 1.4em 0; padding: 1em 1.15em; }
.callout > strong {
  color: ${readable(accent, box)}; font-family: ${families.sans}; font-size: 0.9em;
}
aside.callout > strong { display: block; margin-bottom: 0.65em; }
${variants.join("\n")}
.callout a { color: inherit; }
img { display: block; max-width: 100%; height: auto; margin: 1em auto; }
figure { margin: 1.4em auto; text-align: center; }
figure img { width: 100%; margin: 0 auto; }
figcaption {
  font-family: ${families.sans}; color: ${muted}; font-size: 0.8em;
  line-height: 1.7; text-align: center; margin-top: 0.7em;
}
ul, ol { padding-left: 1.5em; margin: 1em 0; }
ul { list-style-type: disc; }
ol { list-style-type: decimal; }
li { padding-left: 0.15em; margin: 0.4em 0; }
nav ol { list-style-type: none; padding-left: 0; }
nav ol ol { padding-left: 5%; margin: 0; }
nav a { text-decoration: none; }
nav > ol > li > a { font-weight: bold; }
pre {
  font-size: 0.85em; padding: 1em; margin: 1em 0; white-space: pre-wrap;
  background-color: ${mix(paper, ink, 0.06)}; color: ${ink};
}
code { font-family: monospace; font-size: 0.85em; }
pre code { font-size: 1em; white-space: pre-wrap; }
table { width: 100%; table-layout: fixed; font-size: 0.85em; border-collapse: collapse; margin: 1em 0; }
th, td { border: 0.075em solid ${line}; padding: 0.5em; text-align: left; overflow-wrap: anywhere; }
hr { border: 0; border-top: 0.075em solid ${line}; margin: 1.6em 0; }

.cover > section { padding: 8%; }
.cover { font-family: ${families.sans}; font-size: 100%; }
.cover h1, .subtitle { font-family: ${titleFont}; white-space: pre-line; word-break: keep-all; }
.cover h1 { font-size: 3.2em; line-height: 1.35; margin: 11% 0 0; padding: 0; }
.subtitle { font-weight: 400; margin: 1.35em 0 0; line-height: 1.7; }
.cover-art { width: 100%; margin: 8% auto; }
.cover-top, .cover-bottom { display: table; table-layout: fixed; width: 100%; font-size: 0.85em; line-height: 1.8; }
.cover-top { letter-spacing: 0.08em; }
.cover-top span, .cover-bottom span { display: table-cell; vertical-align: bottom; }
.cover-top span + span, .cover-bottom span + span { text-align: right; }
.cover-bottom span + span { font-size: 0.85em; }
.image-page img { width: 100%; margin: 0 auto; }
.matter h1 { font-size: 1.7em; line-height: 1.5; margin: 0.7em 0 1.4em; padding: 0; white-space: pre-line; }
.matter-text { clear: both; white-space: pre-wrap; }
.signature { margin-top: 4em; font-family: ${families.sans}; font-size: 0.8em; color: ${muted}; }
.publication { padding-top: 10%; font-family: ${families.sans}; font-size: 0.85em; line-height: 1.9; }
dl { margin: 0 0 2.5em; }
dt { float: left; clear: left; width: 32%; color: ${muted}; }
dd { margin: 0 0 0.8em 35%; }
.back-cover { background-color: ${accent}; color: ${readable("#fff8ec", accent)}; padding-top: 5%; }
.back-cover h1 { margin-bottom: 2.2em; }
.back-cover .signature { color: inherit; }

@media (min-aspect-ratio: 4/5) {
  .cover > section { padding: 4% 8%; }
  .cover h1 { margin-top: 6%; }
  .cover-art { width: 85%; margin: 4% auto; }
}
@media (orientation: landscape) {
  .cover-art { width: 55%; margin: 2% auto; }
}
@media (max-width: 30em) {
  .page-inset { padding: ${inset(0.25)}; }
  .cover h1 { font-size: 2.35em; }
  th, td { padding: 0.25em; }
  ul, ol { padding-left: 1.25em; }
  aside.callout, pre { padding: 0.7em; }
  dt { float: none; width: auto; }
  dd { margin-left: 0; }
}
`;
  return { css, art: coverArt(accent), embedCafe24 };
}
