/*
 * Runs inside the generated report tab, after Paged.js has laid out the pages.
 * Page numbering rule: cover and inside cover unnumbered, Declaration starts at i,
 * Chapter 1 starts again at 1, chapter first pages show no number. The same rule fills the table of contents,
 * so the footer numbers and the contents always agree.
 */
(function () {
  function roman(n) {
    const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
    return out;
  }

  // Added after Paged.js has processed the page's stylesheets, so these stay screen-only.
  const PREVIEW_CSS = `
@media screen {
  html { background: #d9dde3; }
  .pagedjs_pages { display: flex; flex-direction: column; align-items: center; padding: 80px 0 40px; }
  .pagedjs_page { background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.18); margin-bottom: 22px; }
  .rp-toolbar { position: fixed; top: 0; left: 0; right: 0; z-index: 40; display: flex; align-items: center; gap: 14px;
    padding: 12px 22px; background: #fff; border-bottom: 1px solid #cfd5dd; font: 14px system-ui, sans-serif; color: #1d2430; }
  .rp-toolbar b { font-size: 15px; }
  .rp-toolbar .rp-back { color: #4f46e5; text-decoration: none; font-weight: 600; margin-right: 8px; }
  .rp-toolbar .rp-tip { color: #5d6675; font-size: 13px; }
  .rp-toolbar .rp-spacer { flex: 1; }
  .rp-toolbar button { font: 600 15px system-ui, sans-serif; padding: 9px 18px; border-radius: 8px; cursor: pointer;
    background: #4f46e5; color: #fff; border: 0; }
}
@media print { .rp-toolbar { display: none !important; } }`;

  // "Preparing…" cover, attached outside <body> so Paged.js doesn't paginate it.
  let cover = null;
  let done = false;
  document.addEventListener('DOMContentLoaded', () => {
    if (done) return;
    cover = document.createElement('div');
    cover.textContent = 'Preparing your report…';
    cover.setAttribute('style', 'position:fixed;inset:0;display:grid;place-items:center;background:#d9dde3;font:600 18px system-ui,sans-serif;color:#333;z-index:50;padding:24px;text-align:center');
    document.documentElement.appendChild(cover);
  });

  // Never leave the person staring at "Preparing…": say what went wrong and how to recover.
  let failBox = null;
  function fail(reason) {
    if (done || failBox) return;
    const box = document.createElement('div');
    box.setAttribute('style', 'position:fixed;inset:0;display:grid;place-items:center;background:#d9dde3;font:16px/1.5 system-ui,sans-serif;color:#222;z-index:60;padding:24px');
    box.innerHTML = `<div style="max-width:560px;background:#fff;border-radius:12px;padding:28px 30px;box-shadow:0 2px 12px rgba(0,0,0,.15)">
      <b style="font-size:18px">The report could not be prepared.</b>
      <p style="margin:12px 0" class="rp-reason"></p>
      <p style="margin:12px 0">Go back to the editor, press <b>Ctrl+Shift+R</b> there to load the latest version of the site, then click <b>Generate PDF</b> again.</p>
      <a href="index.html" style="color:#4f46e5;font-weight:600">← Back to editor</a></div>`;
    box.querySelector('.rp-reason').textContent = reason;
    if (cover) cover.remove();
    failBox = box;
    document.documentElement.appendChild(box);
  }
  window.__reportFail = fail;
  window.addEventListener('unhandledrejection', (e) => fail('Error: ' + ((e.reason && e.reason.message) || e.reason || 'unknown')));
  window.addEventListener('error', (e) => { if (e.error) fail('Error: ' + e.error.message); });
  // Very large reports take a while; this only fires if layout has truly stalled.
  setTimeout(() => fail('Laying out the pages took too long. If your report has many large images, try fewer or smaller ones.'), 120000);

  function finish() {
    if (done) return;
    done = true;
    if (failBox) failBox.remove(); // a harmless error was reported, but the layout still finished
    const style = document.createElement('style');
    style.textContent = PREVIEW_CSS;
    document.head.appendChild(style);
    if (cover) cover.remove();

    const pages = Array.from(document.querySelectorAll('.pagedjs_page'));
    const startEl = document.querySelector('[data-main-start]');
    const start = startEl ? pages.indexOf(startEl.closest('.pagedjs_page')) : pages.length;
    // Guideline: cover pages unnumbered; Declaration → TOC in roman (i, ii, iii);
    // chapters onwards in arabic (1, 2, 3); no number shown on a chapter's first page.
    const frontEl = document.querySelector('[data-front-start]');
    const frontStart = frontEl ? pages.indexOf(frontEl.closest('.pagedjs_page')) : 1;
    const label = (i) => (i < frontStart ? '' : i < start ? roman(i - frontStart + 1) : String(i - start + 1));
    const chapterFirst = new Set(Array.from(document.querySelectorAll('.chapter-head'))
      .map((el) => pages.indexOf(el.closest('.pagedjs_page'))));

    pages.forEach((p, i) => p.style.setProperty('--pn', JSON.stringify(chapterFirst.has(i) ? '' : label(i))));
    document.querySelectorAll('[data-pg-for]').forEach((el) => {
      const target = document.getElementById(el.getAttribute('data-pg-for'));
      const page = target && target.closest('.pagedjs_page');
      el.textContent = page ? label(pages.indexOf(page)) : '';
    });

    const bar = document.createElement('div');
    bar.className = 'rp-toolbar';
    bar.innerHTML = `<a href="index.html" class="rp-back">← Back to editor</a><b>Your report is ready</b><span>${pages.length} pages</span>
      <span class="rp-tip">In the print window, set Destination to “Save as PDF”.</span>
      <span class="rp-spacer"></span><button type="button">Download PDF</button>`;
    bar.querySelector('button').addEventListener('click', () => window.print());
    document.body.appendChild(bar);
    document.documentElement.classList.add('ready');
  }

  // The editor tab hands over its draft directly; if the report was opened in the
  // same tab (pop-up blocked) the draft saved in this browser is used instead.
  function loadDraft() {
    try {
      const p = window.opener && window.opener.__reportPayload;
      if (p) return JSON.parse(p);
    } catch (e) { /* opener gone or not ours */ }
    try { return JSON.parse(localStorage.getItem('project-report-maker.draft.v1') || 'null'); } catch (e) { return null; }
  }

  function buildContent() {
    const state = loadDraft();
    const template = window.CustomFormat.resolveTemplate(state);
    if (!template) {
      fail('There is no report to show yet. Fill in your project in the editor first.');
      done = true; // keep this message up after Paged.js finishes its (empty) layout
      return;
    }
    const r = window.ReportRenderer.build(state, template);
    document.title = r.title;
    const style = document.createElement('style');
    style.textContent = r.css;
    document.head.appendChild(style);
    document.body.innerHTML = r.body;
  }

  window.PagedConfig = { auto: true, before: buildContent, after: finish };
})();
