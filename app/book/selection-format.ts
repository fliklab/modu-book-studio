import { safeUrl, type AstNode } from "./content";
import type { InlineCaret } from "./inline-history";
import { InlineDraft, literalSource } from "./inline-source";

export type SelectionAction =
  | { type: "strong" | "emphasis" }
  | { type: "link"; url: string }
  | { type: "unlink" };

type Field = { node: AstNode; parents: AstNode[]; text: string };
const invalid = "같은 서식의 본문 안에서 글자를 다시 선택해 주세요.";
const unsafe = "기존 글자나 서식이 바뀔 수 있어 적용하지 않았습니다. 선택 범위를 조정해 주세요.";

// Match the editable hosts in renderBook, including the attribute slots that
// precede a box body. Never insert markup into attributes or alert markers.
function fields(block: AstNode) {
  const result: Field[] = [];
  function visit(node: AstNode, parents: AstNode[]) {
    const add = (text: string) => result.push({ node, parents, text: text.replace(/\r\n?/g, "\n") });
    if (node.type === "text") add(node.value ?? "");
    if (node.name === "Callout" || node.name === "Figure") {
      const key = node.name === "Figure" ? "caption" : "title";
      const value = node.attributes?.find(a => a.name === key)?.value;
      if (typeof value === "string") add(value);
      if (node.name === "Figure") return;
    }
    node.children?.forEach(child => visit(child, [...parents, node]));
  }
  visit(block, []);
  return result;
}

function span(node: AstNode) {
  const start = node.position?.start.offset;
  const end = node.position?.end?.offset;
  if (start === undefined || end === undefined) throw new Error(invalid);
  return { start, end };
}

