# JYX3 i18n Glossary (术语表)

Canonical translations for brand names, proper nouns, and core game terms across
`zh-CN` (source), `zh-TW`, `en`, `ja`, and `ko`. Use these renderings in
**every** place a user can see them: UI catalogs (`src/core/i18n/locales/`),
built-in MOD/story catalogs (`src/core/i18n/modLocales/`), READMEs, docs, the
MOD SDK typings, and store/Workshop metadata.

The rules marked **enforced** are checked by
`src/core/__tests__/i18n.test.ts` (`glossary consistency` suite); a new
translation that breaks them fails `pnpm test`.

## 1. Brand & product names (enforced)

| zh-CN (source) | zh-TW | en | ja | ko |
| --- | --- | --- | --- | --- |
| 《群侠传，启动！》 | 《群俠傳，啟動！》 | **Wuxia GO!** | 『群侠伝、起動！』 | 《군협전, 기동!》 |
| 侠启STUDIO / 侠启Studio | 俠啟STUDIO | **XiaStart STUDIO** | **XiaStart STUDIO** | **XiaStart STUDIO** |
| 侠启 (seal / short form) | 俠啟 | XiaStart | XiaStart | XiaStart |
| 金庸群侠传 (original game) | 金庸群俠傳 | Heroes of Jin Yong | 金庸群侠伝 | 김용군협전 |
| 金庸群侠传3D复刻版 | 金庸群俠傳 3D 復刻版 | Heroes of Jin Yong 3D Remake | 金庸群侠伝 3D リメイク | 김용군협전 3D 리메이크 |
| 渡城残魂传 | 渡城殘魂傳 | Echoes of Ducheng | 渡城残魂伝 | 도성잔혼전 |
| 无限肉鸽武侠 DEMO | 無限肉鴿武俠 DEMO | Endless Wuxia Roguelike DEMO | 無限ローグライク武侠 DEMO | 무한 로그라이크 무협 DEMO |
| 群侠传2.0 | 群俠傳2.0 | Heroes of Jin Yong 2.0 | — | — |

- "XiaStart" matches the official MOD id prefix `xiastart-*`. Never write
  ~~Xiaqi~~, ~~XiaQi~~, ~~XQ~~, ~~侠啓STUDIO~~ (ja) or ~~협계 STUDIO~~ (ko).
- The English product name of 《群侠传，启动！》 is **Wuxia GO!** (ASCII `!`, no
  surrounding quotes or italics needed in running text). Never ~~Heroes of Jin Yong: Launch!~~.
- "Heroes of Jin Yong" is reserved for the *original* 金庸群侠传 game and its 3D
  remake MOD; never use ~~Legend of Jin Yong Heroes~~ or ~~Heroes' Chronicles~~.

## 2. Genre & world terms

| zh-CN | zh-TW | en | ja | ko | Notes |
| --- | --- | --- | --- | --- | --- |
| 武侠 | 武俠 | **Wuxia** | 武侠 | 무협 | **Enforced.** Never "Material", "Martial" or "Kung Fu" for 武侠. |
| 江湖 | 江湖 | **Jianghu** | 江湖 | 강호 | Enforced for UI labels / proper nouns (never ~~RPG~~). Narrative dialogue may say "the Jianghu". |
| 武林 | 武林 | **Wulin** | 武林 | 무림 | Proper nouns use Wulin: 武林盟主 = *Wulin Alliance Leader*, 武林大会 = *Wulin Assembly*, 武林帖 = *Wulin Alliance Invitation*. Free-form narrative may keep "the martial world". |
| 少侠 | 少俠 | Young Hero | 侠客 | 소협 | Form of address. |
| 门派 | 門派 | Sect | 門派 | 문파 | |
| 武学 / 武功 | 武學 / 武功 | Martial Arts | 武学 / 武功 | 무학 / 무공 | |
| 秘笈 | 秘笈 | Manual | 秘伝書 | 비급 | |
| 天书 | 天書 | Heavenly Book(s) | 天書 | 천서 | 14天书 = *14 Heavenly Books*. |
| 肉鸽 | 肉鴿 | Roguelike | ローグライク | 로그라이크 | |
| 战棋 | 戰棋 | Tactical Battle | 戦棋 | 전술 전투 | |
| 无名谷 | 無名谷 | Nameless Valley | 無名谷 | 무명곡 | |
| 气运阁 | 氣運閣 | Fortune Pavilion | 気運閣 | 기운각 | |
| 创意工坊 | 創意工坊 | Workshop | ワークショップ | 창작마당 | Steam Workshop. |

