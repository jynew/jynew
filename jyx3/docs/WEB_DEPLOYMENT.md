# JYX3 Automated Web Deployment Guide (`jyx3/docs/WEB_DEPLOYMENT.md`)

> **Level 2 Topic Guide** — Automated GitHub-native Web publishing architecture using **GitHub Releases (Plan-A asset pack) + GitHub Actions → GitHub Pages** (with optional Cloudflare Pages mirror).

---

## 1. Architecture Overview

The default GitHub Pages and Cloudflare Pages builds ship `sample,roguelike,jyx2,autochess`. The first three packages and heavy 3D assets are extracted offline from the read-only archive. The [Jianghu Auto Chess project](../builtin-mods/jianghu-auto-chess) and its cover are checked in. Both CI builds regenerate this MOD from the selected revision, so even a previous three-package asset archive can work when it contains the shared models, portraits, residence and battle maps, and prop models.

Run `pnpm run build:web -- --mods=autochess` to verify Jianghu Auto Chess alone. For the full release, `pnpm run build:all` followed by `pnpm run pack:assets -- --skip-build` builds and verifies the four-package archive locally. Web clients need access to the [Asia server](MULTIPLAYER_MOD_MODULE.md). Static uploads do not restart the server. For Cloudflare Pages and custom domains, include the exact HTTPS origin in the server’s comma-separated `JYX3_AUTOCHESS_ORIGINS` setting alongside the current GitHub Pages and desktop origins. Verify `/health` and a preflight request from the new origin before announcing multiplayer access.

```
Local Dev (when 3D/MOD assets change)
  └─ pnpm run publish:assets
       └─ build:all (Plan-A: Meshopt + WebP + FFmpeg, ~180 MB total)
       └─ packs assets/ + mods/*.json -> .cache/web-release/jyx3-web-assets.tar.gz
       └─ uploads to GitHub Prerelease tag: jyx3-web-assets

GitHub Actions (.github/workflows/deploy-jyx3-web.yml)
  ├─ Trigger: manual workflow_dispatch only (pushing to jyx3 does not auto-run CI)
  ├─ Restores jyx3-web-assets.tar.gz (cached by Release asset id/updatedAt)
  ├─ Extracts into jyx3/public/ & runs typecheck + vitest (JYX3_CI_PACKED_ASSETS=1)
  ├─ Builds subpath bundle (JYX3_BASE_PATH=/jynew/, JYX3_OPTIMIZE=0)
  └─ Deploys automatically to GitHub Pages (https://jynew.github.io/jynew/)
```

Every web build also writes `dist/mods/<key>.assets.json` (one per bundled MOD) and `dist/mods/core.assets.json`: the file lists the player's **full download** mode uses to save a MOD for offline play, served by `dist/jyx3-sw.js`. They are written after compression so hashes match the deployed files; see *MOD load mode* in [`CROSS_PLATFORM.md`](CROSS_PLATFORM.md).

---

## 2. First-Time Setup & Asset Updates

1. **Publish the pre-optimized Plan-A Web asset pack** (requires `gh auth login` and local `public/` already exported/imported):
   ```powershell
   cd jyx3
   pnpm run publish:assets
   ```
   This creates/updates the prerelease `jyx3-web-assets` on `jynew/jynew` without displacing the repository's main `Latest` release.

2. **Push workflow & code to `jyx3`**:
   - Note: pushing `.github/workflows/deploy-jyx3-web.yml` requires the `workflow` OAuth scope if using a personal access token or `gh` (`gh auth refresh -h github.com -s workflow`).
   - Pushing to `jyx3` does **not** automatically trigger CI.

3. **On-Demand Deployment & Updates**:
   - **Direct `gh-pages` deployment (works immediately while `jyx3` is a non-default branch)**:
     ```powershell
     cd jyx3
     pnpm run deploy:pages
     ```
     This builds the `/jynew/` Plan-A bundle, pushes a single orphan commit to `gh-pages`, and enables GitHub Pages at `https://jynew.github.io/jynew/` without triggering CI.
   - **GitHub Actions manual workflow** (once `.github/workflows/deploy-jyx3-web.yml` is on the repository's default branch):
     Trigger deployment via `gh workflow run deploy-jyx3-web.yml --ref main` or GitHub Actions → **Deploy JYX3 Web → Run workflow**.
   - Refresh the release archive when imported packages or shared assets change. Pure chess script changes are picked up from Git.

---

## 3. Subpath (`JYX3_BASE_PATH`) Support & Local Preview

`jyx3` supports deploying both at root `/` (local dev, Cloudflare Pages, custom domains) and under a subpath `/jynew/` (GitHub Pages):
- Controlled by `JYX3_BASE_PATH` (default `/`).
- Runtime root-relative URLs go through `withBasePath()` (`src/platform/basePath.ts`).
- `vite.config.ts` rewrites emitted CSS `url(/assets/...)` references, prefixes `dist/mods/catalog.json` entries, emits `dist/.nojekyll`, and copies `dist/index.html` to `dist/404.html`.

To locally build and preview the exact GitHub Pages subpath configuration:
```powershell
cd jyx3
$env:JYX3_BASE_PATH = '/jynew/'
pnpm run build:all
pnpm exec vite preview --port 1420
# Open http://localhost:1420/jynew/
```

---

## 4. Optional Cloudflare Pages Auto-Deploy

The workflow includes an optional `deploy-cloudflare-pages` job (root path `/`, zero bandwidth limit) bound to the protected **`cloudflare-pages` Environment** that activates once you configure:
- **Repository Variable**: `CF_PAGES_PROJECT` (your Cloudflare Pages project name, lowercase alphanumeric + hyphens)
- **Environment Secrets (`cloudflare-pages`)**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (protected with `chenggongchina` as required reviewer)

---

## 5. Deployment Security & Access Control

Official deployment to `jynew/jynew` is restricted strictly to the repository administrator (**`chenggongchina`**) via defense-in-depth:
1. **GitHub Repository Rulesets**:
   - `gh-pages` branch Ruleset: blocks force-push, deletion, and non-admin updates.
   - `jyx3-web-assets` tag Ruleset: blocks non-admin tag creation, update, and deletion.
2. **GitHub Environment Protection**:
   - `github-pages` (and `cloudflare-pages`) Environments require `chenggongchina` approval (`Required reviewers`).
3. **Workflow & Local CLI Guards**:
   - `.github/workflows/deploy-jyx3-web.yml` enforces an upfront `authorize` job (`github.actor == 'chenggongchina' && github.triggering_actor == 'chenggongchina'`), passes all inputs via validated `env:` variables (zero shell injection), and verifies `jyx3-web-assets.tar.gz` SHA-256 against `jyx3-web-assets.manifest.json` before extraction.
   - `scripts/deploy-gh-pages.ts` and `scripts/publish-web-assets.ts` verify `gh api user --jq .login == chenggongchina`, repo admin permission, git origin consistency, and clean `jyx3` worktree (`--allow-dirty` override) before building or pushing.
