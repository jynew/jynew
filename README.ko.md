<div align="center">

[English](./README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · **한국어**

# 《군협전, 기동!》

**무협 RPG 콘텐츠 플랫폼 · 「XiaStart STUDIO」 편집기 내장**

<br/>

<a href="https://jynew.github.io/jynew/"><img src="./docs/images/readme/play-ko.svg" alt="온라인 플레이" width="270" /></a>
<a href="https://jynew.github.io/jynew/#/editor/xiastart-roguelike"><img src="./docs/images/readme/studio-ko.svg" alt="XiaStart STUDIO 온라인 편집" width="270" /></a>
<a href="https://store.steampowered.com/app/2098790/"><img src="./docs/images/readme/steam-ko.svg" alt="Steam에서 받기" width="270" /></a>

[![활성 워크스페이스](https://img.shields.io/badge/%F0%9F%9A%80_%ED%99%9C%EC%84%B1_%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-jyx3%2F-16a34a?style=for-the-badge)](./jyx3/README.ko.md)
[![레거시 아카이브](https://img.shields.io/badge/%F0%9F%93%9C_%EA%B5%AC%EB%B2%84%EC%A0%84_%EC%95%84%EC%B9%B4%EC%9D%B4%EB%B8%8C-jyx2%2F_(Unity_%EB%8F%99%EA%B2%B0)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8_%EB%9D%BC%EC%9D%B4%EC%84%A0%EC%8A%A4_%2B_%EC%BB%A4%EB%AE%A4%EB%8B%88%ED%8B%B0_%EC%97%90%EC%85%8B_%EB%9D%BC%EC%9D%B4%EC%84%A0%EC%8A%A4-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub Sponsors](https://img.shields.io/badge/%ED%9B%84%EC%9B%90%ED%95%98%EA%B8%B0-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/chenggongchina)
[![Afdian](https://img.shields.io/badge/%EC%9E%90%EB%B0%9C%EC%A0%81_%ED%9B%84%EC%9B%90-Afdian-b91c1c)](https://ifdian.net/a/jynew)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

<br/>

[공식 내장 MOD](#공식-내장-4대-mod) · [XiaStart STUDIO](#xiastart-studio) · [기술 아키텍처](#기술-아키텍처) · [빠른 시작](#빠른-시작) · [레거시 버전](#레거시-버전-jyx2) · [문서 안내](#문서-안내) · [오픈소스 감사](#서드파티-오픈소스-구성요소-및-감사)

</div>

---

**《군협전, 기동!》 (`jynew`)** 는 고전 DOS 무협 게임 《김용군협전》에 경의를 표하며 커뮤니티가 자발적으로 개발하는 무료 **편집기를 내장한 무협 RPG 콘텐츠 플랫폼**입니다.

**Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** 기반으로 전면 재구축되어, 기존 Unity 완결판(`jyx2`)의 모든 3D 실경, 협객, 무공, 스토리를 웹 브라우저와 경량 네이티브 앱에서 1:1 재현합니다. 공식 WYSIWYG 제작 도구 **「XiaStart STUDIO」** 를 내장했으며, **간체 중국어 · 번체 중국어 · English · 일본어 · 한국어** 전면 다국어 지원(OS 언어 자동 감지 및 초기화)을 제공합니다.

> [!TIP]
> **무설치 온라인 플레이**: 클라이언트나 Unity 설치 없이 **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** 에 접속해 모든 내장 3D 무협 MOD를 즉시 즐길 수 있습니다.

---

## 공식 내장 4대 MOD

웹 버전에는 아래 네 작품이 포함됩니다. Steam의 기본 구성은 《도성잔혼전》, 《무한 로그라이크 무협 DEMO》, 《강호기국》입니다.

### 1. 《김용군협전 3D 리메이크》 `jyx2-remake`

원작 **하락 공작실(河洛工作室)** 《김용군협전》. 오픈월드 강호 모험을 1:1 복원: **85개 3D 실경 및 대지도**, **320명의 협객**, **98종 무공 이펙트**, **203종 아이템·비급**, **140회 전술 전투**, **1,020편 이상의 스토리**, 그리고 클래식 **14권 천서 메인 퀘스트**를 수록했습니다.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="김용군협전 3D 리메이크 공식 키 비주얼" width="100%" /><br/>
      <sub><b>공식 키 비주얼</b><br/>원작: 하락 공작실 · 수묵 군협 일러스트</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D 강호 대지도 (무당파 랜드마크)" width="100%" /><br/>
      <sub><b>3D 강호 대지도</b><br/>지형 밀착 문파 랜드마크, 고해상도 지형 및 수묵 탐색 HUD</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="하락 객잔 3D 야경 탐색" width="100%" /><br/>
      <sub><b>하락 객잔 · 야경 씬</b><br/>따뜻한 등불 조명, 반딧불 파티클 및 카툰 윤곽 캐릭터</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="무당파 3D 주간 씬" width="100%" /><br/>
      <sub><b>무당파 · 주간 씬</b><br/>돌다리 지형 정합, 흩날리는 꽃잎 및 실시간 그림자</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="설원 송림 3D 전술 전투 (호비전)" width="100%" /><br/>
      <sub><b>설원 전술 전투 · 호비전</b><br/>수묵 전술 HUD, 강설 분위기 및 적 공격 범위 미리보기</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-liupai-vfx.webp" alt="광명정 24인 대규모 3D 전술 전투 및 무공 VFX" width="100%" /><br/>
      <sub><b>광명정 24인 난전 · 육대문파 결전</b><br/>6협객 vs 육대문파, 3D 무기 장착 및 실시간 무공 이펙트</sub>
    </td>
  </tr>
</table>

### 2. 《도성잔혼전》 `jyx2-sample-ducheng`

공식 오리지널 추리 무협 샘플 캠페인(3–4시간): 어린 거지의 몸에 영혼이 깃든 막교산장 장주 **막천림(莫穿林)** 이 되어 7일간 **21개 3D 실경**을 누비며 동료를 모으고 무공을 익혀 자신의 죽음에 얽힌 진실을 파헤칩니다(멀티 엔딩, **249편 스토리**, 전용 사운드트랙 포함).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="도성잔혼전 공식 포스터" width="100%" /><br/>
      <sub><b>공식 키 비주얼</b><br/>막교의 한 · 7일간의 진실 추적</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="도성잔혼전 3D 스토리 대화" width="100%" /><br/>
      <sub><b>막천림 거처 · 스토리 대화</b><br/>반투명 영혼 셰이더 및 화선지 수묵 초상화 대화창</sub>
    </td>
  </tr>
</table>

### 3. 《무한 로그라이크 무협 DEMO》 `xiastart-roguelike`

무명 산곡 자동 전술 타워 등반 빌드 MOD: **26종 전장**, **320명 협객 풀**, **98종 무공**을 제공하며, 순수 TypeScript MOD SDK로 구현된 **북추의 3택1 카드 드래프트** 및 회차 연동 수묵 업적 패널 **「무명곡 · 기운각」**을 탑재했습니다.

<p align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="무한 로그라이크 무협 DEMO 공식 배너" width="100%" /><br/>
  <sub><b>《무한 로그라이크 무협 DEMO》</b> · 백장 덱빌딩 · 무한 등반 · 자동 전술 시련</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="북추 전투 후 3택1 드래프트" width="100%" /><br/>
      <sub><b>북추의 전후 3택1 드래프트</b><br/>선언형 MOD 커스텀 UI: 신병 / 비급 / 호협 중 선택</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="무명곡 기운각 수묵 업적 패널" width="100%" /><br/>
      <sub><b>무명곡 · 기운각</b><br/>사용자 정의 데이터 테이블 기반 수묵 업적 및 통계 두루마리</sub>
    </td>
  </tr>
</table>

### 4. 《강호기국 · 멀티플레이 오토 체스》 `jianghu-auto-chess`

**2~8인 온라인 대전**입니다. 홈에서 강호기국을 열고 멀티플레이 로비에서 방을 만들거나 참가해 준비하세요. 첫 라운드에는 무작위로 뽑힌 협객 네 명이 모두에게 똑같이 제시됩니다. 각자 한 명을 고르며 다른 사람과 같은 협객을 골라도 됩니다. 모든 협객과 기본 무공은 1레벨로 시작합니다.

준비 시간은 **라운드마다 55초**입니다. 2라운드부터 모두의 상점에 같은 협객, 신병, 비급이 등장하며 재고는 각자 따로 관리됩니다. 같은 협객을 다시 영입하면 별이 하나 늘어납니다. 은량을 모아 이자를 받거나 상점을 강화해 최대 네 명까지 출전시킬 수 있습니다. 진형을 확정하면 3D 자동 전투가 시작됩니다. 명성이 0이 되면 탈락하며 아시아 서버가 최대 10라운드 안에 순위를 정합니다.

![Jianghu Auto Chess](./jyx3/public/assets/mods/autochess-banner.webp)

<table>
  <tr>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-draft.webp" alt="네 명 중 첫 협객 선택" width="100%" /><br/><sub>네 명 중 첫 협객 선택</sub></td>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-battle.webp" alt="3D 자동 전투" width="100%" /><br/><sub>3D 자동 전투</sub></td>
  </tr>
</table>

웹과 Steam은 별도의 로비를 사용합니다. Steam에서는 각자 다른 계정으로 로그인하세요. 접속이 끊기면 로비에서 다시 참가할 수 있습니다.

[웹에서 플레이](https://jynew.github.io/jynew/#/title/jianghu-auto-chess) · [이용 방법 및 스크린샷(중국어)](./jyx3/docs/AUTOCHESS_VISUAL_DESIGN.md) · [MOD 소스](./jyx3/builtin-mods/jianghu-auto-chess) · [멀티플레이 구현 안내(중국어)](./jyx3/docs/MULTIPLAYER_MOD_MODULE.md)

---

## XiaStart STUDIO

**XiaStart STUDIO** 는 《군협전, 기동!》에 내장된 공식 WYSIWYG 3D 무협 제작 스위트입니다. 홈 화면의 **「제작 도구」** 또는 로컬 프로젝트 열기를 통해 즉시 실행할 수 있으며, Unity나 유료 플러그인 없이 전 모듈 Undo/Redo, Zod Schema 실시간 진단, 원클릭 **▶ 테스트 플레이**를 지원합니다.

<p align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="XiaStart STUDIO 공식 3D 무협 제작 스위트 개요" width="100%" /><br/>
  <sub><b>XiaStart STUDIO</b> · 공식 3D 무협 MOD 제작 워크벤치</sub>
</p>

### 6대 핵심 기능

| 모듈 | 주요 특징 |
| :--- | :--- |
| **01 · AI 친화 프로젝트** | 온라인 MOD를 원클릭으로 다중 파일 로컬 프로젝트로 복제, `AGENTS.md` / `ai-context.json` / `.jyx3/jyx3.d.ts` 자동 생성 및 디스크 새로고침 |
| **02 · 3D 씬 워크벤치** | Unity 스타일 6패널 도킹 IDE 및 5종 레이아웃 프리셋, 비파괴 오버라이드, 이동 가능 영역 브러시, 8레이어 GPU 지형 조각, 실시간 후처리 |
| **03 · 전술 전장 편집기** | 3D 무대 위에서 이동 칸 / 장애물 / 아군·적군 스폰 지점을 직접 칠하고 원판 그리드 가져오기 및 원클릭 `6v6` 자동 배치 지원 |
| **04 · TypeScript 5 IDE** | Monaco 에디터 및 `defineMod` 계층 SDK 내장, **50종 강타입 훅**, 선언형 커스텀 UI 패널, 정적/샌드박스 이중 검증 |
| **05 · AG Grid 설정 허브** | 캐릭터/무공/아이템/전투/상점 5개 기본 테이블과 사용자 정의 테이블 통합 편집, Excel 클립보드 호환 및 `CSV / ZIP` 일괄 동기화 |
| **06 · 에셋 센터 및 배포** | **933종 이상** 3D/VFX/초상화/오디오 에셋 통합 관리, 16:9 커버 비주얼 스튜디오 및 PC **Steam 창작마당** 배포 지원 |

### 워크벤치 스크린샷

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="XiaStart STUDIO 3D 씬 편집기" width="100%" /><br/>
      <sub><b>3D 씬 워크벤치</b><br/>도킹 패널, 실경 피킹 및 실시간 조명 후처리</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="XiaStart STUDIO 3D 전술 전장 편집기" width="100%" /><br/>
      <sub><b>3D 전술 전장 편집기</b><br/>실경 그리드 브러시, 원판 그리드 불러오기 및 자동 6v6 배치</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="XiaStart STUDIO Monaco TypeScript 5 스크립트 IDE" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 스크립트 IDE</b><br/><code>defineMod</code> SDK, 50종 훅 및 샌드박스 실행 검증</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="XiaStart STUDIO 게임 로직 설정 허브 (AG Grid)" width="100%" /><br/>
      <sub><b>게임 로직 설정 허브 (AG Grid)</b><br/>내장 + 사용자 정의 테이블, Excel 연동 및 CSV/ZIP 동기화</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="XiaStart STUDIO 통합 에셋 센터" width="100%" /><br/>
      <sub><b>통합 에셋 센터 (933+)</b><br/>3D 모델 / 98종 전투 VFX / 초상화 / 오디오 일괄 미리보기 및 가져오기</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="XiaStart STUDIO 프로젝트 설정 및 커버 스튜디오" width="100%" /><br/>
      <sub><b>프로젝트 설정 및 커버 스튜디오</b><br/>MOD 메타데이터, 16:9 커버 미리보기 및 Schema 실시간 진단</sub>
    </td>
  </tr>
</table>

---

## 기술 아키텍처

```mermaid
flowchart LR
  Sources["MOD 데이터 소스<br/>내장 · Steam · 원격 · 로컬"] --> Store["Zustand 상태 계층<br/>mod / game / editor"]
  Store --> UI["React 19 + Tailwind v4<br/>스토어 · 플레이 · XiaStart STUDIO"]
  Store --> Core["src/core 헤드리스 코어<br/>Zod · 전술 · TS5 SDK · i18n"]
  Store --> Engine["src/engine 3D 엔진<br/>Three.js · 지형 · VFX"]
  Store --> Platform["src/platform 크로스 플랫폼<br/>Web · Tauri v2 (Rust)"]
```

- **순수 코어 로직 분리**: `jyx3/src/core/`는 렌더링 및 DOM 의존성이 없으며, Zod를 단일 진실 공급원으로 삼아 [`mod.schema.json`](./jyx3/schemas/mod.schema.json)을 자동 내보내기하고 **64개 이상의 Vitest 스위트**로 검증합니다.
- **전면 다국어(i18n) 엔진**: 외부 의존성 없는 순수 코어 다국어 시스템으로 **간체 중국어, 번체 중국어, English, 일본어, 한국어**를 완벽 지원하며 OS/브라우저/Tauri 로케일 자동 감지, 언어별 동적 청크 분할, MOD 단위 `locales/` 및 `sdk.i18n`을 제공합니다.
- **AI 네이티브 다중 파일 MOD 형식**: `mod.manifest.json`, `data/`, `scenes/`, `events/`, `scripts/**/*.ts`, `locales/`, `assets/`로 구조화되며 `pnpm run mod:project apply-patch`를 통해 검증된 증분 패치를 적용합니다.
- **경량 크로스 플랫폼 배포**: GitHub Pages / Cloudflare Pages 정적 웹 배포(Plan-A 압축) 및 Tauri v2 네이티브 앱(Win / macOS / Linux / Android / iOS)을 지원합니다.

---

## 빠른 시작

모든 활성 개발 및 명령어는 [`jyx3/`](./jyx3/) 디렉터리에서 실행합니다:

```bash
# 1. 저장소 클론 및 jyx2 읽기 전용 훅 활성화
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. 활성 워크스페이스 이동 및 의존성 설치
cd jyx3
pnpm install

# 3. 읽기 전용 아카이브 ../jyx2/ 에서 초상화, 음원, UI, MOD 데이터를 public/ 로 동기화
pnpm run import:jyx2

# 4. 개발 서버 실행 (http://localhost:1420 접속)
pnpm dev
```

<details>
<summary><b>자주 쓰는 검증, 에셋 추출 및 멀티 플랫폼 빌드 명령어</b></summary>
<br/>

```bash
# jyx3/ 디렉터리에서 실행
pnpm run typecheck             # TypeScript 엄격 타입 검사
pnpm test                      # 전체 Vitest 단위 테스트 실행
pnpm run validate:mod          # MOD / 로컬 프로젝트 Schema 검증
pnpm run build                 # 기본 빌드 (sample + autochess)
pnpm run build:all             # 전체 내장 MOD 빌드 (sample + roguelike + jyx2 + autochess + Plan-A 압축)
pnpm run deploy:pages          # GitHub Pages 원클릭 배포
pnpm run tauri:dev             # Tauri v2 데스크톱 개발 모드 실행
pnpm run tauri:build           # Windows / macOS / Linux 네이티브 설치 파일 빌드
```

자세한 내용은 [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) 및 [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md)를 참고하세요.

</details>

---

## 레거시 버전 (jyx2)

> [!NOTE]
> 《군협전, 기동!》 이전에 **Unity 2022.3 LTS**로 완성된 초대 버전 **`jyx2`** 는 현재 **공식 완결 및 읽기 전용 아카이브로 동결**되어 《군협전, 기동!》의 1:1 게임플레이 대조 및 오프라인 리소스 추출 원본 역할을 수행합니다.

| 아카이브 항목 | 설명 |
| :--- | :--- |
| **[`jyx2/README.md`](./jyx2/README.md)** | 원판 `jyx2` 전체 홈페이지(중영 병기), 원본 스크린샷 및 완료 목록 |
| **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | `jyx2/` 아카이브 안내 및 C# / 전술 / xLua / UGUI / MOD 리소스 1:1 대조표 |
| **기존 배포 채널** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store (중국 본토 외)](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [구버전 Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| **기존 참고 자료 및 아트 원본** | [Feishu 개발자 매뉴얼](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [영상 튜토리얼](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [아트 소스 `jynew_art`](https://github.com/jynew/jynew_art) |

---

## 문서 안내

| 레벨 | 문서 | 용도 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | 저장소 경계, `jyx2/` 읽기 전용 규칙 및 AI 작업 라우팅 |
| **Level 1** | [`jyx3/README.ko.md`](./jyx3/README.ko.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | 《군협전, 기동!》 시작 가이드, 계층 아키텍처 및 확장 레시피 |
| **Level 2** | [`CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) · [`MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | RPG/전술 코어, 스크립트 이벤트, 세이브 격리 및 MOD Schema |
| **Level 2** | [`ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) · [`ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | Three.js 셰이더/지형/VFX 및 오프라인 리소스 압축 파이프라인 |
| **Level 2** | [`EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) · [`TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | MOD 스토어, XiaStart STUDIO, 로컬 프로젝트 및 테스트 규범 |
| **Level 2** | [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | 정적 웹 배포 및 PC / Android / iOS (Tauri v2) 패키징 |

---

## 서드파티 오픈소스 구성요소 및 감사

《군협전, 기동!》 (`jynew`)는 아래의 훌륭한 오픈소스 프로젝트들을 기반으로 구축되었습니다. 모든 원작자와 기여자분들께 깊이 감사드립니다. 전체 크레딧은 [`openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts)에서 통합 관리되며 앱 내 **「도움말 → 에디터 정보」** 및 타이틀 화면 **「버전 정보」**에 함께 표시됩니다.

### 코어 런타임 및 에디터

| 구성요소 | 패키지 | 라이선스 | 용도 |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3D 씬 렌더링, 셰이더, 스켈레탈 애니메이션, 파티클 VFX 및 기즈모 |
| **[React](https://react.dev/)** | `react` / `react-dom` / `scheduler` | MIT | 게임 실기 UI, MOD 스토어 및 XiaStart STUDIO 인터페이스 프레임워크 |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | 게임 로직 설정 허브용 편집 가능 스프레드시트 엔진 |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | 내장 VS Code급 TypeScript 스크립트 IDE 및 자동 완성 |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | 브라우저 경량 TypeScript MOD 스크립트 즉시 트랜스파일 런타임 |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | 게임 런타임, Undo/Redo, 도킹 레이아웃 및 스토어 상태 관리 |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD Schema 정의, 교차 테이블 검증 및 JSON Schema 내보내기 |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | 에디터 툴바, 메뉴바 및 UI 벡터 아이콘 라이브러리 |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | 데스크톱·모바일 네이티브 경량 셸 및 로컬 프로젝트 IPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | PC 로컬 Steam 창작마당 메타데이터 조회 및 카탈로그 동기화 |

### 빌드, 테스트 및 오프라인 에셋 툴체인

| 구성요소 | 패키지 | 라이선스 | 용도 |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | 전체 정적 타입 검사, SDK 타입 생성 및 스크립트 컴파일 검증 |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | 로컬 개발 서버, HMR 및 프로덕션 청크 번들링 |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | 에디터 및 인터페이스 유틸리티 CSS 스타일 시스템 |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | 헤드리스 코어 도메인 및 3D 엔진 자동 단위 테스트 프레임워크 |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | 오프라인 CLI 도구, MOD 검증 및 에셋 추출 파이프라인 실행기 |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM 가상 머신 (구 JYX2 Lua 오프라인 마이그레이션 대조) |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | 오프라인 웹 배포 Plan-A 3D GLB 메시 압축 최적화 |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | 오프라인 텍스처, 초상화 및 배너 WebP 압축 변환 |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | 오프라인 빌드 시 BGM/SFX 오디오 트랜스코딩 (런타임 미포함) |

---

## 후원자 명단

이 프로젝트의 핵심 기능, 내장 작품 및 **XiaStart STUDIO**는 영구 무료입니다. 자발적 후원은 지속적인 개발과 필수 인프라 유지에 사용되며 후원자 명단은 이곳과 앱 내 정보 화면에 자동 동기화됩니다.

<!-- DONORS:START -->
<p align="center">
  <a href="https://github.com/sponsors/chenggongchina"><img src="https://img.shields.io/badge/GitHub_Sponsors-%EA%B8%80%EB%A1%9C%EB%B2%8C%20%ED%9B%84%EC%9B%90-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>
  <a href="https://ifdian.net/a/jynew"><img src="https://img.shields.io/badge/Afdian-WeChat%20Pay%20%2F%20Alipay-b91c1c?style=for-the-badge" alt="Afdian" /></a>
</p>

<p align="center"><sub>GitHub Sponsors 및 Afdian 신규 후원은 GitHub Actions를 통해 6시간마다 자동 동기화됩니다.</sub></p>

<details>
<summary><b>JYX2 개발 기간 후원자 명단 (2022-03 ~ 2023-02, 총 331명) — 클릭하여 펼치기</b></summary>

<p><sub>아래 후원자분들은 JYX2 개발 기간(2022-03-24 ~ 2023-02-02)에 WeChat Pay / Alipay를 통해 자발적으로 후원해 주셨습니다.</sub></p>

#### 특별 감사 · Tier 5 ($50+) (1)

<p><code>w&#42;i</code></p>

#### 핵심 후원자 · Tier 4 ($18+) (50)

<p><code>&#42;生</code> <code>S&#42;e ×2</code> <code>&#42;&#42;梁</code> <code>&#42;宇 ×4</code> <code>&#42;超 ×2</code> <code>&#42;&#42;昊</code> <code>&#42;学</code> <code>&#42;浩 ×2</code> <code>&#42;六</code> <code>&#42;龙 ×2</code> <code>A&#42;l</code> <code>s&#42;r</code> <code>&#42;羊</code> <code>&#42;重</code> <code>A&#42;e</code> <code>&#42;） ×2</code> <code>&#42;&#42;晨</code> <code>&#42;鸟</code> <code>&#42;一</code> <code>a&#42;t</code> <code>&#42;員</code> <code>赵壬</code> <code>&#42;星</code> <code>&#42;H</code> <code>&#42;&#42;搏</code> <code>&#42;克 ×2</code> <code>&#42;洛</code> <code>익명 후원자 ×2</code> <code>익명 후원자</code> <code>&#42;&#42;琛</code> <code>&#42;&#42;天</code> <code>&#42;健</code> <code>&#42;畔</code> <code>&#42;晨</code> <code>&#42;鑫</code> <code>H&#42;O</code> <code>&#42;岚</code> <code>&#42;欣</code> <code>&#42;搓</code> <code>k&#42;e</code> <code>&#42;雷</code> <code>&#42;&#42;清</code> <code>&#42;东</code> <code>&#42;哲</code> <code>&#42;誉</code> <code>&#42;&#42;纳</code> <code>&#42;&#42;洋</code> <code>G&#42;o ×2</code> <code>峻秀</code> <code>&#42;快</code></p>

#### 열정 후원자 · Tier 3 ($10+) (54)

<p><code>&#42;果</code> <code>&#42;湛</code> <code>&#42;师 ×2</code> <code>&#42;雅 ×2</code> <code>&#42;彪</code> <code>&#42;帆</code> <code>&#42;酱</code> <code>&#42;鱼</code> <code>旭明 ×3</code> <code>&#42;。 ×3</code> <code>&#42;昊</code> <code>&#42;哥 ×2</code> <code>&#42;气</code> <code>0&#42;0</code> <code>&#42;子 ×2</code> <code>&#42;舒</code> <code>&#42;琪</code> <code>&#42;圈</code> <code>익명 후원자</code> <code>&#42;剑</code> <code>c&#42;c</code> <code>V&#42;c</code> <code>&#42;乐 ×2</code> <code>&#42;&#42;宽</code> <code>&#42;月 ×2</code> <code>&#42;车</code> <code>&#42;源 ×3</code> <code>&#42;迪</code> <code>&#42;极</code> <code>&#42;&#39;</code> <code>&#42;奇</code> <code>&#42;胖</code> <code>&#42;少 ×2</code> <code>&#42;蛛</code> <code>O&#42;i</code> <code>&#42;岩</code> <code>&#42;冬</code> <code>&#42;啡</code> <code>V&#42;p</code> <code>&#42;羡</code> <code>&#42;春</code> <code>H&#42;n</code> <code>&#42;爹</code> <code>&#42;强</code> <code>&#42;云</code> <code>&#42;&#42;宇 ×2</code> <code>&#42;&#42;粱</code> <code>&#42;锴</code> <code>&#42;夜</code> <code>F&#42;n</code> <code>&#42;泰</code> <code>&#42;&#42;尘</code> <code>D&#42;R</code> <code>张友遵</code></p>

#### 따뜻한 후원 · Tier 2 ($6+) (76)

<p><code>&#42;聖</code> <code>&#42;蛟</code> <code>2&#42;5</code> <code>&#42;刚</code> <code>&#42;、</code> <code>&#42;剑</code> <code>&#42;科</code> <code>&#42;流</code> <code>&#42;虎</code> <code>&#42;&#42;臻</code> <code>&#42;鸣</code> <code>&#42;尧 ×2</code> <code>Z&#42;F</code> <code>&#42;伞</code> <code>&#42;念 ×2</code> <code>^&#42;^</code> <code>&#42;炳</code> <code>&#42;波</code> <code>&#42;凯</code> <code>&#42;手</code> <code>&#42;. ×2</code> <code>&#42;弦</code> <code>&#42;姆</code> <code>&#42;儿</code> <code>&#42;根</code> <code>&#42;盖 ×2</code> <code>&#42;🐍</code> <code>&#42;🐯</code> <code>&#42;良</code> <code>&#42; ×2</code> <code>&#42;虾</code> <code>&#42;人 ×2</code> <code>&#42;毅</code> <code>&#42;稳</code> <code>&#42;任</code> <code>&#42;西</code> <code>甄宇晨</code> <code>&#42;&#42;波</code> <code>&#42;醜</code> <code>&#42;&#42;群</code> <code>&#42;伟</code> <code>F&#42;o</code> <code>&#42;我</code> <code>&#42;限</code> <code>&#42;楼</code> <code>&#42;了 ×2</code> <code>&#42;&#42;举</code> <code>&#42;&#42;坚</code> <code>&#42;&#42;聪</code> <code>B&#42;u</code> <code>b&#42;a</code> <code>p&#42;l</code> <code>&#42;翔</code> <code>&#42;笑</code> <code>&#42;&#42;元</code> <code>&#42;鸭</code> <code>&#42;嵩</code> <code>&#42;瑞</code> <code>&#42;心</code> <code>&#42;蝉</code> <code>&#42;城</code> <code>&#42;君 ×2</code> <code>&#42;坤</code> <code>&#42;&#42;伟</code> <code>c&#42;</code> <code>&#42;鸿</code> <code>&#42;德</code> <code>&#42;Q</code> <code>&#42;菜</code> <code>&#42;格</code> <code>&#42;枫</code> <code>&#42;信</code> <code>&#42;栋</code> <code>&#42;&#42;越</code> <code>&#42;日</code> <code>&#42;&#42;彬</code></p>

#### 마음 후원 · Tier 1 ($1+) (150)

<p><code>O&#42;g</code> <code>摆&#42;5</code> <code>F&#42;h</code> <code>&#42;士</code> <code>&#42;朋</code> <code>y&#42;h</code> <code>S&#42;u</code> <code>&#42;&#42;益</code> <code>Q&#42;o</code> <code>&#42;&#42;言</code> <code>&#42;历</code> <code>&#42;照</code> <code>德&#42;7</code> <code>&#42;灼</code> <code>&#42;闹</code> <code>&#42;杰</code> <code>&#42;富</code> <code>&#42;响</code> <code>&#42;U</code> <code>&#42;头 ×2</code> <code>&#42;&#42;泉</code> <code>&#42;牛</code> <code>&#42;锁</code> <code>B&#42;. ×2</code> <code>&#42;违</code> <code>y&#42;l</code> <code>&#42;卜</code> <code>&#42;二</code> <code>&#42;文</code> <code>&#42;😎</code> <code>&#42;&#42;强</code> <code>李&#42;u</code> <code>h&#42;l</code> <code>S&#42;F</code> <code>&#42;庄</code> <code>&#42;辰</code> <code>&#42;辛</code> <code>&#42;洋</code> <code>&#42;y</code> <code>&#42;海</code> <code>&#42;佳</code> <code>&#42;磊</code> <code>S&#42;h</code> <code>&#42;瘋</code> <code>&#42;鸿</code> <code>&#42;&#42;明</code> <code>&#42;馍</code> <code>&#42;睡</code> <code>&#42;翼</code> <code>&#42;邢</code> <code>K&#42;n</code> <code>&#42;&#42;博</code> <code>&#42;&#42;农</code> <code>&#42;🍋</code> <code>&#42;呆</code> <code>&#42;默</code> <code>&#42;维</code> <code>&#42;羽</code> <code>익명 후원자</code> <code>&#42;蒙</code> <code>&#42;豆</code> <code>&#42;江</code> <code>&#42;&#42;静</code> <code>T&#42;w</code> <code>&#42;🍊</code> <code>익명 후원자</code> <code>中&#42;9</code> <code>&#42;曹</code> <code>能&#42;5</code> <code>王小宝</code> <code>&#42;成</code> <code>&#42;冯</code> <code>&#42;见</code> <code>&#42;&#42;巍</code> <code>&#42;&#42;欢</code> <code>&#42;&#42;玮</code> <code>&#42;尘</code> <code>&#42;呼</code> <code>&#42;&#42;文</code> <code>&#42;&#42;毅</code> <code>X&#42;.</code> <code>&#42;&#42;超</code> <code>&#42;贾</code> <code>&#42;杨</code> <code>l&#42;n</code> <code>&#42;勳</code> <code>&#42;&#42;泽</code> <code>&#42;🐵</code> <code>&#42;铁</code> <code>&#42;仁</code> <code>&#42;痕</code> <code>L&#42;M</code> <code>&#42;法</code> <code>M&#42;e</code> <code>&#42;&#42;林</code> <code>H&#42;g</code> <code>&#42;基 ×2</code> <code>&#42;妄</code> <code>&#42;白</code> <code>T&#42;a</code> <code>&#42;🚀</code> <code>&#42;&#42;军</code> <code>t&#42;o</code> <code>&#42;高 ×4</code> <code>&#42;&#42;庆 ×2</code> <code>N&#42;h</code> <code>R&#42;e</code> <code>&#42;铖</code> <code>&#42;&#42;杨</code> <code>&#42;台</code> <code>&#42;尔</code> <code>&#42;南</code> <code>H&#42;H</code> <code>{&#42;}</code> <code>&#42;&#42;飞</code> <code>&#42;钢</code> <code>&#42;宁</code> <code>&#42;波</code> <code>&#42;夫</code> <code>&#42;开</code> <code>&#42;郡</code> <code>&#42;&#42;儒</code> <code>A&#42;</code> <code>&#42;丽</code> <code>&#42;T</code> <code>&#42;黄</code> <code>v&#42;r</code> <code>&#42;風</code> <code>&#42;&#42;在</code> <code>&#42;&#42;柱</code> <code>m&#42;c</code> <code>&#42;糜</code> <code>&#42;研</code> <code>&#42;森</code> <code>&#42;舟</code> <code>F&#42;H</code> <code>&#42;晨</code> <code>I&#42;g</code> <code>&#42;&#42;涛</code> <code>&#42;&#36;</code> <code>&#42;分</code> <code>&#42;戌</code> <code>&#42;柯</code> <code>&#42;&#42;捷</code> <code>I&#42;&#42;G</code> <code>&#42;&#42;龙</code> <code>&#42;落</code> <code>F&#42;a</code> <code>I&#42;G</code> <code>M&#42;k</code></p>

</details>

<p align="center"><sub>총 후원자 331명 (JYX2 개발 기간 후원 331명 포함) · 최근 동기화: 2026-12-21 · <a href="./DONORS.md">전체 후원자 명단 보기</a></sub></p>
<!-- DONORS:END -->

---

## 라이선스 및 커뮤니티

> [!IMPORTANT]
> **커뮤니티 서약**: 본 프로젝트는 애호가들의 자발적 후원 외에는 어떠한 경로로도 수익을 창출하지 않습니다. 모든 코드, 리소스 및 빌드는 학습과 교류 목적에 한하며 상업적 사용을 엄격히 금지합니다. 허가 없이 본 프로젝트 및 MOD 외부에서 리소스를 사용하는 행위(비상업적 포함)는 금지되며 위반 시 [불명예 목록](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C)에 등재됩니다.

- **라이선스**: 이 프로젝트의 코드와 리소스는 [프로젝트 라이선스](./LICENSE)를 따릅니다. 본 프로젝트의 공개 성명에 의한 허가 없이는 사용할 수 없으며, 허가받지 않은 상업적 이용은 엄격히 금지됩니다. 일부 디렉터리와 에셋에는 [김용군협전 3D 리메이크 커뮤니티 에셋 라이선스](./COMMUNITY_LICENSE_FOR_JYX2)가 추가로 적용됩니다.
- **커뮤니티 및 문의**: [기여 가이드](./CONTRIBUTING.md) · [에셋 사용 허가 목록](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [GitHub Sponsors](https://github.com/sponsors/chenggongchina) · [Afdian](https://ifdian.net/a/jynew) · [후원자 명단](./DONORS.md) · [후원하기](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [아트 원본 `jynew_art`](https://github.com/jynew/jynew_art) · [플레이어 포럼](https://tiexuedanxin.net/forum-38290-1.html) · [문의 메일](mailto:jy_remastered@163.com)
