# 모두의 책공방 · Modu Book Studio

**쓰고 있는 원고를 책으로 펼쳐보세요.** 👉 [DEMO](https://one-page-book-studio.jsh852.chatgpt.site/)

## AI 코딩 도구로 집필 시작하기

Codex처럼 파일을 편집하고 터미널을 실행할 수 있는 AI 도구에서 **새 빈 폴더** 또는 **이미 내려받은 모두의 책공방 폴더**를 여세요. 처음이라면 미리 내려받을 필요 없이 아래 요청 하나만 복사해 붙여 넣으세요.

```text
현재 폴더가 비어 있으면 https://github.com/fliklab/modu-book-studio 의 기본 브랜치를 ZIP으로 내려받아 이 폴더에 소스만 풀어 줘.
이미 모두의 책공방이 있으면 그대로 사용하고, 그 외의 폴더라면 아무것도 바꾸지 말고 멈춰 줘.
기존 작업은 보존하고, 기본 샘플만 새 책으로 바꿔 제목과 저자는 ‘미정’으로, 본문은 바로 고쳐 쓸 첫 문장 한 줄로 설정해 줘.
실행 환경을 준비해 로컬 서버를 켜고 책이 열리는지 확인한 뒤, 접속 링크와 첫 문장을 고쳐 저장하는 방법을 알려 줘.
```

접속 링크를 열고 **Edit → 원문 편집 → 첫 문장 클릭 → 문장 수정 → 적용하기** 순서로 진행하세요. 수정한 내용은 현재 브라우저에 저장됩니다.

## 직접 실행하기

1. [이 템플릿으로 내 저장소 만들기](https://github.com/fliklab/modu-book-studio/generate)를 엽니다.
2. 생성한 저장소를 내려받고 Node.js 22 이상에서 실행합니다.

```sh
npm ci
npm run dev
```

3. 터미널에 표시된 주소(기본값 [http://localhost:3000](http://localhost:3000))를 엽니다.
4. `content/book.json`에서 책 제목, 저자, 원고, 스타일, 재료를 바꿀 수 있습니다. 화면에서 먼저 쓰려면 **Edit → 원문 편집**을 누르고 본문 문장을 클릭해 바꾼 뒤 **적용하기**를 누릅니다.

별도 API 키나 데이터베이스 없이 실행됩니다.

## 무엇을 만들 수 있나요?

표지와 Markdown/MDX 원고를 넣고, 읽는 방식까지 직접 디자인하세요. 한 페이지 또는 양쪽 페이지로 읽고, Fumadocs 문서 화면에서 편집하고, 원고의 재료를 연결 그래프로 탐색합니다.

- MD/MDX로 쓰는 에세이, 학습 자료, 연구 노트, 개인 매뉴얼
- 앞·뒷표지, 날개, 출간정보, 책등을 갖춘 한 권의 책
- 판형·서체·크기·줄간격·여백·테마를 바꾸는 독서 화면
- 한 페이지 / 양쪽 페이지 / 겉장 펼침, 책 인쇄와 PDF 저장
- 목록과 연결 그래프로 탐색하는 노트, 참고 링크, 직접 인용
- Git 저장소에 적용할 수 있는 변경사항 `.patch`

## 화면

| 경로 | 역할 |
| --- | --- |
| `/`, `/book/` | 책 읽기, Edit 문서 편집, EPUB 저장, 인쇄와 PDF 저장 |
| `/sources/` | 노트·참고 링크·인용의 목록, 검색, 관계 그래프 |

## Edit에서 원고 편집하기

**Edit**를 열면 문서 상단에서 **책 제목**, **부제**, **저자**, **출판사**, **발행 연도**를 바로 수정할 수 있습니다. **표지 올리기** 또는 **표지 교체**로 표지를 바꾸고, **본문 서체**에서 본문 글꼴을 고릅니다.

- **원문 편집**을 누르고 본문의 챕터 제목, 문단, 인용문, 박스 제목과 내용, 이미지 캡션을 클릭해 수정합니다.
- **맨 앞에 단락 추가**, 본문 블록 아래의 **단락 추가**, **맨 끝에 단락 추가**로 원하는 위치에 단락을 넣습니다. 빈 원고에서는 **첫 단락 추가**를 누릅니다. **단락 삭제**를 누르고 확인하면 해당 단락이 삭제됩니다. 서식이 없는 일반 단락에서 `Enter`를 누르면 커서 위치에서 두 단락으로 나뉩니다.
- **본문 끝에 추가**에서 **+ 팁**, **+ 주의**, **+ 요약**을 누르면 원고 맨 끝에 해당 박스가 삽입됩니다. 추가된 박스의 제목과 내용을 바로 고칠 수 있습니다.

**편집 마치기**로 문서 모습을 확인하고 **적용하기**를 눌러 원고를 현재 브라우저에 저장합니다.

## 종이책 스타일 설정

기본값은 **국판 A5 · 나눔명조 · 11pt · 줄간격 175% · 여백 18mm**입니다. 우측 하단 설정 패널의 **종이책 추천 설정**에서 에세이·수필, 소설·인문, 작은 에세이·시집, 실용서·교재, 큰 글씨 중 하나를 선택하면 판형·서체·크기·행간·여백이 함께 적용됩니다.

판형과 여백은 mm, 본문 글자 크기는 pt로 조정합니다. 화면에서는 종이 전체가 보이도록 축소됩니다. 본명조 계열 Noto Serif KR과 본고딕 계열 Noto Sans KR도 선택할 수 있습니다. [조사 근거, 설정표와 인쇄 시 유의점](docs/print-typography.md)을 참고하세요.

서체 목록에서 **기기 설치**로 표시되는 마루 부리, 나눔고딕, KoPub World 바탕·돋움은 해당 기기에 설치된 글꼴을 사용합니다. 해당 서체가 없으면 대체 서체로 표시됩니다. [KoPub 사용 조건과 설치 안내](docs/kopub.md)를 참고하세요.

## EPUB 저장

편집 중이라면 **적용하기**를 누른 뒤 **책으로 읽기**로 돌아가세요. 읽기 화면에서 **인쇄** 옆의 **EPUB**을 누르면 현재 적용된 책을 브라우저에서 EPUB 3 파일로 내려받습니다. 제목으로 목차가 만들어지고, 글자 크기와 화면에 따라 줄과 쪽이 바뀝니다. 편집용 재료 목록은 포함되지 않습니다.

표지와 본문 이미지는 파일에 담겨 오프라인에서도 보입니다. 외부 서버에서 이미지 가져오기를 차단하면 저장이 중단됩니다. 안내된 이미지를 `public/`에 넣고 원고에 `/사진.png`처럼 경로를 적거나 표지를 직접 올린 뒤 다시 시도하세요.

## 책 인쇄와 PDF 저장

1. 읽기 화면에서 **인쇄**를 누릅니다.
2. **책 인쇄 · PDF 저장**에서 종이 한 장에 **1쪽씩** 또는 **2쪽씩**을 선택합니다. 표지를 포함한 책 전체가 배치됩니다.
3. **인쇄 창 열기**를 누르고 브라우저 인쇄 미리보기에서 배치를 확인합니다. 용지에 맞게 배율을 조정하고 배경 그래픽을 켭니다. 파일로 보관하려면 **PDF로 저장**을 선택합니다.

## 편집한 책을 저장소에 반영하기

**적용하기**를 누르면 diff 패널이 열립니다. **diff 복사하기** 또는 **.patch 파일 저장**으로 변경을 가져갈 수 있습니다. 공유할 책을 바꾸려면 변경을 저장소에 반영하고 다시 빌드·배포하세요.

1. Edit에서 **적용하기 → .patch 파일 저장**을 누릅니다.
2. 이 사이트를 빌드한 버전의 저장소에서 실행합니다.

```sh
git apply --check /path/to/book-changes.patch
git apply /path/to/book-changes.patch
npm test
npm run build
git add content/book.json
git commit -m "Update my book"
```

patch의 대상은 **`content/book.json` 한 파일**입니다. 원고, 책 정보, 겉장 이미지, 설정, 재료를 함께 담습니다. diff는 마지막 버튼 클릭 시점이 아니라 **현재 사이트 빌드에 포함된 원본**을 기준으로 누적 생성됩니다. 같은 patch를 두 번 적용하거나 원본 파일이 달라지면 `git apply --check`가 실패할 수 있습니다. 이 경우 변경을 검토하고 최신 원본에서 다시 편집하세요.

GitHub 저장소에 patch를 직접 적용하는 기능은 아직 구현하지 않았습니다. 현재는 복사·파일 저장과 수동 적용을 지원합니다. [개발 계획](docs/ROADMAP.md)을 참고하세요.

## 책 파일 구조

```text
content/book.json          # 배포할 책의 단일 원본
app/book/studio.tsx        # 읽기 / Edit / 스타일·페이지 패널
app/book/content.tsx       # MD/MDX 파서와 콘텐츠 컴포넌트
app/book/structure.ts      # 책 구성과 양쪽 페이지 계산
app/book/parts.tsx         # 표지·날개·출간정보·책등
app/book/patch.ts          # 원본과 비교한 unified diff 생성
app/book/diff-panel.tsx    # diff 확인·복사·파일 저장
app/sources/              # 재료 목록과 인터랙티브 그래프
public/                  # 책에서 참조할 이미지
```

`content/book.json`의 주요 키:

- `version`: 현재 `1`
- `book`: 제목·저자·출판사·원고·겉장 정보
- `settings`: 판형·폰트·줄간격·테마·보기 방식
- `sources`: 노트·링크·인용과 연결, 그래프 위치

`book.source`는 Markdown 또는 MDX 문자열이며 `book.format`을 `md` 또는 `mdx`로 설정합니다. `sources`를 빈 배열로 두면 빈 재료 목록에서 시작합니다. 샘플 책과 저자는 기능 설명을 위한 가상 예시이며, 예시 인용문은 이 샘플 원고의 문장입니다.

## MDX 컴포넌트

`#`는 챕터, `##`는 소챕터입니다. 일반 본문, 강조, 인용, 목록, 코드, 표, 링크와 이미지를 사용할 수 있습니다. MDX에서는 다음 컴포넌트를 import 없이 사용할 수 있습니다.

```mdx
<Chapter>첫 번째 챕터</Chapter>

<Section>작은 이야기</Section>

본문을 작성합니다.

<Callout title="기억할 점">
여기에 참고 내용을 작성합니다.
</Callout>

<Figure
  src="/my-photo.jpg"
  alt="사진 설명"
  caption="그림 1. 사진의 캡션"
/>
```

팁·주의·요약 박스는 MDX에서 `<Callout>`의 `type`에 `tip`, `warning`, `summary`를 지정합니다. Markdown에서는 인용문 첫 줄의 제목 앞에 `[!TIP]`, `[!WARNING]`, `[!SUMMARY]` 중 하나와 공백을 넣습니다.

이미지는 `public/` 파일의 루트 경로나 접근 가능한 웹 URL을 사용합니다. 업로드한 MDX는 콘텐츠로 파싱하며 JavaScript 표현식, 임의 HTML, 외부 import를 실행하지 않습니다. 컴포넌트 속성은 문자열로 작성합니다.

## 저장과 이미지

- 책과 재료는 현재 브라우저의 localStorage에 저장됩니다. 서버 동기화는 없습니다.
- **책 내보내기**로 전체 JSON을 보관하고, 다른 브라우저의 **불러오기**로 복원할 수 있습니다.
- 겉장 이미지는 개별 2MB, MD/MDX 원고는 4MB, 책 JSON은 32MB까지 불러올 수 있습니다.
- 이미지가 많아 브라우저 저장 한도를 넘으면 저장 오류가 표시됩니다. JSON을 내보내 보관하세요.
- 업로드한 표지 이미지는 data URL로 JSON과 patch에 포함됩니다. 공개 저장소에 반영할 때는 공개할 수 있는 이미지·원고를 사용하세요.
- 이전 책 JSON은 새 겉장 필드를 비워 둔 상태로 호환됩니다.
- `content/book.json`을 바꿔도 같은 주소의 기존 브라우저 편집본이 우선 표시됩니다. 기존 편집본을 보존하면서 새 원본을 확인하려면 별도 브라우저 프로필에서 여세요.

## 검사와 배포

```sh
npm test
npm run typecheck
npm run build
```

빌드 결과는 `out/`에 생성되는 정적 사이트입니다. Next.js를 지원하는 호스팅 또는 정적 호스팅의 도메인 루트에 배포할 수 있습니다. 기본 구성은 `/book/`, `/sources/` 같은 루트 경로를 사용하며 서브디렉터리 배포는 별도 경로 설정이 필요합니다.

GitHub Actions는 push와 pull request에서 테스트와 프로덕션 빌드를 실행합니다. 별도 인증 토큰은 필요하지 않습니다.

## 기술과 라이선스

Next.js, React, Fumadocs, unified/remark, jsdiff로 만들었습니다. 그래프는 SVG 기반이며 별도 그래프 서비스가 필요하지 않습니다. 웹 서체는 외부 CDN에서 로드하며 오프라인 사용이 필요하면 직접 호스팅하도록 바꿀 수 있습니다.

코드와 샘플 콘텐츠는 [MIT License](LICENSE)로 배포합니다. 사용한 라이브러리와 서체에는 각각의 라이선스가 적용됩니다. 기여는 [CONTRIBUTING.md](CONTRIBUTING.md)를 참고하세요.

---

**English:** Modu Book Studio is an MIT-licensed, single-book website template. Use this template, run `npm ci && npm run dev`, and replace `content/book.json` with your own book. It includes a paginated reader, facing-page and jacket views, a Fumadocs editor, a source graph, and downloadable Git-compatible patches. Browser edits are local; commit changes to the snapshot and redeploy to publish them. Direct GitHub patch application is planned, not implemented.
