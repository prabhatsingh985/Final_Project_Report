# Project Report Maker

A website for final-year B.Tech students. They pick their college, paste their project content, and download the report as a PDF in the college's official major-project format.

- No login and no server code. It's a static site.
- The start page offers two ways in: **Select your college** (a ready-made format) or **Upload your guideline** (any college, see below).
- The editor then shows one step at a time (Basic details → Abstract → each chapter → References → Appendix → Download), with Back/Next buttons and a progress bar. Optional fields are folded away.
- Drafts autosave in the browser. **My draft → Save to a file / Open a saved file** move a draft between computers or teammates.
- Content pasted from Word, Google Docs or PDFs keeps bold, italic, lists and tables. Fonts, colours and sizes are dropped, so the college format decides the look.
- Diagrams and images are uploaded per section. They are numbered *Figure 3.1, 3.2…* and listed automatically.
- Tables pasted into the content are numbered *Table 2.1…*. A line such as `Table: Comparison of methods` directly above a table becomes its caption.
- Title page, declaration, certificate, acknowledgement, table of contents, lists of tables/figures, and page numbers (Roman for the front pages, Arabic from Chapter 1) are generated.

## Run it locally

Any static web server works. With Python:

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. Opening `index.html` directly as a file won't work properly.

## Host it

Upload the folder as-is to any static host (GitHub Pages, Netlify, Cloudflare Pages, Vercel). There is no build step.

## How it works

| File | Role |
|---|---|
| `index.html`, `js/app.js`, `css/app.css` | The editor |
| `js/sanitize.js` | Cleans pasted HTML |
| `js/templates/*.js` | One file per built-in college: page set-up, fixed text, chapter list |
| `js/custom-format.js` | Formats made on the site: plain settings stored inside the draft, turned into a template |
| `js/guideline-reader.js` | Reads an uploaded guideline or sample report in the browser and fills in a format |
| `js/vendor/pdfjs/` | [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), used only to read the text of uploaded PDFs |
| `js/render.js` | Builds the report HTML from the draft and the college template |
| `report.html`, `js/report-runtime.js`, `css/report.css` | Lays the report out into A4 pages with [Paged.js](https://pagedjs.org) and adds page numbers; **Download PDF** opens the browser's print dialog |

## Uploaded guidelines (any college)

Students upload their college's guideline (PDF or Word) and, if they have one, a sample report. Everything runs in the browser, with no AI and no server:

- From the text it recognises page margins (inches, cm or mm), paper size, font, text and heading sizes, line spacing, the chapter list with its sections (1.1, 1.2…), the abstract word limit, the college and university names, and the declaration / certificate / acknowledgement wording, with names replaced by `{placeholders}`.
- From a Word (.docx) sample it also reads the file's real margins, font, size and line spacing. Rules written in the guideline win over these.
- The student checks the result on the **College format** step and can change anything. A scanned PDF (photos of pages) has no text to read; the Word version works instead.
- **Save format file** downloads the format as `.json`. A classmate uploads it in the same box and skips the checking.

The format travels inside the draft (`customFormat`), so the report tab and shared draft files use it too.

## Add a built-in college

1. Copy `js/templates/its-greater-noida.js` to a new file and change the `id`, names, logos, signatories, chapters and fixed text.
2. Put the logos in `assets/<college>/`.
3. Add a `<script>` tag for the new file in **both** `index.html` and `report.html`.

The new college then shows up in the college dropdown.
