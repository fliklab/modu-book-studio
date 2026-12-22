export type InlineCaret = {
  index: number;
  field: number;
  start: number;
  end: number;
};

type Snapshot = { source: string; caret: InlineCaret | null };
type Typing = { type: string; time: number; after: InlineCaret };

// Save manuscript text and offsets only, never a DOM node or a parsed tree.
// Keep one undo available even when the latest manuscript exceeds the budget.
export class InlineHistory {
  private steps: Snapshot[] = [];
  private length = 0;
  private typing?: Typing;
  lastCaret: InlineCaret | null = null;

  constructor(private maxSteps = 60, private maxLength = 8 * 1024 * 1024) {}

  record(source: string, caret = this.lastCaret, after: InlineCaret | null = null, type = "", time = Date.now()) {
    const previous = this.typing;
    const continuous = previous && previous.type === type && time - previous.time < 900 &&
      caret && caret.index === previous.after.index && caret.field === previous.after.field &&
      caret.start === caret.end && caret.start === previous.after.end;
    if (!continuous) {
      this.steps.push({ source, caret });
      this.length += source.length;
      while (this.steps.length > 1 && (this.steps.length > this.maxSteps || this.length > this.maxLength)) {
        this.length -= this.steps.shift()!.source.length;
      }
    }
    this.typing = after && after.start === after.end &&
      ["insertText", "deleteContentBackward", "deleteContentForward"].includes(type)
      ? { type, time, after } : undefined;
    this.lastCaret = after;
  }

  undo() {
    this.typing = undefined;
    const step = this.steps.pop();
    if (step) {
      this.length -= step.source.length;
      this.lastCaret = step.caret;
    }
    return step;
  }

  clear() {
    this.steps = [];
    this.length = 0;
    this.lastCaret = null;
    this.typing = undefined;
  }
}
