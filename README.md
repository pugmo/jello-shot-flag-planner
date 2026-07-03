# 🍮 Jello Shot Planner

A little browser tool for designing a **jello shot layout** for any party — paint a
grid where each cell is one shot, pick any colors, and get an exact prep + shopping
list (gelatin boxes and spirit) for what you painted.

It ships with a US flag as the default layout so the page is never blank, but it's a
**general-purpose planner**: birthdays, team colors, holidays, logos — any occasion.

## Features

- **Paintable grid** — click or drag to paint cells. Right-click erases.
- **Any shape** — rectangle, circle, star, heart, triangle, or diamond. Cells outside the shape turn off and aren't counted.
- **Full color picker** — add any colors, rename them (e.g. flavor labels), remove any swatch.
- **Color from a photo** — upload a photo or logo and auto-convert it into a bounded dot design, with a live preview. Runs entirely in your browser; the image never leaves your device.
- **Resizable grid** — set columns × rows. Clear the grid in one click.
- **Live prep list** — running count of each color and the total number of shots.
- **Liquor & shopping list** — a strength slider sets how strong each jello shot is vs. a traditional 1.5 oz shot, then totals the gelatin boxes and spirit (in oz / cups / bottles) for what you've painted. Each color is treated as its own flavor/box.
- **Instructions modal** — step-by-step recipe with the exact vodka/water split and yield for your current settings.
- **Four themes** — Light (default), Dark, Sage, Rosé. Follows your OS by default and remembers your pick.
- **Loads a US flag by default** — a clean 13-stripe flag with a solid Bright Blue canton (23 × 13).
- **Export PNG** — save a picture of the plan to print or share.

### Color from a photo

Upload a photo or logo and the planner turns it into a buyable dot design — the
key trick is that it always reduces to a **small, bounded set of flavors** so the
shopping list stays real. The whole pipeline runs client-side (no upload). A live
preview updates as you tweak:

- **Detail** — grid size. Keeps the photo's aspect ratio and caps at the app's 60 × 40.
- **Flavors** — how many colors to quantize to (3–12, default 6). The result can land lower if near-identical colors merge.
- **Vibrance** — auto-contrast + a saturation boost so the dots pop (0 = untouched).
- **Dither** — Floyd–Steinberg error diffusion; smoother gradients at low flavor counts, at the cost of a busier, speckled look.
- **Drop background** — if one color dominates the border, those cells become empty instead of a flavor (great for logos on a solid backdrop).

Under the hood it samples each cell in linear light, then quantizes and matches
colors in **OKLab** (a perceptual space) so the result looks the way your eye
expects. **Apply to grid** replaces the palette and grid; **Undo photo** restores
your previous design.

### Strength model

Baseline is a standard vodka jello-shot recipe: 1 box (3 oz) + 1 cup boiling water +
½ cup cold water + ½ cup vodka → ~10 shots. Boiling water is fixed at 1 cup/box; the
remaining cup is split between vodka and cold water. The strength slider slides that
split — turn it up and the spirit crowds out the water. Past ~1 cup of vodka per box
there's no water left to set, and the tool warns you. Swap vodka for any 80-proof spirit.

## Run it

Static site — no build step.

```bash
# from the project folder, any static server works, e.g.:
npx serve .
# or just open index.html in a browser
```

Fonts (Plus Jakarta Sans / Space Grotesk) load from Google Fonts over the network and
fall back to system fonts offline — nothing else is fetched.

## Deploy (Cloudflare Pages)

The site is plain static files, so it deploys anywhere. The intended target is
**Cloudflare Pages** connected to this repo:

- **Framework preset:** None · **Build command:** *(blank)* · **Output directory:** `/`
- Attach your custom domain under the Pages project's **Custom domains** tab.

Every push to `main` redeploys automatically. (Any other static host — GitHub Pages,
Netlify, plain nginx — works the same way; there's nothing to build.)

## Tweaking

- Starter colors live in the `DEFAULT_PALETTE` array at the top of [`app.js`](app.js).
- Theme palettes are CSS variables at the top of [`styles.css`](styles.css) (keyed by `data-theme`); the matching PNG-export colors are in the `THEME_PNG` map in [`app.js`](app.js).
- The default flag layout is in `generateFlag()`.
- Recipe constants (`SHOT_OZ`, `CUP_OZ`, box yield) are near the top of [`app.js`](app.js).

---

🍮 Plan responsibly. Please drink responsibly too.
