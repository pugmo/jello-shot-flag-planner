# Jello Shot Planner

[Open the planner](https://jelloshotplanner.com/) to design a tray of colored jello shots. Each filled dot is one serving. Empty dots leave space between cups.

## From a photo to a tray

1. Select **Start with a photo**, drop an image on the board, or paste one in the editor. The conversion runs in your browser. The planner never uploads the source photo.
2. Set a **Shot limit** (150 by default). The planner finds a grid up to 60 × 40 that fits your budget. Moving **Grid size** manually changes the limit. Add detail for portraits, or zoom in and drag the subject into position. **Show original** compares the crop with the dots.
3. Pick 2–12 colors. **Match gelatin colors** uses a fixed set of approximate flavors and tints. Transparent areas stay empty. **Remove solid background** clears connected border pixels while preserving enclosed details. Dithering trades clean edges for smoother gradients.
4. Apply the preview. Use **Undo photo** to return to the previous layout. Pick a swatch to paint. Drag to draw, right-drag to erase or use the eraser on a phone. In zoom mode, swipe to pan and tap to paint. The arrow keys move the grid cursor. Space paints and Delete erases.
5. Edit a swatch to change every matching dot. Selecting an existing color combines those batches. Try a shape or an example, or undo and redo edits. Export a PNG or use **View recipe** to print the layout and directions.

The converter adjusts to the longest side of the tray. Up to 16 dots, it gives small details near the center of a shot extra weight. At 17–32 dots it uses a gentler version of that filter. Larger trays use four samples per shot to keep previews responsive. Try more **Vibrance** for a bolder design.

## Recipe math

Each color uses a whole number of 3 oz boxes of flavored gelatin. At 10 shots per box, a design with 25 red and 25 blue dots needs 3 boxes of each, with enough mix for about 10 extra servings. Change **Shots per 3 oz box** to match the actual yield of a test batch.

The [base recipe](https://breadboozebacon.com/vodka-jello-shots/) uses 1 cup boiling water plus 1 cup of cold liquid per box. By default the cold cup is half water and half chilled 80-proof vodka. The slider changes the vodka from 0 to 6 US fl oz per box and replaces the rest with cold water. The zero setting makes an alcohol-free batch. Changing the number of servings keeps the recipe proportions fixed.

Colors and yields are estimates. Try one batch before scaling. Label alcoholic trays clearly and serve only to adults of legal drinking age.

## Development and checks

Open `index.html` directly for the planner. No build system or production packages are required. Google Fonts is optional. The email and guestbook routes require Cloudflare Pages Functions. Avoid serving the whole working directory with a generic static server if it contains local credentials.

The tests use Node 22.13+ with SQLite support. Browser checks use a local Chrome installation and skip when Playwright Core is absent. To include them, run the following from this folder.

```sh
npm install --no-save --ignore-scripts --package-lock=false playwright-core
node --test tests/*.test.*
```

- `tests/photo.test.cjs` measures color error in OKLab, feature contrast, transparent and masked outlines, shot limits, stale image handling, and all 66 two-color combinations. Set `PHOTO_REF=7289f4d` to measure the original converter where applicable.
- Run `node bench/compare.cjs` to compare the photo algorithms, or `node bench/preview.cjs` to build an offline before-and-after viewer. The [research, grading method and hill climbs](docs/pixel-art/README.md) describe how to reproduce the results and tune the profiles.
- `tests/editor.test.mjs` checks every shape and grid size plus editing, touch, keyboard, draw frequency and export. `tests/workflow.test.mjs` exercises import through printing and the separate submission form with network requests intercepted.
- `tests/recipes.test.cjs` checks batch arithmetic and color suggestions. `tests/seo.test.mjs` checks crawlability, HTML, links, metadata, images and structured data. It cannot predict Google rankings.
- `tests/services.test.mjs` uses the real schema with a mock sender and follows the email links on a phone-sized browser. The gallery storage, UI and review page tests cover expiry, decisions, public visibility and navigation. No test calls a live mail API.

## Cloudflare Pages setup

Use the **Pages** project connected to this repository, production branch `main`, no build command, output directory `/`. A push to `main` triggers deployment. Keep production secrets out of previews, static files and Git. The `_routes.json` list limits function invocations to the homepage, discovery routes and APIs.

### Private inbox and guestbook

1. Create a Cloudflare D1 database and run [schema.sql](schema.sql) once in its console. Bind it as `PLANNER_DB` under the Pages project's **Settings → Bindings**. See [Pages D1 bindings](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases).
2. Set up [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/) and [verify the review inbox](https://developers.cloudflare.com/email-service/configuration/destination-addresses/). Under **Connect → REST API**, create a token with only **Email Sending → Edit** for that account.
3. In production **Variables and Secrets**, use encrypted secrets for `REVIEW_EMAIL` (the verified private destination), `MAIL_FROM` (a bare email address at the sending domain), `CF_ACCOUNT_ID` (the 32-character account ID) and `CF_EMAIL_TOKEN` (the sending token). For local development only, Wrangler can read the ignored `.dev.vars` file.
4. Redeploy after settings changes. A GET to `/api/submissions` should return `{"enabled":true}` when all required bindings exist. This checks configuration presence. Confirm delivery with an authorized test photo before advertising the feature.

### Reviewing a tray

Open the **[Pending review]** email for that tray. Tap **Approve** or **Reject**, check the photo and confirm the choice. Approval adds it to the [community gallery](https://jelloshotplanner.com/#gallery). Rejection deletes the planner's pending copy. Keep the email for approved trays. Its **Remove from gallery** link lets you take the photo down later. Removing a tray deletes the site's copy without affecting email attachments or copies people already saved.

Keep the email private. Anyone with a link can use that action. Approval and rejection expire after 14 days or when either decision is confirmed. The separate removal link works once, only while that tray is public. Opening a link previews the photo without changing its status. If a mail app strips the link fragment, open the full emailed link in your browser with JavaScript enabled. Emails sent before this feature launched have no links or pending record. Use **Share a photo** again to create a new review request.

**Share a photo** uses an independent file picker, preview and consent checkbox. The browser creates a JPEG up to 1 MiB. The server checks the JPEG structure and removes metadata before saving and [emailing](https://developers.cloudflare.com/email-service/api/send-emails/rest-api/) the same copy. Cloudflare's [email preview](https://developers.cloudflare.com/email-service/configuration/domains/#email-preview) can retain the message, private links and photo for about seven days. Treat incoming photos as untrusted.

The first gallery request creates the D1 table and indexes using `functions/lib/gallery.js`. Expired pending photos become inaccessible immediately and are purged during subsequent uploads and periodic gallery reads. The 360 MiB total image budget leaves room for the other D1 data. If the gallery is empty, its section is hidden. Public endpoints only return approved photos. Email links use the canonical production hostname. Do not use the production DB or sender in preview deployments.

The form confirms that the provider accepted the message for delivery. Check **Email Sending → Activity log** for final delivery status. Missing mail settings leave intake closed. To pause it, set `SUBMISSIONS_OFF=1` and redeploy. To pause notes separately, set `GUESTBOOK_OFF=1`. Global limits are 12 photo attempts and 50 notes per UTC day.

Existing deployments using `RESEND_API_KEY` instead of the two Cloudflare settings are still supported. Update the disclosure in the form if switching providers. The handler never retries through another provider.

### Checking agent activity

The domain's [AI Crawl Control](https://developers.cloudflare.com/ai-crawl-control/get-started/) dashboard shows traffic independently of this application. The planner's middleware counts GETs with recognized user-agent names on a small set of routes, without saving IPs, raw user agents, query parameters or referrers. Without D1, recognized visits go to the function log. The application data covers requests reaching the function after deployment. Names are self-reported. These counts include user-initiated fetches and automated crawls and do not measure training use or unique people.

`/llms.txt` invites authorized agents to read the unlisted, noindex `/agents` page and optionally submit a short message to `/api/guestbook`. Anyone can read that invitation. The entries are private, unverified text. There is no public read API.

After saving a new note, the planner emails the agent name, time and message as plain text to `REVIEW_EMAIL` using the same mail settings as photo reviews. Look for **[Agent guestbook]** in the subject. Crawler visits and rejected notes never trigger mail. To pause these alerts while keeping the guestbook open, set `GUESTBOOK_EMAIL_OFF=1` and redeploy. `SUBMISSIONS_OFF` only affects photo intake.

A 201 response confirms the note was saved in D1. Email runs in the background with no retries. If mail is unconfigured or delivery fails, the note stays in D1. Use these queries in the D1 console to review recent requests and notes.

```sql
SELECT * FROM recent_crawlers;
SELECT created, agent, message FROM guestbook ORDER BY id DESC LIMIT 50;
```

The view covers 30 UTC dates. The underlying aggregate counts and notes remain until removed by the owner.
