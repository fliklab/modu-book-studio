import { calloutSource, calloutTypes, type CalloutKind } from "./callouts";
import { parseBook, type AstNode, type SourcePosition } from "./content";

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
  return { start, end, replacement: attribute ? `${attribute}="${literal}"` : literal };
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

export type ParagraphAction =
  | { type: "insert"; index: number; kind?: CalloutKind }
  | { type: "delete"; index: number }
  | { type: "split"; index: number; left: string; right: string; kind?: CalloutKind };

export function isCalloutBlock(node: AstNode) {
  if (node.type === "markdownCallout") return true;
  if (node.name !== "Callout") return false;
  const type = node.attributes?.find(attribute => attribute.name === "type")?.value;
  return calloutTypes.some(item => item.kind === type);
}

export function insertedBlockIndex(action: ParagraphAction) {
  if (action.type !== "split") return action.index;
  return action.kind && !action.left ? action.index : action.index + 1;
}

function offsets(node: AstNode) {
  const start = node.position?.start.offset;
  const end = node.position?.end?.offset;
  if (start === undefined || end === undefined)
    throw new Error("단락 위치를 확인할 수 없습니다.");
  return { start, end };
}

// One baseline per editing session. Text edits always use that baseline's
// offsets. Only a structural change creates a new AST and new offsets.
export class InlineDraft {
  readonly blocks: AstNode[];
  readonly error: string;
  private readonly edits = new Map<number, SourceEdit>();
  private readonly prefix: string;
  private readonly body: string;

  constructor(source: string, private readonly format: string) {
    // remark excludes the byte order mark from its offsets.
    this.prefix = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    this.body = source.slice(this.prefix.length);
    const parsed = parseBook(this.body, format);
    this.error = parsed.error;
    this.blocks = parsed.tree.children ?? [];
    for (const node of this.blocks) {
      if (!isPlainParagraph(node)) continue;
      const text = node.children![0];
      const { start, end } = offsets(text);
      if (this.body.slice(start, end) === emptyParagraph) text.value = "";
    }
  }

  get source() {
    return this.prefix + applyTextEdits(this.body, this.edits.values());
  }

  update(position: SourcePosition, original: string, value: string, attribute?: string) {
    const edit = textEdit(position, value, attribute);
    if (!edit) return;
    if (value === original.replace(/\r\n?/g, "\n")) this.edits.delete(edit.start);
    else {
      if (!attribute && !value) edit.replacement = emptyParagraph;
      this.edits.set(edit.start, edit);
    }
  }

  change(action: ParagraphAction) {
    const { index } = action;
    const node = this.blocks[index];
    const newline = this.body.match(/\r\n?|\n/)?.[0] ?? "\n";
    const gap = newline.repeat(2);
    let edits = [...this.edits.values()];
    if (this.error || !Number.isInteger(index) || index < 0 || index > this.blocks.length)
      throw new Error("원고에서 단락 위치를 확인할 수 없습니다.");

    const expected = this.blocks.map(block => block.type);
    const kind = action.type === "delete" ? undefined : action.kind;
    const box = kind ? calloutSource(this.format, kind, newline) : undefined;
    const boxType = this.format === "mdx" ? "mdxJsxFlowElement" : "markdownCallout";
    if (action.type === "insert") {
      const previous = this.blocks[index - 1];
      let start = previous ? offsets(previous).end : 0;
      const content = box ?? emptyParagraph;
      let replacement = gap + content;
      if (!previous) replacement = content + (this.body ? gap : "");
      else if (node && !this.body.startsWith(gap, start)) {
        // ATX and Setext headings don't require a blank line before prose.
        if (previous.type === "heading" && this.body.startsWith(newline, start)) {
          start += newline.length;
          replacement = content + gap;
        } else if (node.type !== "heading") replacement += newline;
      }
      edits.push({ start, end: start, replacement });
      expected.splice(index, 0, box ? boxType : "paragraph");
    } else {
      if (!node || (node.type !== "paragraph" && !isCalloutBlock(node)))
        throw new Error("본문 단락이나 박스를 선택해 주세요.");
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
