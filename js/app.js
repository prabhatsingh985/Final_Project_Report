/*
 * Editor page. No accounts, no server: the draft lives in this browser's storage and
 * can be saved to / opened from a .json file to move it between computers or teammates.
 */
(function () {
  const { sanitizeHTML, textToHTML, countWords } = window.ReportUtil;
  const TEMPLATES = window.REPORT_TEMPLATES;
  const CF = window.CustomFormat;
  const STORAGE_KEY = 'project-report-maker.draft.v1';
  const STEP_KEY = 'project-report-maker.step';

  const SDG_NAMES = {
    1: 'No Poverty', 2: 'Zero Hunger', 3: 'Good Health and Well-being', 4: 'Quality Education',
    5: 'Gender Equality', 6: 'Clean Water and Sanitation', 7: 'Affordable and Clean Energy',
    8: 'Decent Work and Economic Growth', 9: 'Industry, Innovation and Infrastructure',
    10: 'Reduced Inequalities', 11: 'Sustainable Cities and Communities',
    12: 'Responsible Consumption and Production', 13: 'Climate Action', 14: 'Life Below Water',
    15: 'Life on Land', 16: 'Peace, Justice and Strong Institutions', 17: 'Partnerships for the Goals',
  };

  let template;
  let state;

  // ---------- small DOM helper ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : String(c));
    }
    return el;
  }

  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- state ----------
  function block(title) {
    return { id: uid(), title: title || '', html: '', figures: [] };
  }

  function newState(t) {
    return {
      v: 1,
      college: t.id,
      details: {
        title: '',
        branch: '',
        session: t.defaults.session,
        semester: t.defaults.semester || '',
        students: [{ name: '', roll: '' }, { name: '', roll: '' }, { name: '', roll: '' }],
        supervisor: '',
        supervisorDesignation: '',
        supervisorPronoun: 'his',
        coordinator: t.defaults.coordinator,
        hod: t.defaults.hod,
        dean: t.defaults.dean,
        ackOther: t.defaults.coordinator ? `${t.defaults.coordinator}, Project Coordinator` : '',
        ackOtherPronoun: 'his',
      },
      abstract: '',
      symbols: [],
      abbreviations: [],
      chapters: t.chapters.filter((c) => c.kind !== 'sdg').map((c) => ({
        key: c.key,
        intro: block(''),
        subsections: c.subsections.map((s) => block(s.title)),
      })),
      sdg: {
        rows: [{ no: '', name: '', relevance: '' }],
        goal: '',
        contribution: '',
        impact: '',
        targets: [{ area: '', target: '', contribution: '' }],
      },
      references: '',
      sortReferences: false,
      paperPages: [],
      contribution: Object.fromEntries(t.contribution.map((c) => [c.key, ''])),
      appendices: [], // further appendices after A (code snippets, dataset details, extra results, questionnaires)
      customFormat: t.custom ? t.format : undefined,
    };
  }

  // Fill in anything missing (older drafts, hand-edited files).
  function normalize(s, t) {
    const base = newState(t);
    if (!s || typeof s !== 'object') return base;
    const out = Object.assign({}, base, s);
    out.details = Object.assign({}, base.details, s.details || {});
    if (!Array.isArray(out.details.students) || !out.details.students.length) out.details.students = base.details.students;
    out.sdg = Object.assign({}, base.sdg, s.sdg || {});
    out.contribution = Object.assign({}, base.contribution, s.contribution || {});
    ['symbols', 'abbreviations', 'paperPages', 'appendices'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
    out.appendices = out.appendices.filter((b) => b && typeof b === 'object').map((b) => Object.assign(block(''), b, { figures: Array.isArray(b.figures) ? b.figures : [] }));
    ['rows', 'targets'].forEach((k) => { if (!Array.isArray(out.sdg[k])) out.sdg[k] = base.sdg[k]; });
    // Keep chapters in template order; reuse saved content by key.
    const saved = Array.isArray(s.chapters) ? s.chapters : [];
    const fixBlock = (b) => Object.assign(block(''), b, { figures: Array.isArray(b && b.figures) ? b.figures : [] });
    const blockHasContent = (b) => !!b && (countWords(b.html) > 0 || /<img|<table/i.test(b.html || '') || (b.figures || []).length > 0);
    out.chapters = base.chapters.map((bc) => {
      const sc = saved.find((c) => c && c.key === bc.key);
      if (!sc) return bc;
      const subs = Array.isArray(sc.subsections) ? sc.subsections : [];
      // In a format made on the site, a chapter nobody has written in yet follows the format's section list.
      if (t.custom && !blockHasContent(sc.intro) && !subs.some(blockHasContent)) return bc;
      return {
        key: bc.key,
        intro: fixBlock(sc.intro || {}),
        subsections: Array.isArray(sc.subsections) ? subs.map(fixBlock) : bc.subsections,
      };
    });
    // Chapters the format no longer has are kept (not shown), so switching formats never loses writing.
    saved.forEach((c) => { if (c && c.key && !out.chapters.some((x) => x.key === c.key)) out.chapters.push(c); });
    if (t.custom) out.customFormat = s.customFormat || t.format;
    out.college = t.id;
    return out;
  }

  function loadInitial() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { saved = null; }
    if (saved && saved.customFormat) saved.customFormat = CF.normalizeFormat(saved.customFormat);
    template = CF.resolveTemplate(saved) || TEMPLATES[Object.keys(TEMPLATES)[0]];
    state = normalize(saved, template);
  }

  // ---------- saving ----------
  let saveTimer = null;
  const statusEl = () => document.getElementById('save-status');
  function setStatus(text, bad) {
    const el = statusEl();
    el.textContent = text;
    el.classList.toggle('bad', !!bad);
  }
  function save() {
    clearTimeout(saveTimer);
    setStatus('Saving…');
    saveTimer = setTimeout(persist, 600);
  }
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setStatus("✓ Saved");
    } catch (e) {
      setStatus('Too many images to keep in the browser. Use My draft → Save to a file so you don’t lose them.', true);
    }
    updateSidebarMarks();
  }

  function exportDraft() {
    const name = (state.details.title || 'project-report').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'project-report';
    const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${name}-draft.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function importDraft(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data && data.customFormat) data.customFormat = CF.normalizeFormat(data.customFormat);
        const t = CF.resolveTemplate(data);
        if (!t) throw new Error('This draft is for a college this site doesn’t have.');
        if (!confirm('Replace everything on this page with the draft file?')) return;
        template = t;
        state = normalize(data, t);
        renderAll();
        persist();
      } catch (e) {
        alert('Could not open that file. ' + (e.message || ''));
      }
    };
    reader.readAsText(file);
  }

  // ---------- form pieces ----------
  function field(label, control, help, cls) {
    return h('label', { class: 'field ' + (cls || '') },
      h('span', { class: 'field-label' }, label),
      control,
      help ? h('span', { class: 'field-help' }, help) : null);
  }

  function textInput(obj, key, placeholder, attrs) {
    return h('input', Object.assign({
      type: 'text', value: obj[key] || '', placeholder: placeholder || '',
      oninput: (e) => { obj[key] = e.target.value; save(); },
    }, attrs || {}));
  }

  function textArea(obj, key, placeholder, rows) {
    return h('textarea', {
      rows: rows || 3, placeholder: placeholder || '',
      oninput: (e) => { obj[key] = e.target.value; save(); },
    }, obj[key] || '');
  }

  function selectInput(obj, key, options, onchange) {
    const sel = h('select', {
      onchange: (e) => { obj[key] = e.target.value; if (onchange) onchange(e.target.value); save(); },
    }, options.map(([v, label]) => h('option', { value: v }, label)));
    sel.value = obj[key] || '';
    return sel;
  }

  function richEditor(obj, key, opts) {
    opts = opts || {};
    const body = h('div', {
      class: 'rte-body', contenteditable: 'true', spellcheck: 'true',
      'data-placeholder': opts.placeholder || 'Type or paste your content here…',
      style: opts.minHeight ? `min-height:${opts.minHeight}px` : null,
    });
    body.innerHTML = obj[key] || '';
    const counter = h('span', { class: 'rte-count' });
    const update = () => {
      const n = countWords(body.innerHTML);
      let t = `${n} word${n === 1 ? '' : 's'}`;
      if (opts.max) t += opts.min ? ` · aim for ${opts.min}–${opts.max}` : ` · max ${opts.max}`;
      counter.textContent = t;
      counter.classList.toggle('over', !!opts.max && n > opts.max);
    };
    body.addEventListener('input', () => {
      obj[key] = body.innerHTML === '<br>' ? '' : body.innerHTML;
      update();
      save();
    });
    body.addEventListener('paste', (e) => {
      e.preventDefault();
      const cd = e.clipboardData;
      const html = cd.getData('text/html');
      const text = cd.getData('text/plain');
      let clean = html ? sanitizeHTML(html) : '';
      if (!clean && text) clean = textToHTML(text);
      if (clean) document.execCommand('insertHTML', false, clean);
    });
    body.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) e.preventDefault();
    });

    const cmd = (command, label, title) => h('button', {
      type: 'button', class: 'rte-btn', title,
      onmousedown: (e) => { e.preventDefault(); document.execCommand(command, false, null); },
    }, label);
    const toolbar = h('div', { class: 'rte-toolbar' },
      cmd('bold', h('b', {}, 'B'), 'Bold (Ctrl+B)'),
      cmd('italic', h('i', {}, 'I'), 'Italic (Ctrl+I)'),
      cmd('underline', h('u', {}, 'U'), 'Underline (Ctrl+U)'),
      h('span', { class: 'rte-sep' }),
      cmd('insertUnorderedList', '• List', 'Bulleted list'),
      cmd('insertOrderedList', '1. List', 'Numbered list'),
      h('span', { class: 'rte-sep' }),
      cmd('superscript', h('span', {}, 'x', h('sup', {}, '2')), 'Superscript'),
      cmd('subscript', h('span', {}, 'x', h('sub', {}, '2')), 'Subscript'),
      cmd('removeFormat', 'Clear style', 'Remove bold/italic from the selection'),
      h('span', { class: 'rte-spacer' }),
      counter);
    update();
    return h('div', { class: 'rte' }, toolbar, body);
  }

  // Images: shrink very large photos so drafts stay small; keep PNG for crisp diagrams.
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Not an image'));
        img.onload = () => {
          const MAX = 1800;
          const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
          const keepPng = /png|gif|webp/i.test(file.type);
          if (scale === 1 && (keepPng || /jpe?g/i.test(file.type))) { resolve(reader.result); return; }
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * scale);
          c.height = Math.round(img.naturalHeight * scale);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(keepPng ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function moveItem(arr, i, d) {
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }

  function figuresEditor(blk) {
    const list = h('div', { class: 'fig-list' });
    const draw = () => {
      list.replaceChildren(...blk.figures.map((f, i) => h('div', { class: 'fig-card' },
        h('img', { src: f.src, alt: '' }),
        h('div', { class: 'fig-fields' },
          field('Caption', textInput(f, 'caption', 'e.g. System architecture of the proposed model')),
          field('Width on page', selectInput(f, 'width', [['100', 'Full width'], ['75', '3/4 width'], ['50', 'Half width']]))),
        h('div', { class: 'fig-actions' },
          h('button', { type: 'button', class: 'icon-btn', title: 'Move up', onclick: () => { moveItem(blk.figures, i, -1); draw(); save(); } }, '↑'),
          h('button', { type: 'button', class: 'icon-btn', title: 'Move down', onclick: () => { moveItem(blk.figures, i, 1); draw(); save(); } }, '↓'),
          h('button', { type: 'button', class: 'icon-btn danger', title: 'Remove', onclick: () => { blk.figures.splice(i, 1); draw(); save(); } }, '✕')))));
    };
    const input = h('input', {
      type: 'file', accept: 'image/*', multiple: true, hidden: true,
      onchange: async (e) => {
        for (const file of Array.from(e.target.files || [])) {
          try {
            const src = await readImage(file);
            blk.figures.push({ id: uid(), src, caption: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), width: '100' });
          } catch (err) { alert(`Could not read ${file.name}.`); }
        }
        e.target.value = '';
        draw();
        save();
      },
    });
    draw();
    return h('div', { class: 'figs' }, list,
      h('label', { class: 'btn small subtle' }, '+ Add diagram / image', input),
      h('span', { class: 'figs-help' }, 'Shown below this text as “Figure n.m” and listed in the List of Figures.'));
  }

  function rowsEditor(arr, columns, makeRow, addLabel) {
    const wrap = h('div', { class: 'rows' });
    const draw = () => {
      wrap.replaceChildren(
        ...arr.map((row, i) => h('div', { class: 'row-item' },
          ...columns.map((c) => h('div', { class: 'row-col', style: `flex:${c.flex || 1}` },
            i === 0 ? h('span', { class: 'field-label' }, c.label) : null,
            c.render ? c.render(row, draw) : (c.multiline ? textArea(row, c.key, c.placeholder, 2) : textInput(row, c.key, c.placeholder)))),
          h('button', { type: 'button', class: 'icon-btn danger', title: 'Remove row', onclick: () => { arr.splice(i, 1); draw(); save(); } }, '✕'))),
        h('button', { type: 'button', class: 'btn small subtle', onclick: () => { arr.push(makeRow()); draw(); save(); } }, addLabel || '+ Add row'));
    };
    draw();
    return wrap;
  }

  function card(id, title, subtitle, ...body) {
    return h('section', { class: 'card', id },
      h('div', { class: 'card-head' }, h('h2', {}, title), subtitle ? h('p', { class: 'card-sub' }, subtitle) : null),
      ...body);
  }

  // A fold-away box for things most students never need. Opens by itself when it already holds something.
  function optional(summary, open, ...body) {
    return h('details', { class: 'more', open: !!open },
      h('summary', {}, summary),
      h('div', { class: 'more-body' }, ...body));
  }

  function tip(...kids) {
    return h('div', { class: 'tip' }, h('span', { class: 'tip-mark' }, 'Tip'), h('div', {}, ...kids));
  }

  const pronouns = [['his', 'his (Sir)'], ['her', 'her (Ma’am)'], ['their', 'their']];

  // ---------- steps ----------
  function collegeSelect() {
    const options = Object.values(TEMPLATES).map((t) => [t.id, t.name]);
    if (state.customFormat) options.push(['custom', `${CF.normalizeFormat(state.customFormat).college || 'My college'} (uploaded format)`]);
    const sel = h('select', {
      onchange: (e) => {
        const id = e.target.value;
        if (id === template.id) return;
        applyTemplate(id === 'custom' ? CF.templateFromFormat(state.customFormat) : TEMPLATES[id]);
        renderAll();
      },
    }, options.map(([v, label]) => h('option', { value: v }, label)));
    sel.value = template.id;
    return sel;
  }

  function detailsCard() {
    const d = state.details;
    const studentsWrap = h('div', { class: 'students' });
    const drawStudents = () => {
      studentsWrap.replaceChildren(
        ...d.students.map((s, i) => h('div', { class: 'row-item' },
          h('div', { class: 'row-col', style: 'flex:2' }, i === 0 ? h('span', { class: 'field-label' }, 'Full name') : null, textInput(s, 'name', `Student ${i + 1}`)),
          h('div', { class: 'row-col' }, i === 0 ? h('span', { class: 'field-label' }, 'Roll number') : null, textInput(s, 'roll', 'Roll no.')),
          d.students.length > 1 ? h('button', { type: 'button', class: 'icon-btn danger', title: 'Remove this student', onclick: () => { d.students.splice(i, 1); drawStudents(); save(); } }, '✕') : null)),
        d.students.length < template.maxStudents
          ? h('button', { type: 'button', class: 'btn small subtle', onclick: () => { d.students.push({ name: '', roll: '' }); drawStudents(); save(); } }, '+ Add student')
          : h('p', { class: 'field-help' }, `Your college allows up to ${template.maxStudents} students per team.`));
    };
    drawStudents();

    const branch = textInput(d, 'branch', 'Start typing, e.g. Computer Science…', { list: 'branch-list' });
    const changedSignatories = d.coordinator !== template.defaults.coordinator || d.hod !== template.defaults.hod || d.dean !== template.defaults.dean;

    return card('sec-details', 'Basic details', 'This goes on the title page, declaration and certificate. You can change it any time.',
      h('datalist', { id: 'branch-list' }, template.branchSuggestions.map((b) => h('option', { value: b }))),
      h('h3', { class: 'sub-h first' }, 'Your project'),
      h('div', { class: 'grid' },
        field('College', collegeSelect(), null, 'span-2'),
        field('Project title', textInput(d, 'title', 'e.g. Smart Attendance System Using Face Recognition'), null, 'span-2'),
        field('Branch', branch),
        field('Session', textInput(d, 'session', 'e.g. May 2026'))),
      h('h3', { class: 'sub-h' }, 'Team members'),
      studentsWrap,
      h('h3', { class: 'sub-h' }, 'Project guide'),
      h('div', { class: 'grid' },
        field('Guide’s name', textInput(d, 'supervisor', 'e.g. Dr. A. K. Singh')),
        field('Guide’s designation', textInput(d, 'supervisorDesignation', 'e.g. Assistant Professor, CSE')),
        field('Call your guide', selectInput(d, 'supervisorPronoun', pronouns), 'Used in the acknowledgement.')),
      optional('College signatories and acknowledgement (already filled in, change only if needed)', changedSignatories,
        h('div', { class: 'grid' },
          field('Semester', textInput(d, 'semester', 'e.g. VIII')),
          field('Project coordinator', textInput(d, 'coordinator')),
          field('Head of Department', textInput(d, 'hod'), 'Change this if your branch has a different HoD.'),
          field('Dean Academics', textInput(d, 'dean')),
          field('Also thank (optional)', textInput(d, 'ackOther', 'Name and role, e.g. Mr. X, Lab Instructor'), 'Leave empty to skip that paragraph.'),
          field('Their pronoun', selectInput(d, 'ackOtherPronoun', pronouns)))));
  }

  function frontCard() {
    const hasLists = state.symbols.length > 0 || state.abbreviations.length > 0;
    const max = template.abstractMax || 250;
    return card('sec-front', 'Abstract', `A short summary of your project: why you did it, what you found, and your conclusion. Up to ${max} words, no tables, figures or references.`,
      richEditor(state, 'abstract', { max, minHeight: 180, placeholder: 'Paste your abstract here…' }),
      tip('The declaration, certificate, acknowledgement and table of contents are made for you. You don’t write them.'),
      optional('Symbols and abbreviations (optional)', hasLists,
        h('h4', { class: 'sub-h4' }, 'List of symbols'),
        rowsEditor(state.symbols, [
          { key: 'symbol', label: 'Symbol', placeholder: 'e.g. ≠', flex: 1 },
          { key: 'meaning', label: 'Meaning', placeholder: 'e.g. Not equal', flex: 4 },
        ], () => ({ symbol: '', meaning: '' }), '+ Add symbol'),
        h('h4', { class: 'sub-h4' }, 'List of abbreviations'),
        rowsEditor(state.abbreviations, [
          { key: 'abbr', label: 'Abbreviation', placeholder: 'e.g. PCA', flex: 1 },
          { key: 'full', label: 'Full form', placeholder: 'e.g. Principal Component Analysis', flex: 4 },
        ], () => ({ abbr: '', full: '' }), '+ Add abbreviation')));
  }

  function chapterCard(tc, ch, n) {
    const subsWrap = h('div', { class: 'subs' });
    const hintFor = (title) => {
      const s = (tc.subsections || []).find((x) => x.title === title);
      return s ? s.hint : '';
    };
    const drawSubs = () => {
      subsWrap.replaceChildren(
        ...ch.subsections.map((s, i) => h('div', { class: 'sub-block' },
          h('div', { class: 'sub-head' },
            h('span', { class: 'sub-num' }, `${n}.${i + 1}`),
            textInput(s, 'title', 'Section title', { class: 'sub-title' }),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move up', onclick: () => { moveItem(ch.subsections, i, -1); drawSubs(); save(); } }, '↑'),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move down', onclick: () => { moveItem(ch.subsections, i, 1); drawSubs(); save(); } }, '↓'),
            h('button', {
              type: 'button', class: 'icon-btn danger', title: 'Remove this section',
              onclick: () => {
                if ((s.html || s.figures.length) && !confirm(`Remove section ${n}.${i + 1} and its content?`)) return;
                ch.subsections.splice(i, 1); drawSubs(); save();
              },
            }, '✕')),
          hintFor(s.title) ? h('p', { class: 'hint' }, hintFor(s.title)) : null,
          richEditor(s, 'html', { placeholder: `Paste the text of ${n}.${i + 1} here…` }),
          figuresEditor(s))),
        h('button', { type: 'button', class: 'btn small subtle', onclick: () => { ch.subsections.push(block('')); drawSubs(); save(); } }, `+ Add section ${n}.${ch.subsections.length + 1}`));
    };
    drawSubs();
    const hasIntro = countWords(ch.intro.html) > 0 || ch.intro.figures.length > 0;
    return card(`sec-ch-${tc.key}`, `Chapter ${n}: ${tc.title}`, tc.hint || 'Paste the text for each section below.',
      tip('Copy from your Word or Google Doc and paste. Bold, lists and tables are kept; the font and size are fixed for you. ',
        'Don’t need a section? Remove it with ✕. Diagrams go under “+ Add diagram / image”.'),
      subsWrap,
      optional(`Text before section ${n}.1 (optional)`, hasIntro,
        h('p', { class: 'hint' }, 'A short opening paragraph for the chapter, shown above the first section.'),
        richEditor(ch.intro, 'html', { placeholder: 'Optional opening text…' }),
        figuresEditor(ch.intro)),
      optional('How to add equations and table captions', false,
        h('ul', { class: 'help-list' },
          h('li', {}, 'Equation: put it in its own paragraph and end it with (#), for example “E = mc² (#)”. It is centred and numbered (', String(n), '.1), (', String(n), '.2)… automatically.'),
          h('li', {}, 'Table caption: write a line like “Table: Comparison of methods” just above a pasted table. It becomes “Table ', String(n), '.1 Comparison of methods”.'))));
  }

  function sdgCard(n, tc) {
    const s = state.sdg;
    const sdgOptions = [['', 'Choose…']].concat(Object.entries(SDG_NAMES).map(([k, v]) => [k, `SDG ${k}: ${v}`]));
    return card('sec-ch-sdg', `Chapter ${n}: ${tc.title}`, 'Pick the UN goals your project helps with, then write a few lines on each part. Empty rows are left out.',
      h('h3', { class: 'sub-h first' }, 'Which SDGs does your project support?'),
      rowsEditor(s.rows, [
        { label: 'SDG', flex: 2, render: (row, redraw) => selectInput(row, 'no', sdgOptions, (v) => { row.name = SDG_NAMES[v] || ''; redraw(); }) },
        { key: 'name', label: 'SDG name', flex: 2 },
        { key: 'relevance', label: 'How it relates to your project', flex: 4, multiline: true, placeholder: 'One or two lines' },
      ], () => ({ no: '', name: '', relevance: '' }), '+ Add SDG'),
      h('h3', { class: 'sub-h' }, 'Goal'),
      richEditor(s, 'goal', { placeholder: 'The goal of your project in a sentence or two…' }),
      h('h3', { class: 'sub-h' }, 'Project relevance and contribution'),
      richEditor(s, 'contribution', { placeholder: 'Why your project supports these goals (bullet points work well)…' }),
      h('h3', { class: 'sub-h' }, 'Impact highlights'),
      richEditor(s, 'impact', { placeholder: 'Two to four short highlights…' }),
      h('h3', { class: 'sub-h' }, 'SDG targets table'),
      rowsEditor(s.targets, [
        { key: 'area', label: 'Focus area', placeholder: 'e.g. Innovation & Research', flex: 2 },
        { key: 'target', label: 'SDG target (code & summary)', placeholder: 'e.g. SDG 9.5 – Promote research and innovation in industry.', flex: 3, multiline: true },
        { key: 'contribution', label: 'Project contribution', flex: 4, multiline: true },
      ], () => ({ area: '', target: '', contribution: '' }), '+ Add target'));
  }

  function referencesCard() {
    const pages = h('div', { class: 'paper-pages' });
    const drawPages = () => {
      pages.replaceChildren(...state.paperPages.map((p, i) => h('div', { class: 'paper-thumb' },
        h('img', { src: p.src, alt: `Page ${i + 1}` }),
        h('span', {}, `Page ${i + 1}`),
        h('div', { class: 'fig-actions row' },
          h('button', { type: 'button', class: 'icon-btn', title: 'Move earlier', onclick: () => { moveItem(state.paperPages, i, -1); drawPages(); save(); } }, '←'),
          h('button', { type: 'button', class: 'icon-btn', title: 'Move later', onclick: () => { moveItem(state.paperPages, i, 1); drawPages(); save(); } }, '→'),
          h('button', { type: 'button', class: 'icon-btn danger', title: 'Remove', onclick: () => { state.paperPages.splice(i, 1); drawPages(); save(); } }, '✕')))));
    };
    drawPages();
    const input = h('input', {
      type: 'file', accept: 'image/*', multiple: true, hidden: true,
      onchange: async (e) => {
        const files = Array.from(e.target.files || []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        for (const f of files) {
          try { state.paperPages.push({ id: uid(), src: await readImage(f) }); } catch (err) { alert(`Could not read ${f.name}.`); }
        }
        e.target.value = '';
        drawPages();
        save();
      },
    });
    const sort = h('input', { type: 'checkbox', checked: !!state.sortReferences, onchange: (e) => { state.sortReferences = e.target.checked; save(); } });
    return card('sec-references', 'References', 'Paste your references, one per line. They are numbered [1], [2]… for you.',
      h('p', { class: 'hint' }, template.references.hint),
      textArea(state, 'references', '[1] Author, A. (2023), Title of the paper. Journal Name, Vol. 12, 100–110.\n[2] …', 10),
      h('label', { class: 'check' }, sort, ' Sort references alphabetically'),
      optional('Published research paper (optional)', state.paperPages.length > 0,
        h('p', { class: 'hint' }, 'If you published a paper, add each page as an image (a screenshot, or a PDF page saved as PNG/JPG). Each image becomes one full page of the report.'),
        pages,
        h('label', { class: 'btn small subtle' }, '+ Add paper pages', input)));
  }

  function contributionCard() {
    let lastGroup = null;
    const parts = [];
    for (const c of template.contribution) {
      if (c.group && c.group !== lastGroup) parts.push(h('h3', { class: 'sub-h' }, `4. ${c.group}`));
      lastGroup = c.group || null;
      parts.push(h(c.group ? 'h4' : 'h3', { class: c.group ? 'sub-h4' : 'sub-h' }, `${c.num}. ${c.title}`));
      parts.push(richEditor(state.contribution, c.key, { min: c.min, max: c.max, placeholder: `${c.min}–${c.max} words…` }));
    }
    const appWrap = h('div', { class: 'subs' });
    const letter = (i) => String.fromCharCode((template.contribution.length ? 66 : 65) + i); // after Appendix A (Contribution), or from A
    const drawApps = () => {
      appWrap.replaceChildren(
        ...state.appendices.map((a, i) => h('div', { class: 'sub-block' },
          h('div', { class: 'sub-head' },
            h('span', { class: 'sub-num' }, `Appendix ${letter(i)}`),
            textInput(a, 'title', 'Title, e.g. Dataset Details', { class: 'sub-title' }),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move up', onclick: () => { moveItem(state.appendices, i, -1); drawApps(); save(); } }, '↑'),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move down', onclick: () => { moveItem(state.appendices, i, 1); drawApps(); save(); } }, '↓'),
            h('button', {
              type: 'button', class: 'icon-btn danger', title: 'Remove appendix',
              onclick: () => {
                if ((a.html || a.figures.length) && !confirm(`Remove Appendix ${letter(i)} and its content?`)) return;
                state.appendices.splice(i, 1); drawApps(); save();
              },
            }, '✕')),
          richEditor(a, 'html', { placeholder: 'Paste the appendix content here…' }),
          figuresEditor(a))),
        h('button', { type: 'button', class: 'btn small subtle', onclick: () => { state.appendices.push(block('')); drawApps(); save(); } }, `+ Add Appendix ${letter(state.appendices.length)}`));
    };
    drawApps();
    if (!template.contribution.length) {
      return card('sec-contribution', 'Appendices (optional)', 'Extra material at the end of the report, such as code, dataset details or extra results. Skip this if you have none.',
        appWrap);
    }
    return card('sec-contribution', 'Contribution of the project', 'This is Appendix A, the last part of the report. Your college asks for these parts, with the word limits shown on each box.',
      ...parts,
      optional('More appendices (optional): code, dataset details, extra results…', state.appendices.length > 0,
        appWrap));
  }

  // The steps that are still empty, so the last page can point to them.
  function missingItems() {
    const d = state.details;
    const out = [];
    const need = [
      [!d.title.trim(), 'Project title'],
      [!d.students.some((s) => s.name.trim()), 'Student names'],
      [!d.branch.trim(), 'Branch'],
      [!d.supervisor.trim(), 'Guide’s name'],
    ];
    for (const [empty, label] of need) if (empty) out.push({ label, step: 'sec-details' });
    for (const st of steps) {
      if (st.id === 'sec-details' || !st.done || st.done()) continue;
      out.push({ label: st.label, step: st.id });
    }
    return out;
  }

  function finishCard() {
    const missing = missingItems();
    const goBtn = (id) => h('button', { type: 'button', class: 'btn small', onclick: () => go(id) }, 'Fill it');
    return card('sec-generate', 'Download your report', null,
      missing.length
        ? h('div', { class: 'checklist warn' },
          h('p', {}, h('b', {}, `${missing.length} thing${missing.length === 1 ? ' is' : 's are'} still empty.`), ' You can still download now and come back later.'),
          h('ul', {}, missing.map((m) => h('li', {}, h('span', {}, m.label), goBtn(m.step)))))
        : h('div', { class: 'checklist ok' }, h('b', {}, '✓ Everything is filled in.'), ' Your report is ready.'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Click ', h('b', {}, 'Preview my report'), '. Your full report opens in a new tab, in your college’s format.'),
        h('li', {}, 'Check it, then click ', h('b', {}, 'Download PDF'), ' at the top of that tab.'),
        h('li', {}, 'In the print window, set ', h('b', {}, 'Destination'), ' to ', h('b', {}, 'Save as PDF'), ' and click ', h('b', {}, 'Save'), '.')),
      h('button', { type: 'button', class: 'btn primary big', onclick: generate }, 'Preview my report →'),
      tip('Want to keep working on another computer, or share with your team? Open ', h('b', {}, 'My draft → Save to a file'), ' at the top.'));
  }

  // ---------- step list ----------
  let steps = [];
  let currentStep = null;

  function buildSteps() {
    let n = 0;
    steps = [
      ...(template.custom ? [{ id: 'sec-format', group: 'About your project', label: 'College format', build: formatCard, done: () => true }] : []),
      { id: 'sec-details', group: 'About your project', label: 'Basic details', build: detailsCard, done: () => !!state.details.title && state.details.students.some((s) => s.name) },
      { id: 'sec-front', group: 'About your project', label: 'Abstract', build: frontCard, done: () => countWords(state.abstract) > 0 },
      ...template.chapters.map((tc) => {
        n += 1;
        const num = n;
        if (tc.kind === 'sdg') return { id: 'sec-ch-sdg', group: 'Chapters', label: `${num}. SDGs`, build: () => sdgCard(num, tc), done: () => state.sdg.rows.some((r) => r.no) };
        return {
          id: `sec-ch-${tc.key}`, group: 'Chapters', label: `${num}. ${tc.title}`,
          build: () => chapterCard(tc, state.chapters.find((c) => c.key === tc.key), num),
          done: () => {
            const ch = state.chapters.find((c) => c.key === tc.key);
            return !!ch && (countWords(ch.intro.html) > 0 || ch.subsections.some((s) => countWords(s.html) > 0));
          },
        };
      }),
      { id: 'sec-references', group: 'End of the report', label: 'References', build: referencesCard, done: () => !!state.references.trim() },
      template.contribution.length
        ? { id: 'sec-contribution', group: 'End of the report', label: 'Contribution (Appendix)', build: contributionCard, done: () => Object.values(state.contribution).some((v) => countWords(v) > 0) }
        : { id: 'sec-contribution', group: 'End of the report', label: 'Appendices (optional)', build: contributionCard },
      { id: 'sec-generate', group: 'Finish', label: 'Download PDF', build: finishCard },
    ];
  }

  function buildSidebar() {
    const sidebar = document.getElementById('sidebar');
    const kids = [];
    let lastGroup = null;
    steps.forEach((st, i) => {
      if (st.group !== lastGroup) { kids.push(h('div', { class: 'side-group' }, st.group)); lastGroup = st.group; }
      kids.push(h('a', { href: '#' + st.id, 'data-target': st.id, class: 'side-link' },
        h('span', { class: 'side-dot' }), h('span', {}, st.label)));
    });
    sidebar.replaceChildren(...kids);
    updateSidebarMarks();
  }

  function updateSidebarMarks() {
    for (const st of steps) {
      const a = document.querySelector(`.side-link[data-target="${st.id}"]`);
      if (!a) continue;
      a.classList.toggle('done', !!(st.done && st.done()));
      a.classList.toggle('active', st.id === currentStep);
    }
  }

  function go(id) {
    if (location.hash === '#' + id) showStep(id);
    else location.hash = id;
  }

  function stepHeader(i) {
    const pct = Math.round(((i + 1) / steps.length) * 100);
    const jump = h('select', {
      class: 'jump', 'aria-label': 'Go to step',
      onchange: (e) => go(e.target.value),
    }, steps.map((st) => h('option', { value: st.id }, st.label)));
    jump.value = steps[i].id;
    return h('div', { class: 'step-top' },
      h('div', { class: 'step-count' }, h('span', {}, `Step ${i + 1} of ${steps.length}`), jump),
      h('div', { class: 'progress' }, h('span', { style: `width:${pct}%` })));
  }

  function stepFooter(i) {
    const prev = steps[i - 1];
    const next = steps[i + 1];
    return h('div', { class: 'step-nav' },
      prev
        ? h('button', { type: 'button', class: 'btn', onclick: () => go(prev.id) }, '← Back')
        : h('button', { type: 'button', class: 'btn', onclick: () => go('start') }, '← Start page'),
      h('span', { class: 'step-saved' }, 'Saved automatically'),
      next
        ? h('button', { type: 'button', class: 'btn primary', onclick: () => go(next.id) }, next.id === 'sec-generate' ? 'Next: Download →' : `Next: ${next.label} →`)
        : null);
  }

  function showStep(id) {
    const main = document.getElementById('main');
    const layout = document.getElementById('layout');
    if (id === 'start' || !steps.some((st) => st.id === id)) {
      currentStep = null;
      layout.classList.add('home');
      main.replaceChildren(welcome());
      window.scrollTo(0, 0);
      return;
    }
    layout.classList.remove('home');
    currentStep = id;
    try { localStorage.setItem(STEP_KEY, id); } catch (e) { /* ignore */ }
    const i = steps.findIndex((st) => st.id === id);
    const el = steps[i].build();
    el.prepend(stepHeader(i));
    el.append(stepFooter(i));
    const kids = [el];
    if (location.protocol === 'file:') {
      kids.unshift(h('div', { class: 'banner' }, 'You opened this page as a file. Run it from a web server (see README) so the PDF preview can load the logos and fonts.'));
    }
    main.replaceChildren(...kids);
    updateSidebarMarks();
    window.scrollTo(0, 0);
  }

  // ---------- switching college / format ----------
  // Moves the draft to another template. Everything written is kept; the signatories
  // switch to the new college's (they belong to the college, not to the student).
  function applyTemplate(t) {
    const same = template && template.id === t.id;
    template = t;
    state = normalize(Object.assign({}, state, { college: t.id }), t);
    if (!same) {
      const d = state.details;
      d.coordinator = t.defaults.coordinator || '';
      d.hod = t.defaults.hod || '';
      d.dean = t.defaults.dean || '';
      d.ackOther = t.defaults.coordinator ? `${t.defaults.coordinator}, Project Coordinator` : '';
      if (!d.session) d.session = t.defaults.session || '';
      if (!d.semester) d.semester = t.defaults.semester || '';
    }
    persist();
  }

  function useFormat(cfg) {
    const f = CF.normalizeFormat(cfg);
    // A chapter with the same title as one in the current report keeps what was written in it.
    for (const c of f.chapters) {
      const m = template.chapters.find((tc) => tc.kind !== 'sdg' && tc.title.toLowerCase() === c.title.trim().toLowerCase());
      if (m && !f.chapters.some((o) => o !== c && o.id === m.key)) c.id = m.key;
    }
    state.customFormat = f;
    applyTemplate(CF.templateFromFormat(f));
  }

  // The format form edits state.customFormat in place; this rebuilds the template from it.
  let formatTimer = null;
  function formatChanged(now) {
    clearTimeout(formatTimer);
    const run = () => {
      template = CF.templateFromFormat(state.customFormat);
      state = normalize(state, template);
      save();
      buildSteps();
      buildSidebar();
    };
    if (now) run(); else { setStatus('Saving…'); formatTimer = setTimeout(run, 400); }
  }

  let lastRead = null; // what the guideline reader found, shown at the top of the format step
  async function readUploads(files, statusBox) {
    files = Array.from(files || []);
    if (!files.length) return;
    statusBox.replaceChildren(h('span', { class: 'spinner' }), `Reading ${files.length === 1 ? files[0].name : files.length + ' files'}…`);
    statusBox.className = 'upload-status busy';
    try {
      const start = state.college === 'custom' && state.customFormat ? state.customFormat : CF.blankFormat();
      const r = await window.GuidelineReader.readGuidelines(files, start);
      if (!r.found.length && r.errors.length) {
        statusBox.className = 'upload-status bad';
        statusBox.replaceChildren(r.errors.join(' '));
        return;
      }
      lastRead = Object.assign(r, { names: files.map((f) => f.name) });
      useFormat(r.format);
      renderAll();
      go('sec-format');
    } catch (e) {
      statusBox.className = 'upload-status bad';
      statusBox.replaceChildren('Could not read that file. ' + (e.message || ''));
    }
  }

  function dropZone(onFiles, label) {
    const input = h('input', {
      type: 'file', multiple: true, hidden: true, accept: '.pdf,.docx,.txt,.json,application/pdf',
      onchange: (e) => { onFiles(e.target.files); e.target.value = ''; },
    });
    const zone = h('label', { class: 'drop' },
      h('span', { class: 'drop-icon', 'aria-hidden': 'true' }, '⬆'),
      h('b', {}, label || 'Drop your guideline here'),
      h('span', {}, 'or ', h('u', {}, 'choose files'), ' · PDF or Word (.docx)'),
      input);
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); onFiles(e.dataTransfer.files); });
    return zone;
  }

  // ---------- the format step (only for uploaded formats) ----------
  function numInput(obj, key, attrs, onChange) {
    return h('input', Object.assign({
      type: 'number', value: obj[key], step: 'any', min: '0', class: 'num',
      oninput: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { obj[key] = v; onChange(); } },
    }, attrs || {}));
  }

  function formatCard() {
    const f = state.customFormat;
    const changed = () => formatChanged();
    const txt = (obj, key, placeholder) => h('input', {
      type: 'text', value: obj[key] || '', placeholder: placeholder || '',
      oninput: (e) => { obj[key] = e.target.value; changed(); },
    });
    const pick = (obj, key, options) => {
      const sel = h('select', { onchange: (e) => { obj[key] = e.target.value; changed(); } }, options.map(([v, l]) => h('option', { value: v }, l)));
      sel.value = obj[key];
      return sel;
    };

    // what the reader found
    let report = null;
    if (lastRead) {
      const r = lastRead;
      report = h('div', { class: 'read-report' },
        h('p', { class: 'read-title' }, h('b', {}, r.fromFile ? 'Format file opened.' : `We read ${r.names.join(', ')}.`),
          r.fromFile ? '' : ' Check each setting below against your guideline, then click Next.'),
        r.found.length ? h('ul', { class: 'found' }, r.found.map((x) => h('li', {}, x))) : null,
        r.missing.length ? h('div', { class: 'missing' }, h('b', {}, 'Not found in the file, so a common default is filled in: '), r.missing.join(', '), '. Change them below if your guideline says otherwise.') : null,
        r.errors.length ? h('div', { class: 'missing bad' }, r.errors.join(' ')) : null);
    }

    const moreStatus = h('div', { class: 'upload-status' });

    // logos
    const logo = (key, label) => {
      const box = h('div', { class: 'logo-pick' });
      const draw = () => {
        const input = h('input', {
          type: 'file', accept: 'image/*', hidden: true,
          onchange: async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try { f.logos[key] = await readImage(file); formatChanged(true); draw(); } catch (err) { alert(`Could not read ${file.name}.`); }
          },
        });
        box.replaceChildren(
          f.logos[key] ? h('img', { src: f.logos[key], alt: '' }) : h('span', { class: 'logo-empty' }, 'No logo'),
          h('div', {},
            h('span', { class: 'field-label' }, label),
            h('div', { class: 'logo-btns' },
              h('label', { class: 'btn small subtle' }, f.logos[key] ? 'Change' : 'Upload', input),
              f.logos[key] ? h('button', { type: 'button', class: 'btn small', onclick: () => { f.logos[key] = ''; formatChanged(true); draw(); } }, 'Remove') : null)));
      };
      draw();
      return box;
    };

    // chapters
    const chWrap = h('div', { class: 'ch-list' });
    const drawChapters = () => {
      chWrap.replaceChildren(
        ...f.chapters.map((c, i) => h('div', { class: 'ch-item' },
          h('div', { class: 'sub-head' },
            h('span', { class: 'sub-num' }, `${i + 1}.`),
            h('input', { type: 'text', class: 'sub-title', value: c.title, placeholder: 'Chapter title', oninput: (e) => { c.title = e.target.value; changed(); } }),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move up', onclick: () => { moveItem(f.chapters, i, -1); drawChapters(); formatChanged(true); } }, '↑'),
            h('button', { type: 'button', class: 'icon-btn', title: 'Move down', onclick: () => { moveItem(f.chapters, i, 1); drawChapters(); formatChanged(true); } }, '↓'),
            h('button', {
              type: 'button', class: 'icon-btn danger', title: 'Remove chapter',
              onclick: () => { f.chapters.splice(i, 1); drawChapters(); formatChanged(true); },
            }, '✕')),
          h('textarea', {
            rows: Math.max(2, c.subsections.length + 1), class: 'ch-subs',
            placeholder: 'Sections of this chapter, one per line (optional)',
            oninput: (e) => { c.subsections = e.target.value.split('\n').map((x) => x.replace(/^\s*\d+(\.\d+)*\.?\s*/, '').trim()).filter(Boolean); changed(); },
          }, c.subsections.join('\n')))),
        h('button', { type: 'button', class: 'btn small subtle', onclick: () => { f.chapters.push({ id: CF.uid(), title: '', subsections: [] }); drawChapters(); } }, '+ Add chapter'));
    };
    drawChapters();

    const fontOptions = Object.keys(CF.FONTS).map((n) => [n, n]);
    if (!CF.FONTS[f.font]) fontOptions.unshift([f.font, f.font]);
    const sdg = h('input', { type: 'checkbox', checked: !!f.sdg, onchange: (e) => { f.sdg = e.target.checked; formatChanged(true); } });

    const wording = (key, label) => field(label, h('textarea', {
      rows: key === 'acknowledgement' ? 9 : 5,
      oninput: (e) => { f.text[key] = e.target.value; changed(); },
    }, f.text[key]));

    const exportFormat = () => {
      const name = (f.college || 'college').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 50) || 'college';
      const blob = new Blob([JSON.stringify(f)], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `${name}-format.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };

    return card('sec-format', 'Your college’s format', 'These settings decide how your report looks. They were filled in from your guideline where possible. Check them once; you won’t need to again.',
      report,
      h('h3', { class: 'sub-h' }, 'College'),
      h('div', { class: 'grid' },
        field('College name', txt(f, 'college', 'e.g. ABC Institute of Technology, Pune'), null, 'span-2'),
        field('University (affiliated to)', txt(f, 'university', 'Leave empty if none')),
        field('University city / state', txt(f, 'universityPlace', 'e.g. Pune, Maharashtra')),
        field('Degree', txt(f, 'degree', 'e.g. Bachelor of Technology')),
        field('Students per team (max)', numInput(f, 'maxStudents', { min: '1', max: '10', step: '1' }, changed))),
      h('div', { class: 'logos' }, logo('college', 'College logo'), logo('university', 'University logo (optional)')),

      h('h3', { class: 'sub-h' }, 'Page and text'),
      h('div', { class: 'grid grid-4' },
        field('Top margin', numInput(f.page, 'top', null, changed)),
        field('Bottom margin', numInput(f.page, 'bottom', null, changed)),
        field('Left margin', numInput(f.page, 'left', null, changed)),
        field('Right margin', numInput(f.page, 'right', null, changed)),
        field('Margins in', pick(f.page, 'unit', [['in', 'inches'], ['cm', 'cm'], ['mm', 'mm']])),
        field('Paper size', pick(f.page, 'size', [['A4', 'A4'], ['Letter', 'Letter']])),
        field('Font', pick(f, 'font', fontOptions), null, 'span-2'),
        field('Text size (pt)', numInput(f, 'bodySize', { min: '8', max: '16' }, changed)),
        field('Chapter heading (pt)', numInput(f, 'headingSize', { min: '10', max: '28' }, changed)),
        field('Section heading (pt)', numInput(f, 'subheadingSize', { min: '9', max: '22' }, changed)),
        field('Line spacing', numInput(f, 'lineSpacing', { min: '1', max: '3', step: '0.05' }, changed)),
        field('Abstract word limit', numInput(f, 'abstractMax', { min: '50', max: '2000', step: '10' }, changed), null, 'span-2')),

      h('h3', { class: 'sub-h' }, 'Chapters'),
      h('p', { class: 'hint' }, 'The chapters your college asks for, in order. Under each, list its sections (1.1, 1.2…) one per line. Students can still add or remove sections later.'),
      chWrap,
      h('label', { class: 'check' }, sdg, ' Add a chapter on Sustainable Development Goals (SDGs) at the end'),

      optional('Declaration, certificate and acknowledgement wording', false,
        h('p', { class: 'hint' }, 'Words in {curly brackets} are filled in for each student: ',
          Object.entries(CF.PLACEHOLDERS).map(([k, v], i) => [i ? ', ' : '', h('code', {}, k), ` (${v})`])),
        wording('declaration', 'Declaration'),
        wording('certificate', 'Certificate'),
        wording('acknowledgement', 'Acknowledgement (leave a blank line between paragraphs)')),

      h('div', { class: 'format-tools' },
        h('div', {},
          h('b', {}, 'Got a better file?'),
          h('p', { class: 'hint' }, 'Upload the guideline or a sample report again to fill in more settings.'),
          dropZone((files) => readUploads(files, moreStatus), 'Upload another file'),
          moreStatus),
        h('div', {},
          h('b', {}, 'Share this format'),
          h('p', { class: 'hint' }, 'Classmates can upload this file on the start page and skip this step.'),
          h('button', { type: 'button', class: 'btn', onclick: exportFormat }, 'Save format file'))));
  }

  // ---------- start page ----------
  function hasWork() {
    return !!state.details.title.trim() || steps.some((st) => st.id !== 'sec-format' && st.done && st.done());
  }

  function welcome() {
    const lastStep = (() => { try { return localStorage.getItem(STEP_KEY); } catch (e) { return null; } })();
    const resume = steps.some((st) => st.id === lastStep) ? lastStep : steps[0].id;
    const working = hasWork();
    const howStep = (num, ic, title, text) => h('li', { class: 'how-step' },
      h('div', { class: 'how-top' }, icon(ic), h('span', { class: 'how-num' }, 'Step ' + num)), h('b', {}, title), h('p', {}, text));
    const draftTitle = state.details.title.trim();

    // Fixed line icons (static markup, no user data).
    const ICONS = {
      college: '<path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18M12 3l9 5H3z"/>',
      upload: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 18v-6M9 15l3-3 3 3"/>',
      format: '<path d="M4 6h16M4 12h10M4 18h7"/><circle cx="18" cy="16" r="3"/>',
      paste: '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2M8 12h8M8 16h5"/>',
      pdf: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    };
    const icon = (name) => {
      const span = h('span', { class: 'ico', 'aria-hidden': 'true' });
      span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
      return span;
    };
    const bars = (n, cls) => Array.from({ length: n }, (_, i) => h('i', { class: 'bar ' + (cls || '') + (i === n - 1 ? ' short' : '') }));
    const sheet = (label, cls, ...inner) => h('figure', { class: 'mini ' + cls },
      h('div', { class: 'mini-sheet' }, ...inner), h('figcaption', {}, label));
    const tocRow = (w) => h('span', { class: 'toc-row' }, h('i', { class: 'bar', style: `width:${w}%` }), h('i', { class: 'dots' }), h('i', { class: 'pg' }));
    // What the student gets: four pages of the finished report.
    const preview = h('div', { class: 'pages-strip', 'aria-hidden': 'true' },
      sheet('Title page', 'm-title',
        template.logos && template.logos.college ? h('img', { src: template.logos.college, alt: '' }) : h('span', { class: 'm-logo' }),
        h('span', { class: 'm-kick' }, 'A PROJECT REPORT ON'),
        h('span', { class: 'm-head' }, (draftTitle || 'Smart Attendance System').toUpperCase()),
        bars(3, 'c'), h('span', { class: 'm-foot' }, template.name.toUpperCase())),
      sheet('Certificate', 'm-cert',
        h('span', { class: 'm-head' }, 'CERTIFICATE'), bars(6),
        h('span', { class: 'm-signs' }, h('i', {}), h('i', {}))),
      sheet('Contents', 'm-toc',
        h('span', { class: 'm-head' }, 'TABLE OF CONTENTS'), [70, 55, 80, 60, 75, 50, 65].map(tocRow)),
      sheet('Chapter 1', 'm-ch',
        h('span', { class: 'm-head' }, 'CHAPTER 1'), h('span', { class: 'm-sec' }, '1.1  BACKGROUND'), bars(4),
        h('span', { class: 'm-fig' }, 'Figure 1.1'), bars(3), h('span', { class: 'm-pn' }, '1')));

    // Option 1: a college the site already knows.
    const builtIns = Object.values(TEMPLATES);
    const collegeSel = h('select', { class: 'big-select', 'aria-label': 'Your college' },
      builtIns.map((t) => h('option', { value: t.id }, t.name)));
    if (TEMPLATES[state.college]) collegeSel.value = state.college;
    const startWithCollege = () => {
      const t = TEMPLATES[collegeSel.value];
      const switched = t.id !== template.id;
      if (switched) applyTemplate(t);
      renderAll();
      go(working && !switched && steps.some((st) => st.id === resume) ? resume : 'sec-details');
    };

    // Option 2: read the college's guideline.
    const uploadStatus = h('div', { class: 'upload-status' });

    const choices = h('section', { class: 'choices', id: 'choose' },
      h('h2', {}, working ? 'Or change your college’s format' : 'Choose how to start'),
      h('p', { class: 'section-sub' }, working ? 'Your draft stays as it is.' : 'Pick one. You can change it later.'),
      h('div', { class: 'choice-grid' },
        h('div', { class: 'choice' },
          h('span', { class: 'choice-tag' }, 'Quickest'),
          h('div', { class: 'choice-icon' }, icon('college')),
          h('h3', {}, 'Select your college'),
          h('p', {}, 'Your college’s format is already set up. Pick it and start writing.'),
          h('ul', { class: 'choice-points' },
            h('li', {}, 'Official chapters and section list'),
            h('li', {}, 'Declaration, certificate and signatories filled in'),
            h('li', {}, 'Nothing to set up')),
          collegeSel,
          h('button', { type: 'button', class: 'btn primary big wide', onclick: startWithCollege }, 'Start with this college →')),
        h('div', { class: 'choice' },
          h('span', { class: 'choice-tag alt' }, 'Any college'),
          h('div', { class: 'choice-icon' }, icon('upload')),
          h('h3', {}, 'Upload your guideline'),
          h('p', {}, 'College not listed, or the format changed? Upload the guideline (and a sample report if you have one). We read the margins, fonts and chapters for you.'),
          dropZone((files) => readUploads(files, uploadStatus)),
          uploadStatus,
          h('p', { class: 'choice-foot' }, 'A format file from a classmate (.json) works here too. No file? ',
            h('button', { type: 'button', class: 'link-btn inline', onclick: () => { lastRead = null; useFormat(CF.blankFormat()); renderAll(); go('sec-format'); } }, 'Set it up by hand')))));

    const resumeCard = working
      ? h('section', { class: 'resume-card' },
        h('div', { class: 'resume-info' },
          h('span', { class: 'resume-label' }, 'Your draft'),
          h('b', {}, draftTitle || 'Untitled report'),
          h('span', { class: 'resume-meta' }, template.name)),
        h('div', { class: 'resume-actions' },
          h('button', { type: 'button', class: 'btn', onclick: startOver }, 'Start a new one'),
          h('button', { type: 'button', class: 'btn primary', onclick: () => go(resume) }, 'Continue my report →')))
      : null;

    return h('div', { class: 'home-wrap' },
      h('section', { class: 'hero center' },
        h('span', { class: 'pill' }, h('span', { class: 'pill-dot' }), 'For final-year B.Tech project reports'),
        h('h1', {}, 'Your project report, perfectly formatted'),
        h('p', { class: 'lead' }, 'Paste your chapters, get a ready-to-submit PDF in your college’s format. Title page, certificate, contents and page numbers are done for you.'),
        h('ul', { class: 'trust' },
          h('li', {}, 'Free'), h('li', {}, 'No sign-up'), h('li', {}, 'Saves as you type'))),
      resumeCard,
      choices,
      h('section', { class: 'preview-wrap' },
        h('h2', {}, 'What you get'),
        h('p', { class: 'section-sub' }, 'Every page below is made for you in your college’s format.'),
        preview),
      h('section', { class: 'how-wrap' },
        h('h2', {}, 'How it works'),
        h('ol', { class: 'how' },
          howStep('1', 'format', 'Choose your format', 'Pick your college, or upload its guideline and check what we found.'),
          howStep('2', 'paste', 'Paste your chapters', 'Copy from Word or Google Docs, one section at a time, and add your diagrams.'),
          howStep('3', 'pdf', 'Download the PDF', 'Check the preview, then save it as a PDF, ready to print and submit.'))),
      h('section', { class: 'auto' },
        h('h2', {}, 'Made for you automatically'),
        h('ul', { class: 'chips' },
          ['Title page', 'Declaration', 'Certificate', 'Acknowledgement', 'Table of contents',
            'List of figures & tables', 'Figure & table numbers', 'Page numbers', 'Fonts, margins & spacing']
            .map((t) => h('li', {}, t)))));
  }

  // ---------- render page ----------
  function renderAll() {
    buildSteps();
    buildSidebar();
    showStep((location.hash || '').slice(1) || 'start');
  }

  function startOver() {
    if (!confirm('Clear everything and start a new report? If you might need this one, use My draft → Save to a file first.')) return;
    state = newState(template);
    persist();
    renderAll();
    go(steps[0].id);
  }

  // ---------- generate ----------
  function generate() {
    const d = state.details;
    const missing = [];
    if (!d.title.trim()) missing.push('project title');
    if (!d.students.some((s) => s.name.trim())) missing.push('student names');
    if (!d.branch.trim()) missing.push('branch');
    if (!d.supervisor.trim()) missing.push('guide’s name');
    if (missing.length && !confirm(`These are still empty: ${missing.join(', ')}.\n\nPreview the report anyway?`)) return;

    // report.html reads this from its opener, so images too large for browser storage still arrive.
    window.__reportPayload = JSON.stringify(state);
    clearTimeout(saveTimer);
    persist();
    // A fresh query string each time so the browser never shows a stale cached report.
    const url = 'report.html?t=' + Date.now();
    const win = window.open(url, '_blank');
    if (!win) location.href = url; // pop-up blocked: use this tab (the draft is saved)
  }

  // ---------- start ----------
  function init() {
    loadInitial();
    renderAll();
    setStatus(localStorage.getItem(STORAGE_KEY) ? 'Draft restored' : 'Saved as you type');
    window.addEventListener('hashchange', () => showStep((location.hash || '').slice(1) || 'start'));
    const menu = document.getElementById('draft-menu');
    const closeMenu = () => menu.removeAttribute('open');
    document.addEventListener('click', (e) => { if (!menu.contains(e.target)) closeMenu(); });
    document.getElementById('btn-generate-top').addEventListener('click', () => go('sec-generate'));
    document.getElementById('btn-export').addEventListener('click', () => { closeMenu(); exportDraft(); });
    document.getElementById('input-import').addEventListener('change', (e) => {
      closeMenu();
      if (e.target.files[0]) importDraft(e.target.files[0]);
      e.target.value = '';
    });
    document.getElementById('btn-reset').addEventListener('click', () => { closeMenu(); startOver(); });
  }

  init();
})();
