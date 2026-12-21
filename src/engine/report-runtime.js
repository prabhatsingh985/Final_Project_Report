/*
 * Runs inside the generated report tab, after Paged.js has laid out the pages.
 * Page numbering rule: one unnumbered cover, Declaration starts at i,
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

  // Keep the status and controls outside the content submitted to Paged.js.
  const ui = document.querySelector('#preview-ui').content;
  const cover = ui.querySelector('.rp-status');
  const bar = ui.querySelector('.rp-toolbar');
  for (const link of ui.querySelectorAll('.rp-back')) {
    link.addEventListener('click', event => {
      // Return to the exact edit in the original tab when it is still open.
      try {
        if (window.opener?.location.pathname === '/editor/') {
          event.preventDefault();
          window.opener.focus();
          window.close();
        }
      } catch { /* use the regular editor link if the opener navigated away */ }
    });
  }
  document.documentElement.append(cover);
  let done = false;
  function fail(reason) {
    if (done) return;
    cover.querySelector('strong').textContent = 'Couldn’t prepare the preview';
    const message = cover.querySelector('.rp-reason');
    message.textContent = reason;
    message.hidden = false;
    cover.querySelector('.rp-back').hidden = false;
  }
  window.__reportFail = fail;
  window.addEventListener('unhandledrejection', (e) => fail('Error: ' + ((e.reason && e.reason.message) || e.reason || 'unknown')));
  window.addEventListener('error', (e) => { if (e.error) fail('Error: ' + e.error.message); });
  // Very large reports take a while; this only fires if layout has truly stalled.
  setTimeout(() => fail('Laying out the pages took too long. If your report has many large images, try fewer or smaller ones.'), 120000);

  function finish() {
    if (done) return;
    done = true;
    cover.remove();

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

    bar.querySelector('.rp-count').textContent = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`;
    // Scale only the on-screen sheets. Keep the print dimensions unchanged.
    const fit = () => {
      const sheet = pages[0];
      if (!sheet?.offsetWidth) return;
      const scale = Math.min(1, (document.documentElement.clientWidth - 24) / sheet.offsetWidth);
      document.documentElement.style.setProperty('--preview-scale', scale);
    };
    fit();
    window.addEventListener('resize', fit);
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

  // Measure at print size, independently of the preview window. Leave a small
  // allowance for rounding when Paged.js converts physical units into pixels.
  function fitTitlePage({ pageSize, margins }) {
    const title = document.querySelector('.title-page');
    const [width, height] = pageSize === 'Letter' ? ['8.5in', '11in'] : ['210mm', '297mm'];
    title.style.width = `calc(${width} - ${margins.left} - ${margins.right} - 2px)`;
    title.style.height = `calc(${height} - ${margins.top} - ${margins.bottom} - 3px)`;
    const fits = () => title.clientWidth > 0 && title.clientHeight > 0
      && title.scrollHeight <= title.clientHeight && title.scrollWidth <= title.clientWidth;

    // Keep the original typography whenever it fits. Tighten leading before
    // reducing cover text and logos together. Never clip or hide a student.
    if (!fits()) title.style.lineHeight = '1.15';
    for (let percent = 98; !fits() && percent >= 70; percent -= 2) {
      title.style.setProperty('--cover-scale', percent / 100);
    }
    if (!fits()) return false;
    title.style.removeProperty('width');
    return true;
  }

  function buildContent() {
    const state = loadDraft();
    const template = window.CustomFormat.resolveTemplate(state);
    if (!template) {
      fail('There is no report to show yet. Fill in your project in the editor first.');
      done = true; // keep this message up after Paged.js finishes its (empty) layout
      return;
    }
    const issue = window.CustomFormat.teamLimitError(state.details?.students, template.maxStudents);
    if (issue) {
      fail(issue);
      done = true;
      return;
    }
    const r = window.ReportRenderer.build(state, template);
    document.title = r.title;
    const style = document.createElement('style');
    style.textContent = r.css;
    document.head.appendChild(style);
    document.body.innerHTML = r.body;
    if (!fitTitlePage(template.style)) {
      document.body.replaceChildren();
      fail('The cover does not fit on one page. Reduce the margins or shorten the title or college details, then preview again.');
      done = true;
    }
  }

  window.PagedConfig = { auto: true, before: buildContent, after: finish };
})();