## 3. Stats & currency

| zh-CN | en | Notes |
| --- | --- | --- |
| 轻功 | **Agility** | **Enforced** in UI. Never ~~Lightness Skill~~ / ~~Qinggong~~. Dialogue uses lowercase "agility". |
| 银两 / 两 (unit) | **Silver** | **Enforced.** Amounts read "100 Silver" (UI) / "100 silver" (dialogue). Never ~~Taels~~. |
| 内力 | MP / Inner Power | "MP" for compact stat labels, "Inner Power" in descriptions. |
| 攻击力 / 防御力 | Attack / Defense | |
| 医疗 / 用毒 / 解毒 | Healing / Poison / Detoxify | |
| 拳掌 / 御剑 / 耍刀 | Fist & Palm / Swordplay / Saberplay | |
| 暗器 / 特殊兵器 | Hidden Weapon / Exotic Weapons | |
| 资质 / 品德 / 声望 | Aptitude / Morality / Reputation | |

## 4. Characters

| zh-CN | zh-TW | en | ja | ko |
| --- | --- | --- | --- | --- |
| 小虾米 (default protagonist) | 小蝦米 | **Xiao Xiami** | シャオシアミー | 소하미 |
| 小虾米居 | 小蝦米居 | Xiao Xiami's Dwelling | シャオシアミーの住処 | 소하미 거처 |

Never ~~Xiao Xiaomi~~ (wrong pinyin). Other Jin Yong characters use standard
Hanyu Pinyin in `en` (胡斐 = Hu Fei, 乔峰 = Qiao Feng).

## 5. Wording rules for docs & store copy (enforced)

- Do not describe the project as "下一代 / 新一代 / 次世代 / 차세대 /
  Next-Generation / Next-Gen", and do not lead with "Web 优先 / Web-First".
- Position the product as a **Wuxia RPG content platform with a built-in
  editor**: zh-CN 武侠 RPG 内容平台（带编辑器）, zh-TW 武俠 RPG 內容平台（附編輯器）,
  en *Wuxia RPG content platform with a built-in editor*, ja エディタ内蔵の武侠RPG
  コンテンツプラットフォーム, ko 편집기를 내장한 무협 RPG 콘텐츠 플랫폼.
- READMEs present the product by its brand name only (《群侠传，启动！》 /
  **Wuxia GO!** and the localized forms above). Do not expose the internal
  codename "JYX3" there; refer to the workspace by its path (`jyx3/`) when needed.
- The project is **not** MIT-licensed. Its code and resources fall under the
  custom project license in the root `LICENSE` (no use without the project's
  public authorization; no unauthorized commercial use), plus the supplementary
  `COMMUNITY_LICENSE_FOR_JYX2/` terms for some directories and assets. Only
  third-party components (React, Three.js, AG Grid …) may be listed as MIT.
- For the same reason, do not call the project itself "open-source" (开源 /
  開源 / オープンソース / 오픈소스): say "free" or "community-driven" instead,
  and label the root `LICENSE` as the "Project License" (项目授权协议).
  "Open-source" stays correct for third-party components and their credits.
- Keep scene object paths, file paths, script keys and IDs untranslated
  (e.g. `NPC/华山弟子` passed to `replaceSceneObject`). Only display text goes
  through `t()` / `tMod()`.

## 6. Adding or changing a term

1. Update this table first.
2. Apply the change to every affected catalog value (never edit the zh-CN
   source keys just to rename a translation).
3. Update `GLOSSARY_RULES` in `src/core/__tests__/i18n.test.ts` if the term is
   enforced, then run `pnpm test` inside `jyx3/`.
