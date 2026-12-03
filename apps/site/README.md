# `@ludex/site` — Ludex Landing Page & Documentation

Static Next.js App Router + [Fumadocs](https://fumadocs.dev) site deployed to GitHub Pages at `https://cleeryy.github.io/ludex/`.

## Source of truth

Root [`docs/`](../../docs/) is the **only** canonical location for documentation.

- Never hand-edit files under `apps/site/content/docs/` or `apps/site/public/images/`.
- Edit the Markdown files under root `docs/`, then run `pnpm --filter @ludex/site sync` to regenerate the Fumadocs MDX pages, sidebar `meta.json` trees, rewritten links and copied assets.
- CI runs `node apps/site/scripts/sync-docs.mjs` followed by `git diff --exit-code` so generated content cannot drift from `docs/`.

## Local commands

```bash
# Install workspace dependencies from repository root
pnpm install

# Sync docs from root docs/ into apps/site/content/docs/
pnpm --filter @ludex/site sync

# Run local dev server (defaults to BASE_PATH=/ludex -> http://localhost:3000/ludex/)
BASE_PATH="" pnpm --filter @ludex/site dev

# Build static export into apps/site/out/
pnpm --filter @ludex/site build

# Verify every internal link and asset in apps/site/out/
pnpm --filter @ludex/site check:links

# WCAG AA contrast audit of the light and dark token sets
pnpm --filter @ludex/site check:contrast

# Run Playwright smoke checks against apps/site/out/ under /ludex/
node apps/site/scripts/smoke.mjs
```

## Landing structure and asset slots

- The landing is composed in `src/app/(home)/page.tsx` from `src/components/sections/`; it does not use the Fumadocs home layout.
- Every product capture goes through `src/lib/media.ts` (`SHOTS`). The landing reads the canonical `readme/`, `docs/`, `mobile/` and `console/` sets refreshed by `pnpm screenshots` and `pnpm screenshots:console`; files are copied from `docs/assets/screenshots/` by `EXTRA_ASSETS` in `scripts/sync-docs.mjs`. No section hardcodes an image path. The console slot (`SHOTS.consoleStage`) is the swap point if the TV composition changes again.
- Type is self-hosted under `src/fonts/` (SIL OFL 1.1, licences alongside the files) and loaded with `next/font/local`.
- The docs routes still use Fumadocs. Shared tokens, the docs chrome and the site utilities live in `src/app/global.css`.

## Custom domain & base path

The build reads `BASE_PATH` (default `/ludex`) and `SITE_URL` (default `https://cleeryy.github.io/ludex`).
To switch to a custom domain later, set `BASE_PATH=""` and `SITE_URL="https://ludex.example.com"` in `.github/workflows/pages.yml` and add a `CNAME` file under `apps/site/public/`.