function destination(url: string) {
  if (!safeUrl(url) || /[\s\x00-\x1f\x7f<>\\]/u.test(url) ||
      (/^https?:/i.test(url) && !URL.canParse(url)))
    throw new Error("https://로 시작하는 주소나 올바른 상대 경로를 입력해 주세요.");
  return url.replace(/[&()|"']/g, char => `&#${char.charCodeAt(0)};`);
}

function text(value: string): AstNode {
  return { type: "text", value };
}

// Compare the entire manuscript after reparsing. Removing a wrapper may
// legitimately join adjacent text nodes. Keep all other metadata intact.
function signature(blocks: AstNode[]) {
  return JSON.stringify(blocks, (key, value) => {
    if (key === "position") return;
    if (key !== "children") return value;
    const merged: AstNode[] = [];
    for (const child of value as AstNode[]) {
      const previous = merged.at(-1);
      if (previous?.type === "text" && child.type === "text") {
        previous.value += child.value ?? "";
      } else merged.push({ ...child });
    }
    return merged;
  });
}

function locate(block: AstNode, before: InlineCaret, start: number, length: number) {
  for (const [field, item] of fields(block).entries()) {
    if (start >= 0 && start + length <= item.text.length)
      return { index: before.index, field, start, end: start + length };
    start -= item.text.length;
  }
  throw new Error(unsafe);
}

export function formatSelection(
  draft: InlineDraft, format: string, before: InlineCaret, action: SelectionAction, fieldText?: string,
) {
  const source = draft.source;
  const live = new InlineDraft(source, format);
  const { index, field } = before;
  let { start, end } = before;
  const block = live.blocks[index];
  if (live.error || !block || live.blocks.length !== draft.blocks.length) throw new Error(invalid);
  const runs = fields(block);
  const run = runs[field];
  if (!run || run.node.type !== "text" || run.parents.at(-1)?.type === "markdownCallout" ||
      (fieldText !== undefined && run.text !== fieldText) ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end ||
      end > run.text.length || !run.text.slice(start, end).trim()) throw new Error(invalid);

  // Double-click selection can include the space after a word. Leave that
  // space outside new delimiters so CommonMark still recognizes them.
  const link = run.parents.findLast(node => node.type === "link");
  const style = run.parents.findLast(node => node.type === action.type);
  if (!style && action.type !== "unlink") {
    const selected = run.text.slice(start, end);
    start += selected.length - selected.trimStart().length;
    end -= selected.length - selected.trimEnd().length;
  }
  const left = run.text.slice(0, start);
  const middle = run.text.slice(start, end);
  const right = run.text.slice(end);
  if ([left, middle, right].some(value => /[\uD800-\uDFFF]/u.test(value))) throw new Error(invalid);
  const offset = runs.slice(0, field).reduce((sum, item) => sum + item.text.length, start);
  const prefix = source.startsWith("\uFEFF") ? 1 : 0;
  const raw = (node: AstNode) => source.slice(span(node).start + prefix, span(node).end + prefix);
  let target = run.node;
  let expected: AstNode[];
  const candidates = new Set<string>();

  if (action.type === "unlink" || (action.type === "link" && link)) {
    if (!link?.children?.length) throw new Error(invalid);
    target = link;
    const children = link.children;
    const label = source.slice(span(children[0]).start + prefix, span(children.at(-1)!).end + prefix);
    const labels = [label];
    if (children.length === 1 && children[0].type === "text")
      labels.push(literalSource(children[0].value ?? ""));
    if (action.type === "unlink") {
      expected = children;
      labels.forEach(value => candidates.add(value));
    } else {
      const url = action.url.trim();
      const address = destination(url);
      const title = link.title == null ? "" : ` "${literalSource(link.title)}"`;
      expected = [{ type: "link", title: link.title ?? null, url, children }];
      labels.forEach(value => candidates.add(`[${value}](${address}${title})`));
    }
  } else if (style) {
    target = style;
    const children = style.children ?? [];
    if (children.length !== 1) throw new Error(unsafe);
    if (!left && !right) {
      // An outer marker may wrap other inline markup. Only unwrap it when
      // the selected text is the entire content of that wrapper.
      let child = children[0];
      while (child.children?.length === 1) child = child.children[0];
      if (child !== run.node) throw new Error(unsafe);
      expected = children;
      candidates.add(raw(children[0]));
      if (child === children[0]) candidates.add(literalSource(middle));
    } else {
      if (children[0] !== run.node) throw new Error(unsafe);
      const marker = action.type === "strong" ? "**" : "*";
      const wrapped = (value: string) => value ? marker + literalSource(value) + marker : "";
      const part = (value: string) => value ? [{ type: style.type, children: [text(value)] }] : [];
      expected = [...part(left), text(middle), ...part(right)];
      candidates.add(wrapped(left) + literalSource(middle) + wrapped(right));
    }
  } else {
    const markers = action.type === "strong" ? ["**", "__"] : ["*", "_"];
    const url = action.type === "link" ? action.url.trim() : "";
    const wrapper: AstNode = action.type === "link"
      ? { type: "link", title: null, url, children: [text(middle)] }
      : { type: action.type, children: [text(middle)] };
    expected = [...(left ? [text(left)] : []), wrapper, ...(right ? [text(right)] : [])];
    // Keep original escapes, line endings and entities when the boundaries
    // are unambiguous. A full parse verifies every candidate below.
    const original = raw(run.node);
    const parts: string[][] = [];
    if (original.startsWith(left + middle)) parts.push([left, middle, original.slice(end)]);
    else if (original.endsWith(middle + right))
      parts.push([original.slice(0, -middle.length - right.length), middle, right]);
    else if (original.startsWith(left) && original.endsWith(right))
      parts.push([left, original.slice(start, original.length - right.length), right]);
    parts.push([left, middle, right].map(literalSource));
    for (const [a, b, c] of parts) {
      if (action.type === "link") candidates.add(`${a}[${b}](${destination(url)})${c}`);
      else for (const marker of markers) candidates.add(a + marker + b + marker + c);
    }
  }

  const parent = run.parents.findLast(node => node.children?.includes(target));
  if (!parent?.children) throw new Error(invalid);
  parent.children.splice(parent.children.indexOf(target), 1, ...expected);
  const shape = signature(live.blocks);
  const range = span(target);
  for (const replacement of candidates) {
    const next = new InlineDraft(source.slice(0, range.start + prefix) + replacement +
      source.slice(range.end + prefix), format);
    if (!next.error && signature(next.blocks) === shape) {
      const after = locate(next.blocks[index], before, offset, middle.length);
      return { next, after };
    }
  }
  throw new Error(unsafe);
}
