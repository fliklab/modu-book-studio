import { calloutSource, calloutTypes, type CalloutKind } from "./callouts";
import { parseBook, safeUrl, type AstNode, type SourcePosition } from "./content";
import { canReplaceFigure, figureData, type FigureData } from "./figure-source";

export type SourceEdit = { start: number; end: number; replacement: string };

// Entity encoding keeps typed Markdown/MDX punctuation literal, including
// braces and pasted tags. Untouched ranges retain their original bytes.
export function literalSource(value: string): string {
  return value
    .replace(/^ | $|[\t\r\n!-/:-@\[-`{-~]/g, char => `&#${char.charCodeAt(0)};`)
    .replace(/^(import|export) /, "$1&#32;");
}

export function textEdit(
  position: SourcePosition | undefined,
  value: string,
  attribute?: string,
): SourceEdit | null {
  const start = position?.start.offset;
  const end = position?.end?.offset;
  if (start === undefined || end === undefined) return null;
  const literal = literalSource(value);
  const wrapped = attribute && attribute !== "markdownCaption";
  return { start, end, replacement: wrapped ? `${attribute}="${literal}"` : literal };
}

function figureSource({ src, alt, caption, width }: FigureData, format: string) {
  if (!safeUrl(src, true) || src.startsWith("#") || /[\u0000-\u001f\\]/.test(src))
    throw new Error("이미지 주소 또는 파일 형식을 확인해 주세요.");
  if (!Number.isInteger(width) || width < 25 || width > 100)
    throw new Error("이미지 너비는 25~100% 사이에서 정해 주세요.");
  // Keep base64 data intact. Only escape characters that could close the URL
  // or attribute, or be interpreted as an entity by Markdown.
  const url = src.replace(/[&"<>]/g, char => `&#${char.charCodeAt(0)};`);
  const label = literalSource(alt);
  const text = literalSource(caption);
  return format === "mdx"
    ? `<Figure src="${url}" alt="${label}" caption="${text}" width="${width}" />`
    : `![${label}](<${url}> "[폭 ${width}%] ${text}")`;
}

export function applyTextEdits(source: string, edits: Iterable<SourceEdit>): string {
  let result = "";
  let cursor = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < cursor || edit.end < edit.start || edit.end > source.length)
      throw new Error("편집 위치가 원고와 일치하지 않습니다.");
    result += source.slice(cursor, edit.start) + edit.replacement;
    cursor = edit.end;
  }
  return result + source.slice(cursor);
}

// Markdown discards empty lines. A single encoded space keeps a newly added
// paragraph editable across saves without putting placeholder text in the book.
const emptyParagraph = "&#x20;";

export function isPlainParagraph(node: AstNode) {
  return node.type === "paragraph" && node.children?.length === 1 &&
    node.children[0].type === "text";
}

export type BlockKind = "paragraph" | CalloutKind;
type BlockAction =
  | { type: "move"; index: number; to: number }
  | { type: "duplicate"; index: number }
  | { type: "figure"; index: number; figure: FigureData; replace?: boolean; split?: { left: string; right: string } }
  | { type: "convert"; index: number; kind: BlockKind };

export type ParagraphAction =
  | BlockAction
  | { type: "insert"; index: number; kind?: CalloutKind }
  | { type: "delete"; index: number }
  | { type: "split"; index: number; left: string; right: string; kind?: CalloutKind };

export function blockKind(node: AstNode): BlockKind | undefined {
  if (node.type === "paragraph" && !figureData(node)) return "paragraph";
  if (node.type === "markdownCallout") return node.calloutKind;
  if (node.name === "Callout") {
    // Ambiguous attributes cannot safely be collapsed to a single title.
    const names = node.attributes?.map(attribute => attribute.name);
    if (names && new Set(names).size !== names.length) return;
    const type = node.attributes?.find(attribute => attribute.name === "type")?.value;
    return calloutTypes.find(item => item.kind === type)?.kind;
  }
}

export function isCalloutBlock(node: AstNode) {
  return node.type !== "paragraph" && !!blockKind(node);
}

function boxBody(node: AstNode) {
  return node.children?.slice(node.type === "markdownCallout" ? 1 : 0) ?? [];
}

export function canConvertToParagraph(node: AstNode) {
  if (!isCalloutBlock(node)) return false;
  const body = boxBody(node);
  return body.length === 1 && body[0].type === "paragraph" &&
    !node.attributes?.some(attr => attr.name !== "type" && attr.name !== "title");
}

export function adjacentBlockIndex(blocks: AstNode[], index: number, direction: -1 | 1) {
  for (let i = index + direction; blocks[i]; i += direction) {
    if (blocks[i].type !== "definition") return i;
  }
  return -1;
}

export function insertedBlockIndex(action: ParagraphAction) {
  if (action.type === "move") return action.to;
  if (action.type === "duplicate") return action.index + 1;
  if (action.type === "figure") return action.index + (action.split?.left ? 1 : 0);
  if (action.type !== "split") return action.index;
  return action.kind && !action.left ? action.index : action.index + 1;
}

function offsets(node: { position?: SourcePosition }) {
  const start = node.position?.start.offset;
  const end = node.position?.end?.offset;
  if (start === undefined || end === undefined)
    throw new Error("단락 위치를 확인할 수 없습니다.");
  return { start, end };
}

function duplicateSource(source: string, node: AstNode) {
  let { start, end } = offsets(node);
  while (start > 0 && /[ \t]/.test(source[start - 1])) start--;
  const raw = source.slice(start, end);
  if (node.type !== "list") return raw;
  // Markdown merges adjacent lists with identical markers. Change only the
  // copied list's outer markers, leaving item numbers and nested lists intact.
  return applyTextEdits(raw, (node.children ?? []).map(item => {
    const marker = offsets(item).start - start;
    const offset = marker + (raw.slice(marker, marker + 9).match(/^\d+/)?.[0].length ?? 0);
    const replacement = node.ordered
      ? (raw[offset] === "." ? ")" : ".")
      : (raw[offset] === "-" ? "+" : "-");
    return { start: offset, end: offset + 1, replacement };
  }));
}

// Reordering changes positions and generated section IDs. Everything else,
// including reference targets and inline styles, must survive a round trip.
function structure(blocks: AstNode[]) {
  return JSON.stringify(blocks, function (key, value) {
    if (key === "position" || (key === "identifier" &&
        (this.type === "heading" || this.name === "Chapter" || this.name === "Section"))) return;
    return value;
  });
}

function convertBlock(source: string, node: AstNode, kind: BlockKind, format: string, newline: string) {
  const before = blockKind(node);
  const next = calloutTypes.find(item => item.kind === kind);
  const error = "본문 단락이나 팁, 주의, 요약 박스를 선택해 주세요.";
  if (!before || (!next && kind !== "paragraph")) throw new Error(error);
  const { start, end } = offsets(node);
  const raw = source.slice(start, end);
  if (before === "paragraph" && next) {
    const replacement = calloutSource(format, next.kind, newline, raw);
    const expected: AstNode = format === "mdx" ? {
      type: "mdxJsxFlowElement", name: "Callout",
      attributes: [
        { type: "mdxJsxAttribute", name: "type", value: next.kind },
        { type: "mdxJsxAttribute", name: "title", value: next.label },
      ],
      children: [node],
    } : {
      type: "markdownCallout", children: [{ type: "text", value: next.label }, node],
      calloutKind: next.kind,
    };
    return { replacement, expected };
  }
  const md = node.type === "markdownCallout";
  const title = md ? node.children?.[0].value : node.attributes?.find(attr => attr.name === "title")?.value;
  const standard = title === calloutTypes.find(item => item.kind === before)?.label;
  if (!next) {
    if (!canConvertToParagraph(node)) throw new Error("본문이 한 단락인 박스만 단락으로 바꿀 수 있습니다.");
    const [expected] = boxBody(node);
    const body = offsets(expected);
    let replacement = source.slice(body.start, body.end);
    // Only strip the quote prefix from continuation lines, including CRLF.
    if (md) replacement = replacement.replace(/(\r\n?|\n) {0,3}>[ \t]?/g, "$1");
    if (standard || typeof title !== "string" || !title.trim()) return { replacement, expected };
    const heading = `**${literalSource(title)}**`;
    const children: AstNode[] = [{ type: "strong", children: [{ type: "text", value: title }] }];
    const blank = replacement === emptyParagraph;
    if (!blank) children.push({ type: "break" }, ...(expected.children ?? []));
    return {
      replacement: blank ? heading : `${heading}  ${newline}${replacement}`,
      expected: { ...expected, children },
    };
  }
  // Keep the original box body and custom title verbatim when switching styles.
  if (md) {
    const [header, ...body] = node.children!;
    const marker = `[!${before.toUpperCase()}] `;
    const { start: from, end: to } = offsets(header);
    const replacement = source.slice(start, from - marker.length) + `[!${next.kind.toUpperCase()}] ` +
      (standard ? next.label : source.slice(from, to)) + source.slice(to, end);
    const expected = { ...node, calloutKind: next.kind,
      children: [standard ? { ...header, value: next.label } : header, ...body] };
    return { replacement, expected };
  }
  const edits: SourceEdit[] = [];
  const attributes = node.attributes?.map(attr => {
    const value = attr.name === "type" ? next.kind : attr.name === "title" && standard ? next.label : undefined;
    if (!value) return attr;
    const range = offsets(attr);
    edits.push({ start: range.start - start, end: range.end - start, replacement: `${attr.name}="${value}"` });
    return { ...attr, value };
  });
  return { replacement: applyTextEdits(raw, edits), expected: { ...node, attributes } };
}

type Run = { text: string; style: string };

// Match the order of editable text fields, not Markdown source offsets.
// Images, code and other non-text content must never disappear in a join.
function paragraphRuns(node: AstNode, edits?: ReadonlyMap<number, { value: string }>) {
  if (node?.type !== "paragraph") return null;
  const runs: Run[] = [];
  function visit(child: AstNode, style: string): boolean {
    if (child.type === "text") {
      const value = edits?.get(offsets(child).start)?.value ?? child.value ?? "";
      runs.push({ text: value.replace(/\r\n?/g, "\n"), style });
      return true;
    }
    if (!["strong", "emphasis", "delete", "link"].includes(child.type)) return false;
    const path = style + JSON.stringify([child.type, child.url, child.title]);
    return !!child.children?.length && child.children.every(part => visit(part, path));
  }
  return node.children?.length && node.children.every(child => visit(child, "")) ? runs : null;
}

// Adjacent text nodes with the same styling may become one field on reparse.
function styledText(runs: Run[]) {
  const result: Run[] = [];
  for (const run of runs) {
    if (!run.text && !run.style) continue;
    const previous = result.at(-1);
    if (previous?.style === run.style) previous.text += run.text;
    else result.push({ ...run });
  }
  return JSON.stringify(result);
}

// One baseline per editing session. Text edits always use that baseline's
// offsets. Only a structural change creates a new AST and new offsets.
export class InlineDraft {
  readonly blocks: AstNode[];
  readonly error: string;
  private readonly edits = new Map<number, SourceEdit & { value: string }>();
  private readonly prefix: string;
  private readonly body: string;

  constructor(source: string, private readonly format: string) {
    // remark excludes the byte order mark from its offsets.
    this.prefix = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    this.body = source.slice(this.prefix.length);
    const parsed = parseBook(this.body, format);
    this.error = parsed.error;
    this.blocks = parsed.tree.children ?? [];
    for (const block of this.blocks) {
      const node = isCalloutBlock(block) ? boxBody(block)[0] : block;
      if (!node) continue;
      if (!isPlainParagraph(node)) continue;
      const text = node.children![0];
      const { start, end } = offsets(text);
      if (this.body.slice(start, end) === emptyParagraph) text.value = "";
    }
  }

  get source() {
    return this.prefix + applyTextEdits(this.body, this.edits.values());
  }

  figureAt(index: number): FigureData | null {
    const node = this.blocks[index];
    if (!node) return null;
    const figure = figureData(node);
    const start = node.attributes?.find(attr => attr.name === "caption")?.position?.start.offset;
    const edit = start === undefined ? undefined : this.edits.get(start);
    return figure && edit ? { ...figure, caption: edit.value } : figure;
  }

  update(position: SourcePosition, original: string, value: string, attribute?: string) {
    const edit = textEdit(position, value, attribute);
    if (!edit) return;
    if (value === original.replace(/\r\n?/g, "\n")) this.edits.delete(edit.start);
    else {
      if (!attribute && !value) edit.replacement = emptyParagraph;
      this.edits.set(edit.start, { ...edit, value });
    }
  }

  join(index: number): { draft: InlineDraft; field: number; offset: number } | null {
    if (this.error || !Number.isInteger(index) || index < 0 || index + 1 >= this.blocks.length)
      return null;
    const left = this.blocks[index];
    const right = this.blocks[index + 1];
    const before = paragraphRuns(left, this.edits);
    const after = paragraphRuns(right, this.edits);
    if (!before || !after) return null;

    const boundary = before.reduce((sum, run) => sum + run.text.length, 0);
    const expected = styledText([...before, ...after]);
    const a = offsets(left);
    const b = offsets(right);
    if (!/^\s+$/.test(this.body.slice(a.end, b.start))) return null;
    // Remark excludes trailing indentation from the visible text. Literal
    // spaces typed in the editor are entity-encoded, so they stay intact.
    let start = boundary ? a.end : a.start;
    while (start > a.start && /[ \t]/.test(this.body[start - 1])) start--;
    const end = after.some(run => run.text) ? b.start : b.end;
    const attempt = (from: number, to: number, replacement: string) => {
      const edits = [...this.edits.values()].filter(edit => edit.end <= from || edit.start >= to);
      const body = applyTextEdits(this.body, [...edits, { start: from, end: to, replacement }]);
      const draft = new InlineDraft(this.prefix + body, this.format);
      if (draft.error || draft.blocks.length !== this.blocks.length - 1 ||
          draft.blocks.some((node, i) => node.type !== this.blocks[i > index ? i + 1 : i].type)) return null;
      const runs = paragraphRuns(draft.blocks[index]);
      if (!runs || styledText(runs) !== expected) return null;
      let offset = boundary;
      for (const [field, run] of runs.entries()) {
        if (offset <= run.text.length) return { draft, field, offset };
        offset -= run.text.length;
      }
      return null;
    };
    const direct = attempt(start, end, start === a.start && end === b.end ? emptyParagraph : "");
    if (direct) return direct;

    // The boundary can complete an entity or Markdown construct. Re-encode
    // plain text only when simply removing the gap would change its meaning.
    if (isPlainParagraph(left) && isPlainParagraph(right)) {
      return attempt(a.start, b.end, literalSource(before[0].text + after[0].text) || emptyParagraph);
    }

    // **left****right** would show the middle asterisks. Join matching
    // formatting delimiters only if the reparsed styled text is identical.
    const last = left.children?.at(-1);
    const first = right.children?.[0];
    if (last && first && last.type === first.type &&
        ["strong", "emphasis", "delete"].includes(last.type)) {
      const from = last.children?.at(-1)?.position?.end?.offset;
      const to = first.children?.[0]?.position?.start.offset;
      if (from !== undefined && to !== undefined && from < start && to > end &&
          this.body.slice(from, start) === this.body.slice(end, to))
        return attempt(from, to, "");
    }
    return null;
  }

  private insertion(index: number, content: string, newline: string): SourceEdit {
    const previous = this.blocks[index - 1];
    const node = this.blocks[index];
    const gap = newline.repeat(2);
    let start = previous ? offsets(previous).end : 0;
    let replacement = gap + content;
    if (!previous) replacement = content + (this.body ? gap : "");
    else if (node && !this.body.startsWith(gap, start)) {
      // ATX and Setext headings don't require a blank line before prose.
      if (previous.type === "heading" && this.body.startsWith(newline, start)) {
        start += newline.length;
        replacement = content + gap;
      } else if (node.type !== "heading") replacement += newline;
    }
    return { start, end: start, replacement };
  }

  private transform(action: BlockAction, newline: string): InlineDraft {
    const invalid = "원고의 서식을 유지할 수 없어 블록 변경을 취소했습니다. 앞뒤 내용을 확인해 주세요.";
    // Pending edits can change both the offsets and the effective box title.
    if (this.edits.size) {
      const live = new InlineDraft(this.source, this.format);
      if (live.error || live.blocks.length !== this.blocks.length ||
          this.blocks.some((node, i) => node.type !== live.blocks[i].type ||
            blockKind(node) !== blockKind(live.blocks[i]))) throw new Error(invalid);
      return live.transform(action, newline);
    }
    const { index } = action;
    const node = this.blocks[index];
    if (action.type !== "figure" && (!node || node.type === "definition"))
      throw new Error("옮기거나 바꿀 블록을 선택해 주세요.");
    const expected = this.blocks.slice();
    const edits: SourceEdit[] = [];
    if (action.type === "figure") {
      const { figure, split, replace } = action;
      const parts = [figureSource(figure, this.format)];
      if (replace) {
        if (split || !node || !canReplaceFigure(node)) throw new Error(invalid);
      } else if (split) {
        if (!node || !isPlainParagraph(node) ||
            split.left + split.right !== node.children![0].value?.replace(/\r\n?/g, "\n")) throw new Error(invalid);
        if (split.left) parts.unshift(literalSource(split.left));
        if (split.right) parts.push(literalSource(split.right));
      }
      const replacement = parts.join(newline.repeat(2));
      const fragment = new InlineDraft(replacement, this.format);
      const parsed = fragment.figureAt(split?.left ? 1 : 0);
      if (fragment.error || fragment.blocks.length !== parts.length || !parsed ||
          parsed.src !== figure.src || parsed.alt !== figure.alt || parsed.caption !== figure.caption ||
          parsed.width !== figure.width) throw new Error(invalid);
      expected.splice(index, replace || split ? 1 : 0, ...fragment.blocks);
      edits.push(replace || split ? { ...offsets(node), replacement } : this.insertion(index, replacement, newline));
    } else if (action.type === "duplicate") {
      expected.splice(index + 1, 0, node);
      edits.push(this.insertion(index + 1, duplicateSource(this.body, node), newline));
    } else if (action.type === "convert") {
      if (blockKind(node) === action.kind) return this;
      const converted = convertBlock(this.body, node, action.kind, this.format, newline);
      expected[index] = converted.expected;
      edits.push({ ...offsets(node), replacement: converted.replacement });
    } else {
      const { to } = action;
      if (!Number.isInteger(to) || !this.blocks[to] || this.blocks[to].type === "definition")
        throw new Error("블록을 옮길 위치를 확인해 주세요.");
      if (to === index) return this;
      // Reuse visible slots. Definitions stay in their original positions.
      const step = index < to ? 1 : -1;
      let slot = index;
      while (slot !== to) {
        const adjacent = adjacentBlockIndex(this.blocks, slot, step);
        expected[slot] = this.blocks[adjacent];
        slot = adjacent;
      }
      expected[to] = node;
      for (const [i, block] of expected.entries()) {
        if (block === this.blocks[i]) continue;
        const { start, end } = offsets(block);
        edits.push({ ...offsets(this.blocks[i]), replacement: this.body.slice(start, end) });
      }
    }
    const shape = structure(expected);
    const attempt = () => {
      const next = new InlineDraft(this.prefix + applyTextEdits(this.body, edits), this.format);
      return !next.error && structure(next.blocks) === shape ? next : null;
    };
    const direct = attempt();
    if (direct) return direct;
    // A heading may touch the following paragraph. Two paragraphs in those
    // same slots need a blank line to avoid silently merging.
    const changed = new Set(edits.map(edit => edit.start));
    for (let i = 1; i < this.blocks.length; i++) {
      const left = offsets(this.blocks[i - 1]);
      const right = offsets(this.blocks[i]);
      if ((changed.has(left.start) || changed.has(right.start)) &&
          /^[ \t]*(?:\r\n?|\n)[ \t]*$/.test(this.body.slice(left.end, right.start)))
        edits.push({ start: left.end, end: left.end, replacement: newline });
    }
    const separated = edits.length > changed.size && attempt();
    if (!separated) throw new Error(invalid);
    return separated;
  }

  change(action: ParagraphAction) {
    const { index } = action;
    const node = this.blocks[index];
    const newline = this.body.match(/\r\n?|\n/)?.[0] ?? "\n";
    const gap = newline.repeat(2);
    let edits: SourceEdit[] = [...this.edits.values()];
    if (this.error || !Number.isInteger(index) || index < 0 || index > this.blocks.length)
      throw new Error("원고에서 단락 위치를 확인할 수 없습니다.");
    if (action.type === "move" || action.type === "convert" ||
        action.type === "duplicate" || action.type === "figure") return this.transform(action, newline);

    const expected = this.blocks.map(block => block.type);
    const kind = action.type === "delete" ? undefined : action.kind;
    const box = kind ? calloutSource(this.format, kind, newline) : undefined;
    const boxType = this.format === "mdx" ? "mdxJsxFlowElement" : "markdownCallout";
    if (action.type === "insert") {
      edits.push(this.insertion(index, box ?? emptyParagraph, newline));
      expected.splice(index, 0, box ? boxType : "paragraph");
    } else {
      if (!node || (node.type !== "paragraph" && !isCalloutBlock(node) && !figureData(node)))
        throw new Error("본문 단락이나 박스, 이미지를 선택해 주세요.");
      let { start, end } = offsets(node);
      // Discard pending edits only inside the range being replaced. For a
      // split, left/right already include the latest text from the live DOM.
      edits = edits.filter(edit => edit.end <= start || edit.start >= end);
      let replacement = "";
      if (action.type === "split") {
        if (!isPlainParagraph(node)) throw new Error("일반 단락만 나눌 수 있습니다.");
        const original = node.children![0].value?.replace(/\r\n?/g, "\n");
        const encode = (text: string) => text === original
          ? this.body.slice(start, end)
          : literalSource(text) || emptyParagraph;
        if (box) {
          // At an edge or in an empty paragraph, don't manufacture blank lines
          // around the box. Whitespace typed by the author is still content.
          const parts = [box];
          const types = [boxType];
          if (action.left) {
            parts.unshift(encode(action.left));
            types.unshift("paragraph");
          }
          if (action.right) {
            parts.push(encode(action.right));
            types.push("paragraph");
          }
          replacement = parts.join(gap);
          expected.splice(index, 1, ...types);
        } else {
          replacement = encode(action.left) + gap + encode(action.right);
          expected.splice(index + 1, 0, "paragraph");
        }
      } else {
        expected.splice(index, 1);
        // Include indentation on the removed line, never that of its neighbour.
        start -= this.body.slice(0, start).match(/[ \t]+$/)?.[0].length ?? 0;
        if (this.body.startsWith(gap, end)) end += gap.length;
        else if (this.body.endsWith(gap, start)) start -= gap.length;
        else if (this.blocks.length === 1) end = this.body.length;
      }
      edits.push({ start, end, replacement });
    }

    const next = new InlineDraft(this.prefix + applyTextEdits(this.body, edits), this.format);
    // Refuse changes that would merge lists, absorb indented code, or put
    // the new paragraph inside an unclosed fenced code block.
    const target = next.blocks[insertedBlockIndex(action)];
    if (next.error || next.blocks.length !== expected.length ||
        next.blocks.some((block, i) => block.type !== expected[i]) ||
        (action.type !== "delete" && (!target || !(box ? isCalloutBlock(target) : isPlainParagraph(target)))))
      throw new Error("원고의 서식을 유지할 수 없어 단락 변경을 취소했습니다. 앞뒤 내용을 확인해 주세요.");
    return next;
  }
}
