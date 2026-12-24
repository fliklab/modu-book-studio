import { calloutTypes } from "./callouts";
import type { AstNode } from "./content";
import { figureData } from "./figure-source";
import { adjacentBlockIndex, blockKind, canConvertToParagraph, type ParagraphAction } from "./inline-source";

const kinds = [{ kind: "paragraph", label: "단락" }, ...calloutTypes] as const;

export function BlockControls({ blocks, index, run, editFigure }: {
  blocks: AstNode[];
  index: number;
  run: (action: ParagraphAction) => void;
  editFigure: () => void;
}) {
  const node = blocks[index];
  const current = blockKind(node);
  const previous = adjacentBlockIndex(blocks, index, -1);
  const next = adjacentBlockIndex(blocks, index, 1);
  return (
    <>
      <span className="book-block-moves" role="group" aria-label="블록 이동">
        <button type="button" disabled={previous < 0}
          onClick={() => run({ type: "move", index, to: previous })}>
          <span aria-hidden="true">↑</span> 위로 이동
        </button>
        <button type="button" disabled={next < 0}
          onClick={() => run({ type: "move", index, to: next })}>
          <span aria-hidden="true">↓</span> 아래로 이동
        </button>
      </span>
      <button type="button" onClick={() => run({ type: "duplicate", index })}>블록 복제</button>
      {figureData(node) && (
        <button type="button" aria-haspopup="dialog" onClick={editFigure}>이미지 수정</button>
      )}
      {current && (
        <span className="book-block-kinds" role="group" aria-label="유형 변경">
          <span aria-hidden="true">유형 변경</span>
          {kinds.map(({ kind, label }) => {
            const unsupported = kind === "paragraph" && current !== kind && !canConvertToParagraph(node);
            return (
              <button type="button" key={kind} aria-pressed={current === kind}
                disabled={current === kind || unsupported}
                title={unsupported ? "박스의 서식을 유지한 채 단락으로 바꿀 수 없습니다." : undefined}
                onClick={() => run({ type: "convert", index, kind })}>
                {label}
              </button>
            );
          })}
        </span>
      )}
    </>
  );
}
