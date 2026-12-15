# Workspace Rules (`d:\jynew`)

## 1. Automated Self-Testing Audio Rule (Mandatory)
- **Mute audio by default during all automated self-testing** (Playwright, Puppeteer, Edge/Chrome headless or headed verification scripts, Vitest/browser harnesses, etc.):
  - Always launch Chromium/Edge with `--mute-audio` in browser launch flags.
  - Open `jyx3` with `?mute=1` (e.g. `http://localhost:1420/?mute=1`), in addition to `navigator.webdriver` auto-muting inside `jyx3/src/assets/audioEngine.ts`.
  - Never unmute or play audible BGM/SFX during agent self-testing unless the user explicitly asks to verify audio output.

## 2. Repository Boundaries
- Treat `jyx2/` strictly as a read-only reference. Never modify files inside `jyx2/`.
- Make code and asset changes only under `jyx3/` (or workspace documentation/rules when requested).
