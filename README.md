# Image Gallery (GitHub Pages Ready)

A fast, lossless React + Vite + TypeScript image gallery built primarily for **GitHub Pages**. Upload new images directly to the [`images/`](./images) folder on GitHub.com and GitHub Actions automatically rebuilds, verifies byte-for-byte image integrity, and updates your live site.

## Features

- **Automatic `images/` discovery** — Drop images (`.png`, `.jpg`, `.jpeg`, `.jfif`, `.webp`, `.avif`, `.gif`, `.svg`, `.bmp`, `.ico`, `.tif`, `.tiff`) into `images/` (including nested subfolders). No manual list to edit.
- **Zero quality loss** — Images are served and copied **byte-for-byte** into `dist/images/` with no compression, resizing, or base64 inlining (`assetsInlineLimit: 0`). Verified automatically via SHA-256 on every build ([`scripts/verify-build.mjs`](./scripts/verify-build.mjs)).
- **Auto-refresh on GitHub uploads** — Every upload/replacement in `images/` triggers [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml). Image URLs include a cache-busting `?v=` token so replaced files with the same name display immediately.
- **Pagination & URL sync** — Configurable page size (`12`, `24`, `48`, `96`), ellipsis navigation, range summary, and `?page=` / `?q=` / `?sort=` / `?size=` / `?folder=` query-parameter sync.
- **Maximize & zoom viewer** — Native `<dialog>` lightbox with cursor-centered wheel/pinch zoom up to **800%**, drag-to-pan, double-click **Fit ↔ 1:1** toggle, native browser **Fullscreen** (`F`), transparency checkerboard, crisp/pixelated rendering toggle, and direct **Download original** / **Open original** actions.
- **Search, sort & folder filter** — Natural filename sorting (`img2` before `img10`), size/date sorting, instant filename filter, and subfolder filter.
- **Dark / Light theme** — Follows system preference and persists in `localStorage`.

## Keyboard Shortcuts (Inside Lightbox)

| Key | Action |
| --- | --- |
| `←` / `→` | Previous / next image |
| `+` / `-` | Zoom in / zoom out |
| `0` | Fit to screen |
| `1` | Actual size (1:1 native pixels) |
| `F` | Toggle fullscreen |
| `Esc` | Close viewer |

## Hosting Scripts (Compile, Verify & Print URL)

| Command | Script equivalent | What it does |
| --- | --- | --- |
| `npm run host` | `./scripts/host.sh` | Compiles, verifies SHA-256 image integrity & GitHub Pages config, and prints the exact hosting URL |
| `npm run host:local` | `./scripts/host.sh --local` | Compiles, verifies, and hosts locally at `http://localhost:4173/` (LAN accessible) |
| `npm run push` | `./scripts/host.sh --push` | Compiles, verifies, commits changes, and pushes to trigger GitHub Actions auto-deploy |
| `npm run deploy` | `./scripts/host.sh --deploy` | Compiles, verifies, and publishes `dist/` directly to the `gh-pages` branch |
| `npm run verify` | `node scripts/verify-build.mjs` | Checks `dist/index.html`, `.nojekyll`, `images-manifest.json`, relative URLs, and SHA-256 image match |

Deploy directly to a specific GitHub repository URL:

```bash
./scripts/host.sh --deploy --repo https://github.com/<username>/<repo-name>.git
```

## One-Time GitHub Pages Setup (Recommended — Auto-Updates on Upload)

1. Push this folder as the **root** of its own GitHub repository:
   ```bash
   git init -b main
   git remote add origin https://github.com/<username>/<repo-name>.git
   git add .
   git commit -m "Initial image gallery"
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Wait ~1 minute for the **Deploy to GitHub Pages** workflow to finish. Your live URL will be:
   - `https://<username>.github.io/<repo-name>/` (project repository)
   - `https://<username>.github.io/` (if repo is named `<username>.github.io`)

## Uploading New Images Directly on GitHub

1. Open `https://github.com/<username>/<repo-name>/tree/main/images` (or any subfolder inside `images/`).
2. Click **Add file → Upload files**, drag in your images, and click **Commit changes**.
3. GitHub Actions automatically rebuilds, verifies byte-for-byte quality, and publishes the updated gallery to your live URL (no local commands needed).

## Local Development

```bash
npm install
npm run dev
```

Adding, replacing, or deleting files in `images/` reloads the local gallery automatically.
