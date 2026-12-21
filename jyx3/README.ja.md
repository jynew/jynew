[English](./README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · **日本語** · [한국어](./README.ko.md)

# 『群侠伝、起動！』 · 武侠RPGコンテンツプラットフォーム＆XiaStart STUDIO エディタ

**`jyx3/`** は `jynew` プロジェクトの**唯一のアクティブワークスペース**であり、**Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** で構築された、WYSIWYG エディタ内蔵の武侠RPGコンテンツプラットフォームです。凍結アーカイブ済みの `jyx2` の全体験をブラウザおよび軽量ネイティブクライアントで 1:1 再現します。

## 主な特徴

- **`jyx2` の全3D実景・アニメーション・武器マウント・武功VFX・ストーリーを 1:1 再現**
  - 読み取り専用アーカイブ [`../jyx2/`](../docs/JYX2_ARCHIVE.md) から `146+` の 3Dシーン・NavMesh、`98` 種の3D武功VFX、武器マウント、立ち絵・BGM・UI・スクリプトをオフライン抽出。
  - [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts) を中核とするモジュール式 Three.js 3Dエンジン（15種シェーダーモード、8層GPU地形スカルプト、適応型DRS描画）。
  - **TypeScript 5 階層型 MOD SDK (`defineMod`) + 21種ノード EventGraph**：50種の型安全フック、宣言的カスタムUI、`sdk.i18n` をサポート。
- **フル多言語（i18n）アーキテクチャ**
  - 外部依存ゼロの純コア多言語エンジン（`src/core/i18n/`）で **簡体字中国語・繁体字中国語・English・日本語・韓国語** を完全対応。
  - OS / ブラウザ / Tauri ローカル言語の自動検出初期化、ロケール別コード分割、リロードなしの即時切替、MODごとの `locales/` と `sdk.i18n` を提供。
- **MODストア＆ドッキング式 WYSIWYG ワークベンチ（XiaStart STUDIO）**
  - 内蔵・リモート・Steamワークショップ・ローカル複数ファイルプロジェクトに対応。全モジュール Undo/Redo、Zod リアルタイム検証、ワンクリック **▶ テストプレイ** を実現。

## クイックスタート

```bash
cd jyx3
pnpm install
pnpm run import:jyx2         # 立ち絵・音源・UI・内蔵MODを public/ へ同期
pnpm dev                     # 開発サーバー起動（http://localhost:1420）
```

## よく使うコマンド

[江湖棋局](docs/AUTOCHESS_VISUAL_DESIGN.md) は2～8人用のオンライン対戦サンプルです。最初はランダムな4人から1人を選びます。侠客も武功もレベル1で始まり、同じ侠客を集めて星を増やしたり、神兵や秘伝書を買ったりできます。銀両を貯めて利息を得るか、店の強化に使うかも自由です。Web版とSteam版は別々のロビーを使い、アジアサーバーが戦闘と順位を決定します。[対戦機能の実装ガイド](docs/MULTIPLAYER_MOD_MODULE.md) では部屋の作成と参加、再接続、戦闘再生を解説します。

`pnpm run build:local` → Steam (`sample`, `roguelike`, `autochess`)

`pnpm run build:all` → Web (`sample`, `roguelike`, `jyx2`, `autochess`)

```bash
pnpm run typecheck           # TypeScript 厳格型チェック
pnpm test                    # 全 Vitest テスト実行
pnpm run validate:mod        # MOD / ローカルプロジェクト検証
pnpm run export:schema       # schemas/mod.schema.json 再出力
pnpm run generate:sdk-dts    # src/sdk/generatedSdkDts.ts 再生成
pnpm run build               # 標準ビルド（sample + autochess）
pnpm run build:all           # 全内蔵MODビルド（sample + roguelike + jyx2 + autochess）
pnpm run optimize:dist       # Plan-A Web 圧縮（Meshopt + WebP + FFmpeg）
```

## サードパーティオープンソース謝辞

本プロジェクトは **`jynew`** により維持され、以下のオープンソースコンポーネントを使用しています（[`src/core/meta/openSourceCredits.ts`](src/core/meta/openSourceCredits.ts) にて一元管理）：

| 分類 | コンポーネント | ライセンス | 用途 |
| :--- | :--- | :--- | :--- |
| ランタイム/3D | **[Three.js](https://threejs.org/)** (`three`) | MIT | 3Dシーン描画、シェーダー、ボーンアニメ、VFX＆ギズモ |
| ランタイム/UI | **[React](https://react.dev/)** (`react`, `react-dom`, `scheduler`) | MIT | ゲームUI、MODストア＆XiaStart STUDIO UIフレームワーク |
| テーブル編集 | **[AG Grid Community](https://www.ag-grid.com/)** (`ag-grid-community`, `ag-grid-react`) | MIT | 設定テーブル用編集可能スプレッドシートエンジン |
| スクリプトIDE | **[Monaco Editor](https://github.com/microsoft/monaco-editor)** (`monaco-editor`) | MIT | 内蔵 TypeScript スクリプトIDE＆言語サービス |
| スクリプト実行 | **[Sucrase](https://github.com/alangpierce/sucrase)** (`sucrase`) | MIT | ブラウザ内軽量 TypeScript MODスクリプト即時トランスパイラ |
| 状態管理 | **[Zustand](https://github.com/pmndrs/zustand)** (`zustand`) | MIT | ゲーム、Undo/Redo、ドッキング配置＆ストア状態管理 |
| 検証 | **[Zod](https://zod.dev/)** (`zod`) | MIT | MOD Schema 定義・検証＆JSON Schema出力 |
| アイコン | **[Lucide Icons](https://lucide.dev/)** (`lucide-react`) | ISC | エディタ＆UI用ベクターアイコン集 |
| クロスプラットフォーム | **[Tauri v2 & Serde](https://v2.tauri.app/)** (`@tauri-apps/api`, `tauri`, `tauri-plugin-opener`, `serde`, `serde_json`) | Apache-2.0 OR MIT | デスクトップ/モバイルネイティブシェル＆ローカルIPC |
| ネットワーク | **[reqwest](https://github.com/seanmonstar/reqwest)** (`reqwest`) | Apache-2.0 OR MIT | PC版 Steamワークショップメタデータ取得＆同期 |
| ツールチェーン | **[TypeScript](https://www.typescriptlang.org/)** (`Apache-2.0`) · **[Vite](https://vite.dev/)** (`MIT`) · **[Tailwind CSS](https://tailwindcss.com/)** (`MIT`) · **[Vitest](https://vitest.dev/)** (`MIT`) · **[tsx](https://tsx.hirok.io/)** (`MIT`) · **[Wasmoon](https://github.com/ceifa/wasmoon)** (`MIT`) · **[meshoptimizer](https://github.com/zeux/meshoptimizer)** (`MIT`) · **[sharp](https://sharp.pixelplumbing.com/)** (`Apache-2.0`) · **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** (`GPL-3.0-or-later`、ビルド時専用) | 左記参照 | 型チェック、ビルド、CSS、テスト＆オフライン素材圧縮 |
