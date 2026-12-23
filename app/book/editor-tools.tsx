import { calloutTypes, type CalloutKind } from "./callouts";
import type { Book } from "./content";
import KoPubStatus from "./kopub-status";
import { fonts } from "./typography";

export function FontPicker({ usage, font, onChange }: {
  usage: "제목" | "본문";
  font: string;
  onChange: (font: string) => void;
}) {
  const fallback = font === "maruBuri" ? "나눔명조" : font === "nanumGothic" ? "Noto Sans KR" : "";
  return (
    <>
      <label className="book-field">
        <span>{usage} 서체</span>
        <select value={font} onChange={(e) => onChange(e.target.value)}>
          {Object.entries(fonts).map(([key, item]) => (
            <option key={key} value={key}>{item.name}</option>
          ))}
        </select>
      </label>
      <KoPubStatus font={font} usage={usage} />
      {fallback && (
        <p className="book-control-note" role="status">
          미설치 시 {fallback}로 표시합니다.
        </p>
      )}
    </>
  );
}

export function ManuscriptTools({ titleFont, onTitleFont, font, onFont, afterSelection, onInsert }: {
  titleFont: string;
  onTitleFont: (font: string) => void;
  font: string;
  onFont: (font: string) => void;
  afterSelection?: boolean;
  onInsert: (kind: CalloutKind) => void;
}) {
  const location = afterSelection ? "선택한 단락 아래" : "본문 끝";
  return (
    <div className="book-manuscript-tools">
      <div className="book-font-picker">
        <FontPicker usage="제목" font={titleFont} onChange={onTitleFont} />
        <span className="book-font-preview book-font-preview-title" role="img" aria-label="제목 서체 미리보기">가나다 Aa</span>
      </div>
      <div className="book-font-picker">
        <FontPicker usage="본문" font={font} onChange={onFont} />
        <span className="book-font-preview" role="img" aria-label="본문 서체 미리보기">가나다 Aa</span>
      </div>
      <div className="book-insert" role="group" aria-label={`${location}에 박스 추가`}>
        <span>{afterSelection ? location : "본문 끝에 추가"}</span>
        {calloutTypes.map(({ kind, label }) => (
          <button
            key={kind}
            type="button"
            data-kind={kind}
            onClick={() => onInsert(kind)}
            aria-label={`${label} 박스 추가`}
          >
            <span aria-hidden="true">+</span> {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function BookHeading({ book, onChange }: {
  book: Book;
  onChange: (key: keyof Book, value: string) => void;
}) {
  return (
    <div className="book-doc-title">
      <textarea
        aria-label="책 제목"
        placeholder="책 제목"
        rows={book.title.split("\n").length}
        value={book.title}
        onChange={(e) => onChange("title", e.target.value)}
      />
      <textarea
        aria-label="부제"
        placeholder="부제"
        rows={book.subtitle.split("\n").length}
        value={book.subtitle}
        onChange={(e) => onChange("subtitle", e.target.value)}
      />
      <div>
        {(["author", "publisher", "year"] as const).map((key, index) => {
          const label = ["저자", "출판사", "발행 연도"][index];
          return (
            <label key={key}>
              {label}
              <input
                value={book[key]}
                placeholder={label}
                onChange={(e) => onChange(key, e.target.value)}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}
