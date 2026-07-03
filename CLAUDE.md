# CLAUDE.md

Guidance for working in this repo.

## What this is

A **general-purpose jello shot layout planner** — a small web app for designing
any party layout where each cell is one jello shot, then getting an automatic
prep + shopping list. The user paints a grid in any shape with any colors, and
the app totals the shots per color and computes the gelatin boxes and spirit
needed.

It started as a 4th-of-July flag planner, but the goal now is a **reusable tool
for any occasion** (birthdays, team colors, holidays, logos, etc.). A US flag
happens to be the default starting layout so the page is never blank — treat it
as one example, not the focus. When adding features, keep them
**theme-agnostic**; don't hard-code July-4th / flag-specific assumptions into
shared code paths.

## Trajectory

This is heading toward a **public, monetized site on its own domain** (deployed
via Cloudflare Pages, live at jelloshotplanner.com). That's why the page carries
an FAQ section, ad units (a real sponsor plus placeholders), SEO/OG metadata, and
generic/occasion-neutral copy — it's meant to serve organic search traffic for
any party, not just one holiday. Keep the occasion-neutral framing so the same
page ranks and works for every occasion.

## Stack & deployment

- **Static site, no build step.** Plain HTML + CSS + vanilla JS. No framework,
  no bundler, no npm dependencies. The one external resource is a **Google Fonts**
  stylesheet link (Plus Jakarta Sans / Space Grotesk), with system-font fallbacks
  so it degrades offline.
- Runs by opening `index.html`, or any static server (`npx serve .`).
- Deployed via **Cloudflare Pages** from `main` (preset: None, no build command,
  output dir `/`). Keep it build-free so any static host serves the files
  directly. Every push to `main` auto-redeploys.
- Target is the browser; no Node runtime in production (Node is only used here
  for quick `node --check` and ad-hoc math sanity checks).

## Files

- `index.html` — markup: header (brand + theme switcher), three-column layout
  (controls · grid+ad · prep/liquor), FAQ section, footer, the Instructions
  modal, the "Color from a photo" modal, and a dismissible sticky ad bar. An
  inline `<head>` script sets the theme before first paint to avoid a flash;
  the `<head>` also carries the SEO/OG/Twitter meta + JSON-LD.
- `styles.css` — all styling. **Four theme token sets** at the top (light is the
  `:root` default, plus dark / sage / rose), each keyed off `:root[data-theme=…]`.
- `app.js` — all logic. Single `state` object; functions rebuild DOM from it.
- `ads/` — sponsor creatives (e.g. the 300×250 unit). `robots.txt`, `sitemap.xml`,
  `og-image.png`, and its source `og-image.html` round out the static assets.
- `README.md` — user-facing description.

## Architecture notes (app.js)

- **`state`** holds everything: grid size, `shape`, `theme`, `palette`,
  `cells` (flat array of hex color strings or `null`), `active` (per-cell shape
  mask), `strength`, `yieldPerBox`.
- **Cells store hex colors directly** (not palette indices), so the palette can
  be arbitrary and colors can be added/removed/renamed freely.
- **Shapes** are per-cell masks in `insideShape()` (rectangle, circle, star,
  heart, triangle, diamond). `recomputeActive()` marks cells in/out; out-of-shape
  cells are cleared and excluded from all counts.
- **`updateTally()`** counts used colors → renders the prep list → calls
  **`updateLiquor()`**.
- **`updateLiquor()`** is the ingredient calculator. Baseline recipe constants
  (`SHOT_OZ`, `CUP_OZ`, etc.) model: 1 cup boiling water fixed per box, the
  second cup split between spirit and cold water. The main panel shows just two
  totals (gelatin boxes + spirit); the exact water split, yield, and "too strong
  to set" state are surfaced through the **Instructions modal's** live recipe
  lines (`recipeSummary` / `recipeColdLine` / `recipeYieldLine`) plus a visible
  warning when it won't set. Each color = its own flavor/box.
- **Theme system** — `setTheme()` sets `data-theme` on `<html>` and the active
  switch button; `initTheme()` restores a saved choice from `localStorage`
  (`jspl:theme`) or follows `prefers-color-scheme`, and keeps following the OS
  until the user picks one. `THEME_PNG` maps each theme to the flat colors used
  by the PNG export (canvas can't read the CSS var gradient).
- **`generateFlag()`** paints the default flag into the current grid. It's just
  one preset; it does not auto-resize. Keep presets optional and isolated.
- **Photo → grid** (the "Color from a photo" modal) is an isolated module, all
  its refs under `imgEls`. Fully client-side — the image never leaves the browser.
  Pipeline: decode the image to linear light once (cached in `imgSrc`), average
  per-cell in linear light (cached per grid size in `imgCellCache`), convert to
  **OKLab**, apply vibrance/auto-contrast, then quantize (median-cut seed →
  k-means → merge near-duplicate flavors) and assign each cell nearest — or
  Floyd–Steinberg dither across the grid. Optional drop-background empties cells
  when one color dominates the border. `applyImageToGrid()` commits the result
  and stashes the prior state for a one-level `undoImageToGrid()`. Grid size
  follows the photo's aspect ratio, capped at 60 × 40. Color-space math
  (`srgbToLinear` / `rgbLinToOklab` / `oklabToHex`) is pure and unit-testable.

## Conventions

- Match the existing vanilla style: small focused functions, `state` as the
  single source of truth, rebuild-from-state rather than fine-grained DOM diffing.
- All styling lives in `styles.css` via classes + theme variables — avoid inline
  styles in markup or JS-built DOM.
- No new runtime dependencies or build tooling without a good reason — the
  build-free static deploy is a feature. (Google Fonts is the one accepted
  exception.)
- Keep copy and defaults **generic/occasion-neutral**; the flag is an example.
- Quick checks: `node --check app.js` for syntax; one-off `node -e` scripts are
  fine for verifying layout/recipe math.
