# Jello Shot Planner

People turn a photo or drawing into a grid of colored shots, then follow a
shopping list and recipe for each color. Keep copy and features useful for any
occasion. The cocktail is the starting example. The US flag is another preset.
Keep preset-specific choices in `loadExample()` and `generateFlag()`.

## Stack and files

- Keep the planner build-free and usable by opening `index.html`. Use plain
  HTML, CSS and vanilla JavaScript. Avoid new runtime dependencies. The optional
  Google Fonts stylesheet has system-font fallbacks.
- Cloudflare Pages deploys jelloshotplanner.com automatically from `main` with
  the repository root as output. See `README.md` for setup and service bindings.
- `index.html` contains the editor, dialogs, submission form, sponsors, recipe
  guide, FAQ and metadata. Keep visible content, JSON-LD, social previews,
  `robots.txt` and `sitemap.xml` consistent. `og-image.html` is the source for
  `og-image.png`. Sponsor creatives live in `ads/`.
- `styles.css` defines layout and light, dark, sage and rose theme tokens.
  Use classes and theme variables across `photo.css`, `recipe.css` and `seo.css`.
  Keep the pre-paint theme script, `initTheme()`, `setTheme()` and the flat
  `THEME_PNG` export colors in sync. Follow the OS until a theme is saved.

## Editor and recipe invariants

- Load `recipes.js` before `app.js`. Keep functions small and derive the editor
  UI from `state`. Each entry of `cells` is a hex color or `null`. One painted
  active cell equals one shot. `recomputeActive()` uses `insideShape()` to clear
  cells outside the mask. Keep the grid, palette and tally consistent after edits.
- Preserve touch, pointer and keyboard editing. Group a stroke into one undo
  step and coalesce tally updates during painting. Photo application resets
  edit history and saves a separate snapshot for `undoImageToGrid()`.
- Photo conversion stays local. `imgEls` holds the dialog controls. Cache the
  bounded source and linear-light samples. Respect transparency, edge-connected
  background removal, crop, the shot budget and the 60 × 40 grid limit.
  `computeImageResult()` quantizes in OKLab with optional dithering. Use
  `Recipes.colors` for gelatin matching. Apply the latest preview to the grid.
- `updateTally()` counts used colors and calls `updateLiquor()`. Both the summary
  and printable recipe use `Recipes.calculate()`. Round up boxes separately per
  color, even for shades sharing a flavor. Each 3 oz box uses 8 US fl oz boiling
  water plus 8 fl oz cold liquid. `strength` is the spirit portion in fl oz per
  box (0–6). Changing `yieldPerBox` changes serving size and box counts only.

## Optional services

- `share.js` handles a separately selected finished-tray photo. Require consent
  before sending a resized JPEG to `functions/api/submissions.js` for private
  email review. Never auto-publish or send the planner source image. Keep
  recipients and credentials in server bindings, outside tracked files.
- `functions/lib/gallery.js` initializes D1 gallery storage. Only approved JPEGs
  can be returned by `/api/gallery` and rendered by `gallery.js`. Keep review
  tokens in email link fragments and POST bodies, never in request URLs or
  logs. The GET entry point and preview must never change moderation state.
  Require an explicit confirmation POST and atomically consume the action's key.
- `llms.txt` points to `agents.html`. The guestbook endpoint accepts voluntary
  private notes. `functions/_middleware.js` counts self-reported crawler requests
  on selected routes. Keep raw visitor data out of counts and allow the static
  planner to work through service outages.
- `_routes.json` limits function invocations. `_headers` controls static responses.
  `schema.sql` defines D1 storage and `functions/lib/intake.js` enforces body
  sizes and daily quotas. Keep both public write endpoints bounded.

## Checks

Run `node --check app.js` and `node --test` with a recent Node release supporting
`node:sqlite`. Tests cover image accuracy, editor geometry, recipes, SEO and
services using in-memory SQLite and mocked mail. Browser checks use optional
`playwright-core` and Chrome. Check for skips before reporting browser coverage.
