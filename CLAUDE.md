# Claude / AI Agent Instructions (`d:\jynew`)

See **[`AGENTS.md`](AGENTS.md)** (Level 0 entry point) and **[`jyx3/AGENTS.md`](jyx3/AGENTS.md)** (Level 1 JYX3 workspace guide) for the full progressive documentation tree.

## Non-Negotiable Rules
1. **`jyx2/` is ARCHIVED & STRICTLY READ-ONLY (封存只读)** — never create, edit, rename, or delete files inside `jyx2/`, and never import `../jyx2` from `jyx3/src/`.
2. **`jyx3/` is the ONLY active workspace** — run all `pnpm` / `vitest` / `tsc` / `vite` / `tauri` commands inside `jyx3/`.
3. **Mute audio in all automated browser tests** — pass `--mute-audio` and `?mute=1` (never unmute unless the user explicitly asks to verify audio).
4. **Every new feature ships multilingual (所有新功能必须支持多语言)** — wrap all user-facing text in `t()` / `tr()` with a zh-CN key and add matching entries to every locale catalog (`en`, `ja`, `ko`, `zh-TW` under `jyx3/src/core/i18n/locales/`), same keys and placeholders, terms per `jyx3/docs/I18N_GLOSSARY.md`. Never ship hard-coded Chinese-only UI; `i18n.test.ts` must pass.
5. **Progressive docs**: Load only the relevant topic guide under `jyx3/docs/` (indexed in `AGENTS.md`) before modifying a subsystem.
6. **Steam packages never include the JYX2 remake (Steam 包不含金庸群侠传复刻版)** — `pnpm run build:local` and every Steam upload (AppID 2098790, depot 2098791) ship `sample`, `roguelike` and `autochess` by default; never pass `--mods=jyx2` / `all` for a Steam build. `scripts/build-local-steam.ts` refuses it.
