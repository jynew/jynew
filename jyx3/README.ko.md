[English](./README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · **한국어**

# 《군협전, 기동!》 · 무협 RPG 콘텐츠 플랫폼 및 XiaStart STUDIO 편집기

**`jyx3/`** 는 `jynew` 프로젝트의 **유일한 활성 워크스페이스**로, **Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** 기반의 WYSIWYG 편집기를 내장한 무협 RPG 콘텐츠 플랫폼입니다. 동결 아카이브된 `jyx2` 의 모든 경험을 브라우저와 경량 네이티브 앱에서 1:1 재현합니다.

## 핵심 특징

- **`jyx2` 전체 3D 실경, 애니메이션, 무기 장착, 무공 VFX 및 스토리 1:1 재현**
  - 읽기 전용 아카이브 [`../jyx2/`](../docs/JYX2_ARCHIVE.md) 에서 `146+` 3D 씬/NavMesh, `98` 종 3D 무공 VFX, 무기 장착 모델, 초상화/음원/UI/스크립트를 오프라인 추출.
  - [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts) 중심의 모듈형 Three.js 3D 엔진(15종 셰이더 모드, 8레이어 GPU 지형 조각, 적응형 DRS 렌더링).
  - **TypeScript 5 계층형 MOD SDK (`defineMod`) + 21종 노드 EventGraph**: 50종 강타입 훅, 선언형 커스텀 UI, `sdk.i18n` 지원.
- **전면 다국어(i18n) 아키텍처**
  - 외부 의존성 없는 순수 코어 다국어 엔진(`src/core/i18n/`)으로 **간체 중국어 · 번체 중국어 · English · 일본어 · 한국어** 완벽 지원.
  - 시작 시 OS / 브라우저 / Tauri 시스템 언어 자동 감지 초기화, 언어별 동적 청크 분할, 새로고침 없는 즉시 전환, MOD별 `locales/` 및 `sdk.i18n` 제공.
- **MOD 스토어 및 도킹형 WYSIWYG 제작 도구(XiaStart STUDIO)**
  - 내장 · 원격 · Steam 창작마당 · 로컬 다중 파일 프로젝트 지원, 전 모듈 Undo/Redo, Zod 실시간 진단 및 원클릭 **▶ 테스트 플레이**.

## 빠른 시작

```bash
cd jyx3
pnpm install
pnpm run import:jyx2         # 초상화, MOD별 음원, UI, 내장 MOD를 public/ 로 동기화
pnpm dev                     # 개발 서버 실행 (http://localhost:1420)
```

## 자주 쓰는 명령어

[강호기국](docs/AUTOCHESS_VISUAL_DESIGN.md)은 **2~8인 온라인 대전 예제**입니다. 무작위로 뽑힌 네 명 중 첫 협객을 선택합니다. 협객과 무공은 1레벨로 시작합니다. 같은 협객을 영입해 승급하거나 신병과 비급을 구입하고 은량을 모아 이자를 받거나 상점을 강화할 수 있습니다. 웹과 Steam의 로비가 나뉘며 아시아 서버가 전투와 순위를 계산합니다. [멀티플레이 모듈 안내](docs/MULTIPLAYER_MOD_MODULE.md)에서 방 생성, 참가, 재접속 및 전투 재생을 확인하세요.

`pnpm run build:local` → Steam (`sample`, `roguelike`, `autochess`)

`pnpm run build:all` → Web (`sample`, `roguelike`, `jyx2`, `autochess`)

```bash
pnpm run typecheck           # TypeScript 엄격 타입 검사
pnpm test                    # 전체 Vitest 단위 테스트 실행
pnpm run validate:mod        # MOD / 로컬 프로젝트 검증
pnpm run export:schema       # schemas/mod.schema.json 재출력
pnpm run generate:sdk-dts    # src/sdk/generatedSdkDts.ts 재생성
pnpm run build               # 기본 빌드 (sample + autochess)
pnpm run build:all           # 전체 내장 MOD 빌드 (sample + roguelike + jyx2 + autochess)
pnpm run optimize:dist       # Plan-A 웹 압축 (Meshopt + WebP + FFmpeg)
```

## 서드파티 오픈소스 구성요소 및 감사

본 프로젝트는 **`jynew`** 가 유지 관리하며 다음 오픈소스 구성요소에 기반합니다([`src/core/meta/openSourceCredits.ts`](src/core/meta/openSourceCredits.ts) 통합 관리):

| 분류 | 구성요소 | 라이선스 | 용도 |
| :--- | :--- | :--- | :--- |
| 런타임/3D | **[Three.js](https://threejs.org/)** (`three`) | MIT | 3D 씬 렌더링, 셰이더, 스켈레탈 애니메이션, VFX 및 기즈모 |
| 런타임/UI | **[React](https://react.dev/)** (`react`, `react-dom`, `scheduler`) | MIT | 게임 UI, MOD 스토어 및 XiaStart STUDIO UI 프레임워크 |
| 테이블 편집 | **[AG Grid Community](https://www.ag-grid.com/)** (`ag-grid-community`, `ag-grid-react`) | MIT | 게임 설정 테이블용 편집 가능 스프레드시트 엔진 |
| 스크립트 IDE | **[Monaco Editor](https://github.com/microsoft/monaco-editor)** (`monaco-editor`) | MIT | 내장 TypeScript 스크립트 IDE 및 언어 서비스 |
| 스크립트 실행 | **[Sucrase](https://github.com/alangpierce/sucrase)** (`sucrase`) | MIT | 브라우저 경량 TypeScript MOD 스크립트 즉시 트랜스파일 |
| 상태 관리 | **[Zustand](https://github.com/pmndrs/zustand)** (`zustand`) | MIT | 게임, Undo/Redo, 도킹 레이아웃 및 스토어 상태 관리 |
| 데이터 검증 | **[Zod](https://zod.dev/)** (`zod`) | MIT | MOD Schema 정의, 교차 테이블 검증 및 JSON Schema 내보내기 |
| 아이콘 | **[Lucide Icons](https://lucide.dev/)** (`lucide-react`) | ISC | 에디터 및 UI 벡터 아이콘 라이브러리 |
| 크로스 플랫폼 | **[Tauri v2 & Serde](https://v2.tauri.app/)** (`@tauri-apps/api`, `tauri`, `tauri-plugin-opener`, `serde`, `serde_json`) | Apache-2.0 OR MIT | 데스크톱/모바일 네이티브 셸 및 로컬 IPC |
| 데스크톱 HTTP | **[reqwest](https://github.com/seanmonstar/reqwest)** (`reqwest`) | Apache-2.0 OR MIT | PC Steam 창작마당 메타데이터 조회 및 동기화 |
| 툴체인 | **[TypeScript](https://www.typescriptlang.org/)** (`Apache-2.0`) · **[Vite](https://vite.dev/)** (`MIT`) · **[Tailwind CSS](https://tailwindcss.com/)** (`MIT`) · **[Vitest](https://vitest.dev/)** (`MIT`) · **[tsx](https://tsx.hirok.io/)** (`MIT`) · **[Wasmoon](https://github.com/ceifa/wasmoon)** (`MIT`) · **[meshoptimizer](https://github.com/zeux/meshoptimizer)** (`MIT`) · **[sharp](https://sharp.pixelplumbing.com/)** (`Apache-2.0`) · **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** (`GPL-3.0-or-later`, 오프라인 빌드 전용) | 좌측 참조 | 타입 검사, 번들링, CSS, 테스트 및 오프라인 에셋 압축 |
