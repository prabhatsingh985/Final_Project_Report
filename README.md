# Project Report Maker

A B.Tech report editor built with Astro and Tailwind CSS 4. Astro builds static pages for the start screen (`/`), editor (`/editor/`) and report preview (`/preview/`). Students edit their reports, read college guidelines and generate PDFs in their own browsers. There is no application server, login or database.

## Run locally

Use Node.js 22.23.4 or newer and npm. From the project directory run

```sh
npm ci
npm run dev
```

Open the local URL printed by Astro. To check the production build, run `npm run build` followed by `npm run preview`. Keep the same origin (scheme, host and port) to reuse a browser draft. Use **My draft → Save to a file** to move a draft to another origin, device or teammate.

## Student workflow

1. Choose the built-in I.T.S Engineering College template, upload guidelines or a sample report, or set up a custom format by hand.
2. Check the format and add project details. Paste chapters from Word or Google Docs. The editor keeps bold, italic, lists and tables while the college template controls the typography.
3. Add diagrams to sections. Figures and tables are numbered by chapter. A line like `Table: Comparison of methods` immediately before a table supplies its caption.
4. Select **Preview** at the top of the editor. If title-page details are missing, choose **Edit details** or **Preview anyway**. Check the report, then select **Download PDF** and choose **Save as PDF** in the print dialog. **Back to editor** returns to your work.

Choose **Edit** beside **Chapters** in the sidebar or **Edit chapters** under the progress bar on mobile. Rename chapters, use the arrows to reorder them, add a chapter or use the trash icon to remove one. Select **Save changes** to update the outline, numbering and table of contents. Deleting a chapter also removes its text and images after confirmation.

Guidelines can be text PDFs, DOCX, TXT or a classmate's JSON format. Check the extracted margins, font, spacing, chapters, word limits and certificate wording in **College format**. Scanned PDFs need a text version. **Save format file** exports the format separately from the draft.

Browser storage is limited. If the editor warns that images are too large to autosave, export a draft file before closing the tab. The preview can also read a draft directly from its opener. Drafts use the original `project-report-maker.draft.v1` and `project-report-maker.step` keys.

## Structure

| Path | Responsibility |
| --- | --- |
| `src/pages/index.astro`, `src/pages/editor.astro` | Start and editor routes sharing the same workspace |
| `src/components/` | Navigation, instructions, start choices, illustrations and page examples |
| `src/styles/` | Tailwind theme, responsive layouts and generated editor controls |
| `src/scripts/editor.js` | Step navigation, existing form logic, uploads and draft storage |
| `src/engine/shared.js` | Registers templates and shared utilities for both pages |
| `src/engine/` | Paste cleanup, college formats, guideline parsing, HTML rendering, Paged.js and print rules |
| `src/pages/preview.astro` | Paginated report with a screen-only download toolbar |
| `public/assets/` and `public/js/vendor/pdfjs/` | College logos and PDF.js at the paths the engine expects |
| `tests/` | Browser regression tests and a local HTTP load test |

To add a college, copy `src/engine/templates/its-greater-noida.js` with a new ID and update the names, logos, chapters, signatories and fixed text. Put logos under `public/assets/<college>/`, reference them as `/assets/<college>/…` and import the template once in `src/engine/shared.js`.

## Hosting and traffic

Build with `npm ci` and `npm run build`. Publish **only `dist/`** at the root of the site. The included `wrangler.jsonc` uses [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/binding/) without a Worker script. For a local Cloudflare preview use `npx wrangler dev --local`.

- HTML can revalidate on each visit. [Cloudflare headers](https://developers.cloudflare.com/workers/static-assets/headers/) in `public/_headers` cache content-hashed JS, CSS and local fonts for a year. Stable logo and PDF.js paths get a shorter lifetime. Configure equivalent rules if using another host.
- Paged.js is requested only for report previews. PDF.js and its worker load only when reading a PDF. Editing, saving and pagination create no API traffic.
- Keep the editor, report page and assets on the same origin. Avoid per-request server rendering. A new origin cannot read existing students’ local drafts.

## Social previews

Set `PUBLIC_SITE_URL` to the public HTTPS origin in the build environment or a local `.env` file before running `npm run build`. For example, use `PUBLIC_SITE_URL=https://reports.example.org` with your own domain. The build falls back to Astro's configured site or `CF_PAGES_URL` when available. Without an origin, the image path is relative and some social platforms may skip the preview.

Share the homepage link. All routes use the same public card, and sharing a link never includes a student's draft. The wide card is `public/social/preview.jpg` (1200 × 630). Use `square.jpg` (1080 × 1080) and `story.jpg` (1080 × 1920) from the same directory for direct uploads.

## Verification

Build first. The Playwright tests use installed Chrome on Windows and Playwright Chromium elsewhere. Set `PLAYWRIGHT_CHANNEL` to override that choice. Use `npx playwright install chromium` if you need the Playwright browser.

```sh
npm run build
npm test
npm run test:load
```

Set `TEST_SERVER` to `dev` or `cloudflare` before `npm test` to check Astro development mode or the local Wrangler emulator. The Cloudflare run also verifies asset cache headers and checks that project files are private.

The load test starts a local Astro preview on loopback and schedules 1,700 HTTP GETs per second for 60 seconds. It models ten fresh visits per guideline PDF and report preview, including JS, fonts, CSS, logos and the PDF libraries. It checks response status and body size, reports throughput and p95 latency, and exits unsuccessfully for errors or throughput below 100,000 requests/minute. Use `npm run test:load -- 10` for a shorter run.

100,000 requests per minute is about 1,667 HTTP requests per second. A single visit can involve several requests. Local results measure this machine and the static build. Before launch, validate an authorized staging deployment under the expected regional traffic mix, including cold caches and deadline bursts. Monitor edge cache hits, p95 latency, 429 and 5xx responses. The included test only contacts localhost.
