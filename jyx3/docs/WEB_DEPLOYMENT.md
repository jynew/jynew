# JYX3 Automated Web Deployment Guide (`jyx3/docs/WEB_DEPLOYMENT.md`)

> **Level 2 Topic Guide** — Automated GitHub-native Web publishing architecture using **GitHub Releases (Plan-A asset pack) + GitHub Actions → GitHub Pages** (with optional Cloudflare Pages mirror).

---

## 1. Architecture Overview

Because `jyx3/public/assets/` and `jyx3/public/mods/` are generated offline from read-only `../jyx2` (including Unity batchmode 3D exports) and git-ignored, GitHub Actions cannot run Unity directly. Instead, deployment separates **heavy pre-optimized assets** from **fast source code CI**:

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
     Trigger deployment via `gh workflow run deploy-jyx3-web.yml --ref jyx3` or GitHub Actions → **Deploy JYX3 Web → Run workflow**.
   - Only re-run `pnpm run publish:assets` when 3D scenes, textures, audio, or built-in MOD JSONs change.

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
