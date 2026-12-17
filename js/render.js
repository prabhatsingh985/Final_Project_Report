/*
 * Turns the editor state + a college template into the report's HTML.
 * report.html paginates it in the browser with Paged.js (A4 pages, page numbers,
 * table of contents) and it is saved as a PDF through the browser's print dialog.
 */
(function () {
  const { sanitizeHTML, escapeHTML: esc, countWords } = window.ReportUtil;

  const isImage = (src) => typeof src === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src);
  const has = (html) => countWords(html) > 0 || /<img|<table/i.test(html || '');

  function joinAnd(items) {
    if (items.length <= 1) return items.join('');
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }

  // Returns { title, css, body } for report.html to put in place before paginating.
  // Fill in anything an older or hand-edited draft lacks, so building never throws.
  function withDefaults(state) {
    const s = Object.assign({}, state);
    const str = (v) => (typeof v === 'string' ? v : '');
    const d = Object.assign({}, s.details || {});
    ['title', 'branch', 'session', 'semester', 'supervisor', 'supervisorDesignation', 'coordinator', 'hod', 'dean', 'ackOther']
      .forEach((k) => { d[k] = str(d[k]); });
    d.students = (Array.isArray(d.students) ? d.students : [])
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({ name: str(x.name), roll: str(x.roll) }));
    s.details = d;
    s.abstract = str(s.abstract);
    s.references = str(s.references);
    ['symbols', 'abbreviations', 'paperPages', 'chapters'].forEach((k) => { if (!Array.isArray(s[k])) s[k] = []; });
    s.chapters = s.chapters.filter(Boolean).map((c) => ({
      key: c.key,
      intro: Object.assign({ html: '', figures: [] }, c.intro || {}),
      subsections: (Array.isArray(c.subsections) ? c.subsections : []).filter(Boolean),
    }));
    s.sdg = Object.assign({ goal: '', contribution: '', impact: '' }, s.sdg || {});
    ['rows', 'targets'].forEach((k) => { if (!Array.isArray(s.sdg[k])) s.sdg[k] = []; });
    s.contribution = Object.assign({}, s.contribution || {});
    s.appendices = (Array.isArray(s.appendices) ? s.appendices : []).filter((b) => b && typeof b === 'object')
      .map((b) => ({ title: str(b.title), html: str(b.html), figures: Array.isArray(b.figures) ? b.figures : [] }));
    return s;
  }

  function build(rawState, t) {
    const state = withDefaults(rawState);
    const d = state.details;
    const st = t.style;
    const students = d.students.filter((s) => s.name.trim() || s.roll.trim());
    // Names only in running text ("We A, B, C and D hereby declare…"); roll numbers go in the signature blocks.
    const studentsInline = joinAnd(students.filter((s) => s.name.trim()).map((s) => esc(s.name.trim())));
    const blank = (v, fallback) => (v && v.trim() ? esc(v.trim()) : fallback || '……………………');

    const toc = []; // { id, label (html), level, front }
    const figures = []; // { id, label }
    const tables = [];

    // Text copied from a PDF arrives with a hard break at the end of every printed line,
    // so each line would become its own paragraph (6 pt gaps, ragged right edge).
    // Join a line to the next when the sentence clearly carries on.
    const ENDS_SENTENCE = /[.!?:;]["'”’)\]]*$/;
    const allBold = (el) => {
      const t = el.textContent.replace(/\s+/g, ' ').trim();
      const b = Array.from(el.querySelectorAll('b')).map((x) => x.textContent).join('').replace(/\s+/g, ' ').trim();
      return !!t && b === t;
    };
    const carriesOn = (prevText, nextText) => {
      const a = prevText.replace(/\s+/g, ' ').trim();
      const b = nextText.replace(/\s+/g, ' ').trim();
      if (!a || !b || ENDS_SENTENCE.test(a) || /\((?:#|eq|\d+\.\d+)\)$/i.test(a) || /\((?:#|eq|\d+\.\d+)\)$/i.test(b)) return false;
      return /^[a-z(]/.test(b) || /[,\-–—(&]$/.test(a) || /\b(the|a|an|of|and|or|to|in|on|for|with|by|as|is|are|was|were|that|which|from|at|its|their|this|these)$/i.test(a);
    };
    // A line that ends in a full stop can still be mid-paragraph in a PDF ("…time and location.
    // The structured…"). If the line is about as long as the longest line around it, it ran to
    // the right margin, so it was not the end of a paragraph.
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    const NOT_PROSE = /^([•●▪◦·\-–*]|\d{1,2}[.)]\s|\(?[a-z][.)]\s|(table|figure|fig\.)\s*[\d:.\-–—]|\(?\d+(\.\d+)+\)?\s)/i;
    const EQ_MARK = /\((?:#|eq|\d+\.\d+)\)$/i;
    const fullLine = (prevText, nextText, maxLen) => {
      const a = norm(prevText);
      const b = norm(nextText);
      return maxLen >= 50 && a.length >= 0.8 * maxLen && !!b && !NOT_PROSE.test(b)
        && !EQ_MARK.test(a) && !EQ_MARK.test(b);
    };
    const PDF_LINE = 160; // longer than any printed line, shorter than most real paragraphs
    function joinBrokenLines(box) {
      // line breaks inside one paragraph
      box.querySelectorAll('p').forEach((p) => {
        if (p.closest('table, li')) return;
        const brs = Array.from(p.querySelectorAll('br'));
        if (!brs.length) return;
        const maxLen = Math.max(...p.innerHTML.split(/<br\s*\/?>/i).map((seg) => {
          const d = document.createElement('div'); d.innerHTML = seg; return norm(d.textContent).length;
        }).filter((n) => n <= PDF_LINE), 0);
        // decide every break first (text of this line only and of the next line), then join
        brs.map((br) => {
          let before = '';
          for (let n = br.previousSibling; n && n.nodeName !== 'BR'; n = n.previousSibling) before = n.textContent + before;
          let after = '';
          for (let n = br.nextSibling; n && n.nodeName !== 'BR'; n = n.nextSibling) after += n.textContent;
          return carriesOn(before, after) || fullLine(before, after, maxLen) ? br : null;
        }).forEach((br) => { if (br) br.replaceWith(document.createTextNode(' ')); });
      });
      // separate paragraphs, one per printed line
      const lineParas = Array.from(box.children).filter((el) => el.tagName === 'P' && !allBold(el)
        && norm(el.textContent).length <= PDF_LINE);
      const maxLen = lineParas.length >= 3 ? Math.max(...lineParas.map((el) => norm(el.textContent).length)) : 0;
      let p = box.firstElementChild;
      let lastLine = p ? p.textContent : ''; // the most recently joined line of p
      while (p) {
        const next = p.nextElementSibling;
        if (p.tagName === 'P' && next && next.tagName === 'P' && !allBold(p) && !allBold(next)
          && (carriesOn(lastLine, next.textContent)
            || (norm(lastLine).length <= PDF_LINE && fullLine(lastLine, next.textContent, maxLen)))) {
          lastLine = next.textContent;
          p.append(' ', ...Array.from(next.childNodes));
          next.remove();
          continue; // check the grown paragraph against the one after
        }
        p = next;
        lastLine = p ? p.textContent : '';
      }
    }

    // ---------- helpers that number tables & figures ----------
    function rich(html, ctx) {
      const box = document.createElement('div');
      box.innerHTML = sanitizeHTML(html);
      joinBrokenLines(box);
      box.querySelectorAll('table').forEach((tbl) => {
        if (tbl.parentElement && tbl.parentElement.closest('table')) return;
        ctx.tables += 1;
        const num = `${ctx.ch}.${ctx.tables}`;
        const id = `tbl-${ctx.ch}-${ctx.tables}`;
        let caption = '';
        const prev = tbl.previousElementSibling;
        if (prev && prev.tagName === 'P') {
          const m = prev.textContent.trim().match(/^table\s*(?:\d[\d.]*\s*[:.\-–—]?|[:\-–—])\s*(.+)$/i);
          if (m) { caption = m[1].trim(); prev.remove(); }
        }
        const cap = document.createElement('p');
        cap.className = 'tbl-caption';
        cap.id = id;
        cap.textContent = `Table ${num}` + (caption ? `: ${caption}` : '');
        tbl.before(cap);
        tables.push({ id, label: esc(cap.textContent) });
      });
      // Subsections pasted as a bold line such as "1.1.1 Background" become 12 pt italic
      // subsection headings, as the guidelines ask.
      box.querySelectorAll('p').forEach((para) => {
        if (para.closest('table, li')) return;
        const text = para.textContent.replace(/\s+/g, ' ').trim();
        if (text.length > 150 || !/^\d+(\.\d+){2,}\.?\s+\S/.test(text)) return;
        const bolded = Array.from(para.querySelectorAll('b')).map((x) => x.textContent).join('').replace(/\s+/g, ' ').trim();
        if (bolded !== text) return;
        const h = document.createElement('h3');
        h.className = 'subsec';
        h.textContent = text;
        para.replaceWith(h);
      });
      // Equations: a short paragraph ending in "(#)", "(eq)" or an old number like "(4.1)"
      // becomes a centred equation numbered (chapter.n) on the right.
      const EQ_END = /\s*\((?:#|eq|\d+\.\d+)\)((?:\s*<\/[a-z]+>)*)\s*$/i;
      box.querySelectorAll('p').forEach((para) => {
        if (para.closest('table')) return;
        const text = para.textContent.trim();
        if (text.length > 200 || !/\((?:#|eq|\d+\.\d+)\)$/i.test(text)) return;
        ctx.eqs = (ctx.eqs || 0) + 1;
        const eq = document.createElement('div');
        eq.className = 'eq';
        eq.innerHTML = `<span class="eq-body">${para.innerHTML.replace(EQ_END, '$1')}</span><span class="eq-no">(${ctx.ch}.${ctx.eqs})</span>`;
        para.replaceWith(eq);
      });
      return box.innerHTML;
    }

    function figs(list, ctx) {
      return (list || []).filter((f) => isImage(f.src)).map((f) => {
        ctx.figs += 1;
        const num = `${ctx.ch}.${ctx.figs}`;
        const id = `fig-${ctx.ch}-${ctx.figs}`;
        const label = `Figure ${num}` + ((f.caption || '').trim() ? `: ${esc(f.caption.trim())}` : '');
        const w = Math.min(100, Math.max(25, parseInt(f.width, 10) || 100));
        figures.push({ id, label });
        return `<figure class="fig" id="${id}"><img src="${f.src}" style="width:${w}%" alt=""><figcaption>${label}</figcaption></figure>`;
      }).join('');
    }

    // ---------- title page ----------
    const titlePage = `
<section class="title-page">
  <div class="tp-group">
    <div class="tp-a">A</div>
    <div class="tp-report">PROJECT REPORT</div>
    <div class="tp-on">On</div>
    <div class="tp-title">${blank(d.title, 'Project Title')}</div>
  </div>
  <div class="tp-group">
    <div class="tp-14">Submitted In Partial Fulfillment of the Requirements</div>
    <div class="tp-14">For the Degree of</div>
    <div class="tp-degree">${esc(t.degree)}</div>
    <div class="tp-in">In</div>
    <div class="tp-branch">${d.branch.trim() ? esc(d.branch.trim().toUpperCase()) : '[BRANCH NAME]'}</div>
  </div>
  <div class="tp-group">
    <div class="tp-14">Submitted By</div>
    <div class="tp-students">${(students.length ? students : [{ name: 'Student Name', roll: 'Roll No' }]).map((s) => `<div>${esc(s.name.trim())}${s.roll.trim() ? ` (${esc(s.roll.trim())})` : ''}</div>`).join('')}</div>
  </div>
  <div class="tp-group">
    <div class="tp-under">Under the Supervision of</div>
    <div class="tp-14">${blank(d.supervisor, 'Supervisor Name')}${d.supervisorDesignation.trim() ? `, ${esc(d.supervisorDesignation.trim())}` : ''}</div>
  </div>
  <div class="tp-group">
    ${t.logos.college ? `<img class="tp-logo" src="${esc(t.logos.college)}" alt="">` : ''}
    <div class="tp-14">${esc(t.name)}</div>
    ${t.university.name ? '<div class="tp-14">Affiliated to</div>' : ''}
    ${t.logos.university ? `<img class="tp-logo" src="${esc(t.logos.university)}" alt="">` : ''}
  </div>
  <div class="tp-group">
    ${t.university.name ? `<div class="tp-14">${esc(t.university.name)}</div>` : ''}
    ${t.university.place ? `<div class="tp-12">${esc(t.university.place)}</div>` : ''}
    <div class="tp-12">(SESSION: ${blank(d.session, '')})</div>
  </div>
</section>`;

    // ---------- front matter ----------
    const sigBlocks = (students.length ? students : [{ name: '', roll: '' }]).map((s) => `
      <div class="sig"><div>Signature:</div><div>Name: ${esc(s.name.trim())}</div><div>Roll No.: ${esc(s.roll.trim())}</div><div>Date:</div></div>`).join('');

    const front = [];
    const frontSection = (id, title, body, cls) => {
      toc.push({ id, label: title, level: 1, front: true });
      front.push(`<section class="front ${cls || ''}" id="${id}"${front.length ? '' : ' data-front-start'}><h1 class="fm-title">${title}</h1>${body}</section>`);
    };

    // Guideline order: Cover Page, then Inside Cover Page (same content), then Declaration.
    const insideCover = titlePage.replace('<section class="title-page">', '<section class="title-page inside">');

    frontSection('fm-declaration', 'DECLARATION', `
      <p class="fm-body">${t.text.declaration({ studentsInline: studentsInline || '……………………' })}</p>
      <div class="sig-grid">${sigBlocks}</div>
      <div class="auth-grid">
        <div><div>${blank(d.supervisor, 'Project Guide')}</div><div>(Project Guide)</div></div>
        ${[[d.coordinator, 'Project Coordinator'], [d.hod, 'Head of Department'], [d.dean, 'Dean Academics']]
          // Formats made on the site only print the signatories the student filled in.
          .filter(([v]) => !t.custom || v.trim())
          .map(([v, role]) => `<div><div>${blank(v)}</div><div>(${role})</div></div>`).join('')}
      </div>`, 'declaration');

    frontSection('fm-certificate', 'CERTIFICATE', `
      <p class="fm-body">${t.text.certificate({
        title: blank(d.title), studentsInline: studentsInline || '……………………', branch: blank(d.branch),
        universityInline: esc(t.university.inline), plural: students.length > 1,
        guide: blank(d.supervisor), session: blank(d.session, ''),
      })}</p>
      <div class="cert-sign">
        <div><b>Date:</b></div>
        <div class="guide-sign"><div><b>${blank(d.supervisor)}</b></div>${d.supervisorDesignation.trim() ? `<div>${esc(d.supervisorDesignation.trim())}</div>` : ''}<div><b>(Project Guide)</b></div></div>
      </div>`, 'certificate');

    const guideName = d.supervisor.trim() ? esc(d.supervisor.trim()) + (d.supervisorDesignation.trim() ? `, ${esc(d.supervisorDesignation.trim())}` : '') : '……………………';
    const ackParas = t.text.acknowledgement({
      guide: guideName, guidePronoun: d.supervisorPronoun || 'his',
      semester: d.semester.trim() ? esc(d.semester.trim()) : '',
      other: (d.ackOther || '').trim() ? esc(d.ackOther.trim()) : '', otherPronoun: d.ackOtherPronoun || 'his',
    });
    frontSection('fm-ack', 'ACKNOWLEDGEMENT', `
      ${ackParas.map((p) => `<p class="fm-body">${p}</p>`).join('')}
      <div class="sig-grid">${sigBlocks}</div>`, 'ack');

    frontSection('fm-abstract', 'ABSTRACT', `<div class="abstract">${sanitizeHTML(state.abstract) || '<p></p>'}</div>`, 'abstract-page');

    // ---------- chapters ----------
    const chapters = [];
    let n = 0;
    for (const tc of t.chapters) {
      n += 1;
      const ctx = { ch: n, figs: 0, tables: 0 };
      const chId = `ch-${n}`;
      const head = `<div class="chapter-head"><div class="chapter-no">CHAPTER - ${n}</div><h1 class="chapter-title">${esc(tc.title.toUpperCase())}</h1></div>`;
      toc.push({ id: chId, label: `<b>CHAPTER ${n}:</b> ${esc(tc.title.toUpperCase())}`, level: 1 });
      let body = '';

      if (tc.kind === 'sdg') {
        const s = state.sdg;
        const rows = s.rows.filter((r) => r.no || (r.name || '').trim() || (r.relevance || '').trim());
        if (rows.length) {
          body += `<table class="sdg-table"><thead><tr><th>SDG No.</th><th>SDG Name</th><th>Relevance to Project</th></tr></thead><tbody>${
            rows.map((r) => `<tr><td class="nowrap">${r.no ? 'SDG ' + esc(r.no) : ''}</td><td>${esc(r.name)}</td><td>${esc(r.relevance)}</td></tr>`).join('')}</tbody></table>`;
        }
        const part = (label, html) => (has(html) ? `<p class="sdg-label"><b>${label}</b></p>${rich(html, ctx)}` : '');
        body += part('Goal:', s.goal);
        body += part('Project Relevance &amp; Contribution:', s.contribution);
        body += part('Impact Highlights:', s.impact);
        const targets = s.targets.filter((r) => (r.area || '').trim() || (r.target || '').trim() || (r.contribution || '').trim());
        if (targets.length) {
          body += `<table class="sdg-targets"><thead><tr><th>Focus Area</th><th>SDG Target (Code &amp; Summary)</th><th>Project Contribution</th></tr></thead><tbody>${
            targets.map((r) => `<tr><th>${esc(r.area)}</th><td>${esc(r.target)}</td><td>${esc(r.contribution)}</td></tr>`).join('')}</tbody></table>`;
        }
      } else {
        const ch = state.chapters.find((c) => c.key === tc.key) || { intro: { html: '', figures: [] }, subsections: [] };
        body += rich(ch.intro.html, ctx) + figs(ch.intro.figures, ctx);
        let i = 0;
        for (const sub of ch.subsections) {
          const title = (sub.title || '').trim();
          if (!title && !has(sub.html) && !(sub.figures || []).some((f) => isImage(f.src))) continue;
          i += 1;
          const id = `sec-${n}-${i}`;
          toc.push({ id, label: `${n}.${i} ${esc(title)}`, level: 2 });
          body += `<h2 class="sec" id="${id}">${n}.${i}&nbsp;&nbsp;${esc(title)}</h2>` + rich(sub.html, ctx) + figs(sub.figures, ctx);
        }
      }
      chapters.push(`<section class="chapter" id="${chId}"${n === 1 ? ' data-main-start' : ''}>${head}${body}</section>`);
    }

    // ---------- back matter ----------
    const back = [];
    const refs = String(state.references || '').split(/\r?\n/)
      .map((l) => l.replace(/^\s*(\[\d+\]|\d+[.)])\s*/, '').trim()).filter(Boolean);
    if (state.sortReferences) refs.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    if (refs.length) {
      toc.push({ id: 'bm-references', label: '<b>REFERENCES</b>', level: 1 });
      back.push(`<section class="back" id="bm-references"><h1 class="fm-title">REFERENCES</h1><div class="refs">${
        refs.map((r, i) => `<div class="ref"><span class="ref-no">[${i + 1}]</span><span>${esc(r)}</span></div>`).join('')}</div></section>`);
    }
    const pages = (state.paperPages || []).filter((p) => isImage(p.src));
    if (pages.length) {
      toc.push({ id: 'bm-paper', label: '<b>PUBLISHED RESEARCH PAPER</b>', level: 1 });
      back.push(`<section class="back paper" id="bm-paper"><h1 class="fm-title">PUBLISHED RESEARCH PAPER</h1>${
        pages.map((p, i) => `<div class="paper-page${i === 0 ? ' first' : ''}"><img src="${p.src}" alt=""></div>`).join('')}</section>`);
    }
    // Appendices: A = Contribution of the Project, then the student's own (B, C…).
    let appNo = 0;
    const nextLetter = () => String.fromCharCode(65 + appNo++);
    const contrib = t.contribution.filter((c) => has(state.contribution[c.key]));
    if (contrib.length) {
      const L = nextLetter();
      const appTitle = `APPENDIX ${L}: CONTRIBUTION OF THE PROJECT`;
      toc.push({ id: 'bm-contribution', label: `<b>${appTitle}</b>`, level: 1 });
      let lastGroup = null;
      const ctx = { ch: L, figs: 0, tables: 0 };
      const parts = contrib.map((c) => {
        let out = '';
        if (c.group && c.group !== lastGroup) out += `<h2 class="sec">4.&nbsp;&nbsp;${esc(c.group)}</h2>`;
        lastGroup = c.group || null;
        out += `<${c.group ? 'h3 class="subsec"' : 'h2 class="sec"'}>${esc(c.num)}.&nbsp;&nbsp;${esc(c.title)}</${c.group ? 'h3' : 'h2'}>${rich(state.contribution[c.key], ctx)}`;
        return out;
      });
      back.push(`<section class="back" id="bm-contribution"><h1 class="fm-title">${appTitle}</h1>${parts.join('')}</section>`);
    }
    for (const a of state.appendices) {
      if (!a.title.trim() && !has(a.html) && !a.figures.some((f) => isImage(f.src))) continue;
      const L = nextLetter();
      const id = `bm-app-${L}`;
      const appTitle = `APPENDIX ${L}${a.title.trim() ? ': ' + esc(a.title.trim().toUpperCase()) : ''}`;
      const ctx = { ch: L, figs: 0, tables: 0 };
      toc.push({ id, label: `<b>${appTitle}</b>`, level: 1 });
      back.push(`<section class="back" id="${id}"><h1 class="fm-title">${appTitle}</h1>${rich(a.html, ctx)}${figs(a.figures, ctx)}</section>`);
    }

    // ---------- lists (built last, placed after the abstract) ----------
    const lists = [];
    const listSection = (id, title, body) => {
      toc.splice(toc.findIndex((e) => !e.front), 0, { id, label: title, level: 1, front: true });
      lists.push(`<section class="front" id="${id}"><h1 class="fm-title">${title}</h1>${body}</section>`);
    };
    const entryList = (items) => `<ul class="toc-list">${items.map((it) => `
      <li class="toc-l2"><a href="#${it.id}"><span class="t">${it.label}</span><span class="dots"></span><span class="pg" data-pg-for="${it.id}"></span></a></li>`).join('')}</ul>`;
    if (tables.length) listSection('fm-tables', 'LIST OF TABLES', entryList(tables));
    if (figures.length) listSection('fm-figures', 'LIST OF FIGURES', entryList(figures));
    const symbols = state.symbols.filter((r) => (r.symbol || '').trim() || (r.meaning || '').trim());
    if (symbols.length) listSection('fm-symbols', 'LIST OF SYMBOLS', `<table class="pairs">${symbols.map((r) => `<tr><td>${esc(r.symbol)}</td><td>${esc(r.meaning)}</td></tr>`).join('')}</table>`);
    const abbrs = state.abbreviations.filter((r) => (r.abbr || '').trim() || (r.full || '').trim());
    if (abbrs.length) listSection('fm-abbr', 'LIST OF ABBREVIATIONS', `<table class="pairs">${abbrs.map((r) => `<tr><td>${esc(r.abbr)}</td><td>${esc(r.full)}</td></tr>`).join('')}</table>`);

    const tocHTML = `<section class="front toc" id="fm-toc"><h1 class="fm-title">TABLE OF CONTENTS</h1>
      <div class="toc-page-label">Page</div>
      <ul class="toc-list">${toc.map((e) => `
        <li class="toc-l${e.level}${e.front ? ' toc-front' : ''}"><a href="#${e.id}"><span class="t">${e.label}</span><span class="dots"></span><span class="pg" data-pg-for="${e.id}"></span></a></li>`).join('')}
      </ul></section>`;

    const m = st.margins;
    const pageCSS = `
@page { size: ${st.pageSize}; margin: ${m.top} ${m.right} ${m.bottom} ${m.left};
  @bottom-center { content: var(--pn); font-family: ${st.font}; font-size: 12pt; } }
:root { --font: ${st.font}; --body: ${st.bodySize}; --lh: ${st.lineHeight}; --lh-front: ${st.frontLineHeight || 1.5}; --h: ${st.headingSize}; --sub: ${st.subheadingSize}; --front: ${st.frontBodySize}; --list: ${st.listSize}; }`;

    return {
      title: (d.title || 'Project Report').trim(),
      css: pageCSS,
      body: [titlePage, insideCover, front.join('\n'), tocHTML, lists.join('\n'), chapters.join('\n'), back.join('\n')].join('\n'),
    };
  }

  window.ReportRenderer = { build };
})();
