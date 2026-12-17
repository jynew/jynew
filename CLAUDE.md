# Claude / AI Agent Instructions (`d:\jynew`)

See **[`AGENTS.md`](AGENTS.md)** (Level 0 entry point) and **[`jyx3/AGENTS.md`](jyx3/AGENTS.md)** (Level 1 JYX3 workspace guide) for the full progressive documentation tree.

## Non-Negotiable Rules
1. **`jyx2/` is ARCHIVED & STRICTLY READ-ONLY (封存只读)** — never create, edit, rename, or delete files inside `jyx2/`, and never import `../jyx2` from `jyx3/src/`.
2. **`jyx3/` is the ONLY active workspace** — run all `pnpm` / `vitest` / `tsc` / `vite` / `tauri` commands inside `jyx3/`.
3. **Mute audio in all automated browser tests** — pass `--mute-audio` and `?mute=1` (never unmute unless the user explicitly asks to verify audio).
4. **Progressive docs**: Load only the relevant topic guide under `jyx3/docs/` (indexed in `AGENTS.md`) before modifying a subsystem.
