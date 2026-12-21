<div align="center">

[English](./README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · **日本語** · [한국어](./README.ko.md)

# 『群侠伝、起動！』

**武侠RPGコンテンツプラットフォーム・エディタ「XiaStart STUDIO」内蔵**

<br/>

<a href="https://jynew.github.io/jynew/"><img src="./docs/images/readme/play-ja.svg" alt="オンラインプレイ" width="270" /></a>
<a href="https://jynew.github.io/jynew/#/editor/xiastart-roguelike"><img src="./docs/images/readme/studio-ja.svg" alt="XiaStart STUDIO オンライン編集" width="270" /></a>
<a href="https://store.steampowered.com/app/2098790/"><img src="./docs/images/readme/steam-ja.svg" alt="Steamで入手" width="270" /></a>

[![開発中ワークスペース](https://img.shields.io/badge/%F0%9F%9A%80_%E3%82%A2%E3%82%AF%E3%83%86%E3%82%A3%E3%83%96-jyx3%2F-16a34a?style=for-the-badge)](./jyx3/README.ja.md)
[![アーカイブ版](https://img.shields.io/badge/%F0%9F%93%9C_%E3%82%A2%E3%83%BC%E3%82%AB%E3%82%A4%E3%83%96-jyx2%2F_(Unity_%E5%87%8D%E7%B5%90)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%E3%83%97%E3%83%AD%E3%82%B8%E3%82%A7%E3%82%AF%E3%83%88%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9_%2B_%E3%82%B3%E3%83%9F%E3%83%A5%E3%83%8B%E3%83%86%E3%82%A3%E7%B4%A0%E6%9D%90%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub Sponsors](https://img.shields.io/badge/%E3%82%B9%E3%83%9D%E3%83%B3%E3%82%B5%E3%83%BC-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/chenggongchina)
[![愛発電](https://img.shields.io/badge/%E4%BB%BB%E6%84%8F%E5%AF%84%E4%BB%98-%E6%84%9B%E7%99%BA%E9%9B%BB_Afdian-b91c1c)](https://ifdian.net/a/jynew)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

<br/>

[公式内蔵MOD](#公式内蔵4大mod) · [XiaStart STUDIO](#xiastart-studio) · [技術アーキテクチャ](#技術アーキテクチャ) · [クイックスタート](#クイックスタート) · [旧版アーカイブ](#旧版アーカイブ-jyx2) · [ドキュメント](#ドキュメント一覧) · [オープンソース謝辞](#サードパーティオープンソース謝辞)

</div>

---

**『群侠伝、起動！』（`jynew`）** は、名作DOSゲーム『金庸群侠伝』への敬意を込めてコミュニティ主導で開発されている、無料の **エディタ内蔵の武侠RPGコンテンツプラットフォーム** です。

**Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** により全面刷新され、Unity完結版（`jyx2`）の全3Dシーン・キャラクター・武功・ストーリーをブラウザや軽量ネイティブアプリ上で 1:1 再現。WYSIWYG公式制作スイート **「XiaStart STUDIO」** を内蔵し、**簡体字中国語・繁体字中国語・English・日本語・韓国語** の全画面多言語対応（OS言語による自動初期化切替）を備えています。

> [!TIP]
> **インストール不要のオンライン体験**：クライアントやUnityのダウンロード不要で、**[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** を開くだけですべての内蔵3D武侠MODをプレイできます。

---

## 公式内蔵4大MOD

Web版には以下の4作品が含まれます。Steam版の標準構成は『渡城残魂伝』『無限ローグライク武侠 DEMO』『江湖棋局』の3作品です。

### 1. 『金庸群侠伝 3D リメイク』 `jyx2-remake`

原作 **河洛工作室**『金庸群侠伝』。オープンワールド江湖を 1:1 再現：**85の3D実景＆ワールドマップ**、**320名の侠客**、**98種の武功エフェクト**、**203種のアイテム・秘伝書**、**140の戦棋バトル**、**1,020本以上のストーリー**、そして名作 **14冊の天書** メインストーリーを収録。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="金庸群侠伝 3D リメイク キービジュアル" width="100%" /><br/>
      <sub><b>公式キービジュアル</b><br/>原作：河洛工作室 · 水墨群侠イラスト</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D江湖ワールドマップ（武当派）" width="100%" /><br/>
      <sub><b>3D江湖ワールドマップ</b><br/>門派ランドマーク、高精細地形＆水墨探索HUD</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="河洛客桟 3D夜景シーン" width="100%" /><br/>
      <sub><b>河洛客桟 · 夜景シーン</b><br/>提灯の暖色ライティング、蛍パーティクル＆トゥーン輪郭表現</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="武当派 3D昼景シーン" width="100%" /><br/>
      <sub><b>武当派 · 昼景シーン</b><br/>石橋の地形追従、舞う花びら＆リアルタイムシャドウ</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="雪原の戦棋バトル（胡斐戦）" width="100%" /><br/>
      <sub><b>雪原戦棋 · 胡斐戦</b><br/>水墨タクティクスHUD、降雪演出＆敵攻撃範囲プレビュー</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-liupai-vfx.webp" alt="光明頂 24人3D大規模戦棋バトル＆武功VFX" width="100%" /><br/>
      <sub><b>光明頂 24人乱戦 · 六大門派決戦</b><br/>6侠対六大門派、3D武器マウント＆リアルタイム武功エフェクト</sub>
    </td>
  </tr>
</table>

### 2. 『渡城残魂伝』 `jyx2-sample-ducheng`

公式オリジナル懸疑武侠サンプル（3〜4時間）：魂が物乞いの少年に宿った莫橋山荘の荘主 **莫穿林** となり、7日間で **21の3Dシーン** を巡り、仲間と出会い武功を修めながら自らの死の真相を解き明かす（マルチエンディング・**249本のストーリー**・専用BGM収録）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="渡城残魂伝 公式ポスター" width="100%" /><br/>
      <sub><b>公式キービジュアル</b><br/>莫橋の遺恨 · 七日間の真相究明</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="渡城残魂伝 3Dストーリー会話" width="100%" /><br/>
      <sub><b>莫穿林居 · ストーリー会話</b><br/>半透明霊魂シェーダー＆和紙水墨ポートレート会話ウィンドウ</sub>
    </td>
  </tr>
</table>

### 3. 『無限ローグライク武侠 DEMO』 `xiastart-roguelike`

無名山谷を舞台にしたオート戦棋タワー攻略ビルドMOD：**26ステージ**、**320侠客プール**、**98種の武功** を収録。純TypeScript MOD拡張で実装された **北丑の3択カードドラフト** と周回引き継ぎ実績パネル **「無名谷 · 気運閣」** を搭載。

<p align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="無限ローグライク武侠 DEMO 公式キービジュアル" width="100%" /><br/>
  <sub><b>『無限ローグライク武侠 DEMO』</b> · 百将ビルド · 無限踏破 · オート戦棋試練</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="北丑 戦後3択カードドラフト" width="100%" /><br/>
      <sub><b>北丑の戦後3択ドラフト</b><br/>MOD宣言的カスタムUI：神兵 / 秘伝書 / 豪侠から選択</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="無名谷 気運閣 実績パネル" width="100%" /><br/>
      <sub><b>無名谷 · 気運閣</b><br/>カスタムデータテーブル駆動の水墨実績＆戦績絵巻</sub>
    </td>
  </tr>
</table>

### 4. 『江湖棋局・対戦オートチェス』 `jianghu-auto-chess`

**2～8人のオンライン対戦**。ホームで「江湖棋局」を開き、対戦ロビーで部屋を作成するか、参加して準備を完了します。初戦は全員に同じ4人の侠客がランダムに提示され、各自が1人を選びます。他のプレイヤーと同じ侠客を選んでも構いません。侠客と初期武功はすべてレベル1から始まります。

準備時間は**毎回55秒**。第2戦からは全員の店に同じ侠客・神兵・秘伝書が並び、在庫はプレイヤーごとに独立しています。同じ侠客を再び仲間にすると星が増えます。銀両を貯めて利息を得るか、店を強化して最大4人まで出陣させるかを選びましょう。編成を確定すると3Dの自動戦闘が始まります。名声がゼロになると脱落し、最大10回戦でアジアサーバーが順位を決定します。

![Jianghu Auto Chess](./jyx3/public/assets/mods/autochess-banner.webp)

<table>
  <tr>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-draft.webp" alt="4人の候補から最初の侠客を選択" width="100%" /><br/><sub>4人の候補から最初の侠客を選択</sub></td>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-battle.webp" alt="3Dの自動戦闘" width="100%" /><br/><sub>3Dの自動戦闘</sub></td>
  </tr>
</table>

Web版とSteam版は別々のロビーを使用します。Steam版は各自別のアカウントが必要です。切断後はロビーから復帰できます。

[Web版で遊ぶ](https://jynew.github.io/jynew/#/title/jianghu-auto-chess) · [遊び方と画面例（中国語）](./jyx3/docs/AUTOCHESS_VISUAL_DESIGN.md) · [MODのソース](./jyx3/builtin-mods/jianghu-auto-chess) · [対戦機能の実装（中国語）](./jyx3/docs/MULTIPLAYER_MOD_MODULE.md)

---

## XiaStart STUDIO

**XiaStart STUDIO** は『群侠伝、起動！』に内蔵された公式 WYSIWYG 3D武侠制作スイートです。トップ画面の **「制作ツール」** またはローカルプロジェクトから即座に起動可能。Unityや商用プラグイン不要で、全モジュール Undo/Redo、Zod Schema リアルタイム検証、ワンクリック **▶ テストプレイ** に対応します。

<p align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="XiaStart STUDIO 公式3D武侠制作スイート概要" width="100%" /><br/>
  <sub><b>XiaStart STUDIO</b> · 公式 3D武侠 MOD 制作ワークベンチ</sub>
</p>

### 6大コア機能

| モジュール | 主な機能 |
| :--- | :--- |
| **01 · AIフレンドリー構成** | オンラインMODをワンクリックでローカル複数ファイルプロジェクトへ複製。`AGENTS.md` / `ai-context.json` / `.jyx3/jyx3.d.ts` を自動生成 |
| **02 · 3Dシーン編集** | Unity風の6パネルドッキングIDE＆5種レイアウトプリセット。非破壊オーバーライド、歩行エリアブラシ、8層GPU地形スカルプト、リアルタイム後処理 |
| **03 · 戦棋バトル盤編集** | 3Dステージ上で歩行マス・障害物・敵味方スポーンを直接ペイント。旧グリッド読み込み＆ワンクリック `6v6` 自動配置 |
| **04 · TypeScript 5 IDE** | Monaco Editor ＆ `defineMod` 階層SDK内蔵。**50種の型安全フック**、宣言的UIパネル、静的＆サンドボックス二重検証 |
| **05 · AG Grid 全量テーブル** | キャラ/武功/アイテム/バトル/ショップの5内蔵テーブル＋カスタムテーブルをスプレッドシート直編集、Excelコピペ＆`CSV / ZIP`一括同期 |
| **06 · アセットセンター＆公開** | **933点以上** の3D/VFX/立ち絵/音源を一元管理。16:9 カバービジュアルスタジオ＆PC版 **Steamワークショップ** 公開対応 |

### ワークベンチ画面

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="XiaStart STUDIO 3Dシーンエディタ" width="100%" /><br/>
      <sub><b>3Dシーンワークベンチ</b><br/>ドッキングパネル、3Dピッキング＆リアルタイムライティング</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="XiaStart STUDIO 3D戦棋バトル盤エディタ" width="100%" /><br/>
      <sub><b>3D戦棋バトル盤エディタ</b><br/>実景グリッド描画、旧盤面インポート＆自動6v6配置</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="XiaStart STUDIO Monaco TypeScript 5 スクリプトIDE" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 スクリプトIDE</b><br/><code>defineMod</code> SDK、50種フック＆サンドボックス試運転検証</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="XiaStart STUDIO ゲームロジック設定ハブ（AG Grid）" width="100%" /><br/>
      <sub><b>ゲームロジック設定ハブ（AG Grid）</b><br/>内蔵＋カスタムテーブル、Excel連携＆CSV/ZIP同期</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="XiaStart STUDIO 全量アセットセンター" width="100%" /><br/>
      <sub><b>全量アセットセンター（933+）</b><br/>3Dモデル / 98種戦闘VFX / 立ち絵 / 音源の統合プレビュー＆インポート</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="XiaStart STUDIO プロジェクト設定＆カバー制作" width="100%" /><br/>
      <sub><b>プロジェクト設定＆カバー制作スタジオ</b><br/>MODメタデータ、16:9カバープレビュー＆Schemaリアルタイム診断</sub>
    </td>
  </tr>
</table>

---

## 技術アーキテクチャ

```mermaid
flowchart LR
  Sources["MODデータソース<br/>内蔵 · Steam · リモート · ローカル"] --> Store["Zustand 状態管理<br/>mod / game / editor"]
  Store --> UI["React 19 + Tailwind v4<br/>ストア · プレイ · XiaStart STUDIO"]
  Store --> Core["src/core ヘッドレスコア<br/>Zod · 戦棋 · TS5 SDK · i18n"]
  Store --> Engine["src/engine 3Dエンジン<br/>Three.js · 地形 · VFX"]
  Store --> Platform["src/platform クロスプラットフォーム<br/>Web · Tauri v2 (Rust)"]
```

- **純コアロジック分離**：`jyx3/src/core/` は描画・DOM依存ゼロ。Zodを単一ソースとして [`mod.schema.json`](./jyx3/schemas/mod.schema.json) を自動出力し、**64以上の Vitest スイート** で検証。
- **フル多言語（i18n）対応**：外部依存ゼロのコア多言語エンジンにより **簡体字中国語・繁体字中国語・English・日本語・韓国語** を完全サポート。OS/ブラウザ/Tauriロケール自動判別、ロケール別コード分割、MOD独自の `locales/` および `sdk.i18n` に対応。
- **AIネイティブ複数ファイルMOD形式**：`mod.manifest.json`、`data/`、`scenes/`、`events/`、`scripts/**/*.ts`、`locales/`、`assets/` へ整理され、`pnpm run mod:project apply-patch` による検証済み差分更新が可能。
- **軽量クロスプラットフォーム配信**：GitHub Pages / Cloudflare Pages 静的Web配信（Plan-A圧縮）および Tauri v2 ネイティブアプリ（Win / macOS / Linux / Android / iOS）に対応。

---

## クイックスタート

開発・ビルドコマンドはすべて [`jyx3/`](./jyx3/) ディレクトリ内で実行します：

```bash
# 1. リポジトリをクローンし、jyx2 読み取り専用フックを有効化
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. アクティブワークスペースへ移動し依存パッケージをインストール
cd jyx3
pnpm install

# 3. 読み取り専用アーカイブ ../jyx2/ から立ち絵・音源・UI・MODデータを public/ へ同期
pnpm run import:jyx2

# 4. 開発サーバー起動（http://localhost:1420）
pnpm dev
```

<details>
<summary><b>よく使う検証・アセット抽出・マルチプラットフォームビルドコマンド</b></summary>
<br/>

```bash
# jyx3/ 内で実行
pnpm run typecheck             # TypeScript 厳格型チェック
pnpm test                      # 全 Vitest ユニットテスト実行
pnpm run validate:mod          # MOD / ローカルプロジェクトの Schema 検証
pnpm run build                 # 標準ビルド（sample + autochess）
pnpm run build:all             # 全内蔵MODビルド（sample + roguelike + jyx2 + autochess + Plan-A 圧縮）
pnpm run deploy:pages          # GitHub Pages へワンクリック公開
pnpm run tauri:dev             # Tauri v2 デスクトップ開発起動
pnpm run tauri:build           # Windows / macOS / Linux ネイティブパッケージ生成
```

詳細は [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) および [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) を参照してください。

</details>

---

## 旧版アーカイブ (jyx2)

> [!NOTE]
>『群侠伝、起動！』以前に **Unity 2022.3 LTS** で制作された初代 **`jyx2`** は**正式完結・読み取り専用アーカイブとして凍結**されており、『群侠伝、起動！』の 1:1 仕様参照およびオフライン素材抽出元として保存されています。

| リソース | 内容 |
| :--- | :--- |
| **[`jyx2/README.md`](./jyx2/README.md)** | 初代 `jyx2` 完全トップページ（中英バイリンガル）、旧版スクリーンショット＆アーカイブ情報 |
| **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | `jyx2/` アーカイブ解説および C# / 戦棋 / xLua / UGUI / MOD素材の 1:1 対照表 |
| **旧版配信先** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store（中国本土外）](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [旧版Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| **旧版資料＆アートソース** | [Feishu 開発者Wiki](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [動画チュートリアル](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [アートソース `jynew_art`](https://github.com/jynew/jynew_art) |

---

## ドキュメント一覧

| レベル | ドキュメント | 用途 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | リポジトリ境界・`jyx2/` 読み取り専用ルール・タスク案内 |
| **Level 1** | [`jyx3/README.ja.md`](./jyx3/README.ja.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | 『群侠伝、起動！』導入ガイド・アーキテクチャ構成・拡張レシピ |
| **Level 2** | [`CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) · [`MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | RPG/戦棋コア・イベントスクリプト・セーブ分離・MOD Schema |
| **Level 2** | [`ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) · [`ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | Three.js シェーダー/地形/VFX・オフライン素材圧縮パイプライン |
| **Level 2** | [`EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) · [`TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | MODストア・XiaStart STUDIO・ローカルプロジェクト・テスト規約 |
| **Level 2** | [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | Web静的配信および PC / Android / iOS (Tauri v2) ビルド |

---

## サードパーティオープンソース謝辞

『群侠伝、起動！』（`jynew`）は以下の優れたオープンソースプロジェクトにより構築されています。作者およびコントリビューターの皆様に深く感謝いたします。全クレジットは [`openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts) で一元管理され、アプリ内の **「ヘルプ → エディタ情報」** およびタイトル画面 **「バージョン情報」** にも表示されます。

### コアランタイム＆エディタ

| コンポーネント | パッケージ | ライセンス | 用途 |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3Dシーン描画、シェーダー、ボーンアニメ、パーティクルVFX＆ギズモ |
| **[React](https://react.dev/)** | `react` / `react-dom` / `scheduler` | MIT | ゲームUI、MODストア＆XiaStart STUDIO UIフレームワーク |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | ゲームロジック設定ハブの編集可能スプレッドシートエンジン |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | 内蔵 VS Code 同等 TypeScript スクリプトIDE＆補完 |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | ブラウザ内軽量 TypeScript MODスクリプト即時トランスパイラ |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | ゲーム状態、Undo/Redo、ドッキング配置＆ストア状態管理 |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD Schema 定義、テーブル間検証＆JSON Schema出力 |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | エディタツールバー・メニュー・UI用ベクターアイコン集 |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | デスクトップ/モバイル軽量ネイティブシェル＆ローカルIPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | PC版 Steamワークショップのメタデータ取得＆カタログ同期 |

### ビルド・テスト・オフライン素材ツールチェーン

| コンポーネント | パッケージ | ライセンス | 用途 |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | プロジェクト全体の型チェック、SDK型定義生成＆スクリプト検証 |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | 開発サーバー、HMR、ローカルミドルウェア＆本番分割ビルド |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | エディタ＆UI用ユーティリティCSSフレームワーク |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | ヘッドレスコアロジック＆3Dエンジン自動ユニットテスト |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | オフラインCLIツール・MOD検証・アセット抽出ランナー |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM VM（旧JYX2 Lua移行・互換検証用） |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | オフライン Web配信 Plan-A 3D GLB メッシュ圧縮 |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | オフライン テクスチャ・立ち絵・バナー WebP 変換 |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | ビルド時オフライン BGM/SFX 変換（ランタイム非同梱） |

---

## 支援者・寄付者一覧

本プロジェクトの主要機能、内蔵作品および **XiaStart STUDIO** は永久無料です。任意の寄付は開発と必要なインフラ維持に充てられ、支援者一覧はここおよびアプリ内の謝辞画面へ自動同期されます。

<!-- DONORS:START -->
<p align="center">
  <a href="https://github.com/sponsors/chenggongchina"><img src="https://img.shields.io/badge/GitHub_Sponsors-%E3%82%B0%E3%83%AD%E3%83%BC%E3%83%90%E3%83%AB%E6%94%AF%E6%8F%B4-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>
  <a href="https://ifdian.net/a/jynew"><img src="https://img.shields.io/badge/%E6%84%9B%E7%99%BA%E9%9B%BB_Afdian-WeChat%20Pay%20%2F%20Alipay-b91c1c?style=for-the-badge" alt="Afdian" /></a>
</p>

<p align="center"><sub>GitHub Sponsors・愛発電（Afdian）からの新規寄付は GitHub Actions により 6 時間ごとに自動同期されます。</sub></p>

<details>
<summary><b>JYX2 開発期間寄付者一覧（2022-03 ~ 2023-02、合計 331 名） — クリックして展開</b></summary>

<p><sub>以下は JYX2 開発期間中（2022-03-24〜2023-02-02）に WeChat Pay / Alipay を通じて任意寄付いただいた支援者の皆様です。</sub></p>

#### 特別感謝 · Tier 5（$50+） (1)

<p><code>w&#42;i</code></p>

#### コアサポーター · Tier 4（$18+） (50)

<p><code>&#42;生</code> <code>S&#42;e ×2</code> <code>&#42;&#42;梁</code> <code>&#42;宇 ×4</code> <code>&#42;超 ×2</code> <code>&#42;&#42;昊</code> <code>&#42;学</code> <code>&#42;浩 ×2</code> <code>&#42;六</code> <code>&#42;龙 ×2</code> <code>A&#42;l</code> <code>s&#42;r</code> <code>&#42;羊</code> <code>&#42;重</code> <code>A&#42;e</code> <code>&#42;） ×2</code> <code>&#42;&#42;晨</code> <code>&#42;鸟</code> <code>&#42;一</code> <code>a&#42;t</code> <code>&#42;員</code> <code>赵壬</code> <code>&#42;星</code> <code>&#42;H</code> <code>&#42;&#42;搏</code> <code>&#42;克 ×2</code> <code>&#42;洛</code> <code>匿名サポーター ×2</code> <code>匿名サポーター</code> <code>&#42;&#42;琛</code> <code>&#42;&#42;天</code> <code>&#42;健</code> <code>&#42;畔</code> <code>&#42;晨</code> <code>&#42;鑫</code> <code>H&#42;O</code> <code>&#42;岚</code> <code>&#42;欣</code> <code>&#42;搓</code> <code>k&#42;e</code> <code>&#42;雷</code> <code>&#42;&#42;清</code> <code>&#42;东</code> <code>&#42;哲</code> <code>&#42;誉</code> <code>&#42;&#42;纳</code> <code>&#42;&#42;洋</code> <code>G&#42;o ×2</code> <code>峻秀</code> <code>&#42;快</code></p>

#### 熱心な支援者 · Tier 3（$10+） (54)

<p><code>&#42;果</code> <code>&#42;湛</code> <code>&#42;师 ×2</code> <code>&#42;雅 ×2</code> <code>&#42;彪</code> <code>&#42;帆</code> <code>&#42;酱</code> <code>&#42;鱼</code> <code>旭明 ×3</code> <code>&#42;。 ×3</code> <code>&#42;昊</code> <code>&#42;哥 ×2</code> <code>&#42;气</code> <code>0&#42;0</code> <code>&#42;子 ×2</code> <code>&#42;舒</code> <code>&#42;琪</code> <code>&#42;圈</code> <code>匿名サポーター</code> <code>&#42;剑</code> <code>c&#42;c</code> <code>V&#42;c</code> <code>&#42;乐 ×2</code> <code>&#42;&#42;宽</code> <code>&#42;月 ×2</code> <code>&#42;车</code> <code>&#42;源 ×3</code> <code>&#42;迪</code> <code>&#42;极</code> <code>&#42;&#39;</code> <code>&#42;奇</code> <code>&#42;胖</code> <code>&#42;少 ×2</code> <code>&#42;蛛</code> <code>O&#42;i</code> <code>&#42;岩</code> <code>&#42;冬</code> <code>&#42;啡</code> <code>V&#42;p</code> <code>&#42;羡</code> <code>&#42;春</code> <code>H&#42;n</code> <code>&#42;爹</code> <code>&#42;强</code> <code>&#42;云</code> <code>&#42;&#42;宇 ×2</code> <code>&#42;&#42;粱</code> <code>&#42;锴</code> <code>&#42;夜</code> <code>F&#42;n</code> <code>&#42;泰</code> <code>&#42;&#42;尘</code> <code>D&#42;R</code> <code>张友遵</code></p>

#### お茶支援 · Tier 2（$6+） (76)

<p><code>&#42;聖</code> <code>&#42;蛟</code> <code>2&#42;5</code> <code>&#42;刚</code> <code>&#42;、</code> <code>&#42;剑</code> <code>&#42;科</code> <code>&#42;流</code> <code>&#42;虎</code> <code>&#42;&#42;臻</code> <code>&#42;鸣</code> <code>&#42;尧 ×2</code> <code>Z&#42;F</code> <code>&#42;伞</code> <code>&#42;念 ×2</code> <code>^&#42;^</code> <code>&#42;炳</code> <code>&#42;波</code> <code>&#42;凯</code> <code>&#42;手</code> <code>&#42;. ×2</code> <code>&#42;弦</code> <code>&#42;姆</code> <code>&#42;儿</code> <code>&#42;根</code> <code>&#42;盖 ×2</code> <code>&#42;🐍</code> <code>&#42;🐯</code> <code>&#42;良</code> <code>&#42; ×2</code> <code>&#42;虾</code> <code>&#42;人 ×2</code> <code>&#42;毅</code> <code>&#42;稳</code> <code>&#42;任</code> <code>&#42;西</code> <code>甄宇晨</code> <code>&#42;&#42;波</code> <code>&#42;醜</code> <code>&#42;&#42;群</code> <code>&#42;伟</code> <code>F&#42;o</code> <code>&#42;我</code> <code>&#42;限</code> <code>&#42;楼</code> <code>&#42;了 ×2</code> <code>&#42;&#42;举</code> <code>&#42;&#42;坚</code> <code>&#42;&#42;聪</code> <code>B&#42;u</code> <code>b&#42;a</code> <code>p&#42;l</code> <code>&#42;翔</code> <code>&#42;笑</code> <code>&#42;&#42;元</code> <code>&#42;鸭</code> <code>&#42;嵩</code> <code>&#42;瑞</code> <code>&#42;心</code> <code>&#42;蝉</code> <code>&#42;城</code> <code>&#42;君 ×2</code> <code>&#42;坤</code> <code>&#42;&#42;伟</code> <code>c&#42;</code> <code>&#42;鸿</code> <code>&#42;德</code> <code>&#42;Q</code> <code>&#42;菜</code> <code>&#42;格</code> <code>&#42;枫</code> <code>&#42;信</code> <code>&#42;栋</code> <code>&#42;&#42;越</code> <code>&#42;日</code> <code>&#42;&#42;彬</code></p>

#### 応援サポーター · Tier 1（$1+） (150)

<p><code>O&#42;g</code> <code>摆&#42;5</code> <code>F&#42;h</code> <code>&#42;士</code> <code>&#42;朋</code> <code>y&#42;h</code> <code>S&#42;u</code> <code>&#42;&#42;益</code> <code>Q&#42;o</code> <code>&#42;&#42;言</code> <code>&#42;历</code> <code>&#42;照</code> <code>德&#42;7</code> <code>&#42;灼</code> <code>&#42;闹</code> <code>&#42;杰</code> <code>&#42;富</code> <code>&#42;响</code> <code>&#42;U</code> <code>&#42;头 ×2</code> <code>&#42;&#42;泉</code> <code>&#42;牛</code> <code>&#42;锁</code> <code>B&#42;. ×2</code> <code>&#42;违</code> <code>y&#42;l</code> <code>&#42;卜</code> <code>&#42;二</code> <code>&#42;文</code> <code>&#42;😎</code> <code>&#42;&#42;强</code> <code>李&#42;u</code> <code>h&#42;l</code> <code>S&#42;F</code> <code>&#42;庄</code> <code>&#42;辰</code> <code>&#42;辛</code> <code>&#42;洋</code> <code>&#42;y</code> <code>&#42;海</code> <code>&#42;佳</code> <code>&#42;磊</code> <code>S&#42;h</code> <code>&#42;瘋</code> <code>&#42;鸿</code> <code>&#42;&#42;明</code> <code>&#42;馍</code> <code>&#42;睡</code> <code>&#42;翼</code> <code>&#42;邢</code> <code>K&#42;n</code> <code>&#42;&#42;博</code> <code>&#42;&#42;农</code> <code>&#42;🍋</code> <code>&#42;呆</code> <code>&#42;默</code> <code>&#42;维</code> <code>&#42;羽</code> <code>匿名サポーター</code> <code>&#42;蒙</code> <code>&#42;豆</code> <code>&#42;江</code> <code>&#42;&#42;静</code> <code>T&#42;w</code> <code>&#42;🍊</code> <code>匿名サポーター</code> <code>中&#42;9</code> <code>&#42;曹</code> <code>能&#42;5</code> <code>王小宝</code> <code>&#42;成</code> <code>&#42;冯</code> <code>&#42;见</code> <code>&#42;&#42;巍</code> <code>&#42;&#42;欢</code> <code>&#42;&#42;玮</code> <code>&#42;尘</code> <code>&#42;呼</code> <code>&#42;&#42;文</code> <code>&#42;&#42;毅</code> <code>X&#42;.</code> <code>&#42;&#42;超</code> <code>&#42;贾</code> <code>&#42;杨</code> <code>l&#42;n</code> <code>&#42;勳</code> <code>&#42;&#42;泽</code> <code>&#42;🐵</code> <code>&#42;铁</code> <code>&#42;仁</code> <code>&#42;痕</code> <code>L&#42;M</code> <code>&#42;法</code> <code>M&#42;e</code> <code>&#42;&#42;林</code> <code>H&#42;g</code> <code>&#42;基 ×2</code> <code>&#42;妄</code> <code>&#42;白</code> <code>T&#42;a</code> <code>&#42;🚀</code> <code>&#42;&#42;军</code> <code>t&#42;o</code> <code>&#42;高 ×4</code> <code>&#42;&#42;庆 ×2</code> <code>N&#42;h</code> <code>R&#42;e</code> <code>&#42;铖</code> <code>&#42;&#42;杨</code> <code>&#42;台</code> <code>&#42;尔</code> <code>&#42;南</code> <code>H&#42;H</code> <code>{&#42;}</code> <code>&#42;&#42;飞</code> <code>&#42;钢</code> <code>&#42;宁</code> <code>&#42;波</code> <code>&#42;夫</code> <code>&#42;开</code> <code>&#42;郡</code> <code>&#42;&#42;儒</code> <code>A&#42;</code> <code>&#42;丽</code> <code>&#42;T</code> <code>&#42;黄</code> <code>v&#42;r</code> <code>&#42;風</code> <code>&#42;&#42;在</code> <code>&#42;&#42;柱</code> <code>m&#42;c</code> <code>&#42;糜</code> <code>&#42;研</code> <code>&#42;森</code> <code>&#42;舟</code> <code>F&#42;H</code> <code>&#42;晨</code> <code>I&#42;g</code> <code>&#42;&#42;涛</code> <code>&#42;&#36;</code> <code>&#42;分</code> <code>&#42;戌</code> <code>&#42;柯</code> <code>&#42;&#42;捷</code> <code>I&#42;&#42;G</code> <code>&#42;&#42;龙</code> <code>&#42;落</code> <code>F&#42;a</code> <code>I&#42;G</code> <code>M&#42;k</code></p>

</details>

<p align="center"><sub>支援者合計 331 名（うち JYX2 開発期間寄付 331 名） · 最終同期：2026-12-21 · <a href="./DONORS.md">支援者一覧を見る</a></sub></p>
<!-- DONORS:END -->

---

## ライセンス＆コミュニティ

> [!IMPORTANT]
> **コミュニティ宣言**：本プロジェクトは有志の任意寄付を除き、いかなる経路でも商業収益を得ません。すべてのコード・素材・ビルドは学習および非商用交流専用です。許可なく本プロジェクトおよびそのMOD以外で素材を使用すること（非商用を含む）は固く禁じられています（違反者は [恥辱リスト](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C) に記録されます）。

- **ライセンス**：本プロジェクトのコードおよびリソースは[プロジェクトライセンス](./LICENSE)に従います。本プロジェクトの公開声明による許可なく使用することはできず、無許可の商用利用は固く禁じられています。一部のディレクトリと素材には [金庸群侠伝3Dリメイク コミュニティ素材ライセンス](./COMMUNITY_LICENSE_FOR_JYX2) が追加で適用されます。
- **コミュニティ**：[コントリビュートガイド](./CONTRIBUTING.md) · [素材利用許諾一覧](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [GitHub Sponsors](https://github.com/sponsors/chenggongchina) · [愛発電 (Afdian)](https://ifdian.net/a/jynew) · [支援者一覧](./DONORS.md) · [プロジェクト支援](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [アートソース `jynew_art`](https://github.com/jynew/jynew_art) · [フォーラム](https://tiexuedanxin.net/forum-38290-1.html) · [お問い合わせ](mailto:jy_remastered@163.com)
