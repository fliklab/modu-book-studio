export type InlineCaret = {
  index: number;
  field: number;
  start: number;
  end: number;
};

type Snapshot = { source: string; caret: InlineCaret | null };
type Typing = { type: string; time: number; after: InlineCaret };

// Save manuscript text and offsets only, never a DOM node or a parsed tree.
// Both directions share one budget. Keep the latest snapshot even if oversized.
export class InlineHistory {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private length = 0;
  private typing?: Typing;
  lastCaret: InlineCaret | null = null;

  constructor(private maxSteps = 60, private maxLength = 8 * 1024 * 1024) {}

  private discardFuture() {
    for (const step of this.future) this.length -= step.source.length;
    this.future.length = 0;
  }

  private save(stack: Snapshot[], source: string, caret: InlineCaret | null) {
    stack.push({ source, caret });
    this.length += source.length;
    const other = stack === this.past ? this.future : this.past;
    while (stack.length + other.length > 1 &&
        (stack.length + other.length > this.maxSteps || this.length > this.maxLength)) {
      // Drop the farthest step, favoring the just-saved return point on a tie.
      const farthest = stack.length > other.length ? stack : other;
      this.length -= farthest.shift()!.source.length;
    }
  }

  record(source: string, caret = this.lastCaret, after: InlineCaret | null = null, type = "", time = Date.now()) {
    this.discardFuture();
    const previous = this.typing;
    const continuous = previous && previous.type === type && time - previous.time < 900 &&
      caret && caret.index === previous.after.index && caret.field === previous.after.field &&
      caret.start === caret.end && caret.start === previous.after.end;
    if (!continuous) this.save(this.past, source, caret);
    this.typing = after && after.start === after.end &&
      ["insertText", "deleteContentBackward", "deleteContentForward"].includes(type)
      ? { type, time, after } : undefined;
    this.lastCaret = after;
  }

  private restore(from: Snapshot[], to: Snapshot[], currentSource: string | undefined, caret: InlineCaret | null) {
    const step = from.pop();
    if (!step) return;
    this.typing = undefined;
    this.length -= step.source.length;
    // Legacy undo() callers provide no return point, so a redo chain would skip a state.
    if (currentSource === undefined) this.discardFuture();
    else this.save(to, currentSource, caret);
    this.lastCaret = step.caret;
    return step;
  }

  undo(currentSource?: string, caret = this.lastCaret) {
    return this.restore(this.past, this.future, currentSource, caret);
  }

  redo(currentSource: string, caret = this.lastCaret) {
    return this.restore(this.future, this.past, currentSource, caret);
  }

  clear() {
    this.past = [];
    this.future = [];
    this.length = 0;
    this.lastCaret = null;
    this.typing = undefined;
  }
}
