/*
 * Reads a college's guideline or sample report in the browser (no server, no AI) and
 * fills in a format with what it can recognise.
 *
 *  - PDF:  text through pdf.js (js/vendor/pdfjs), kept in the project so it works offline.
 *  - Word (.docx): the text, plus the real page margins, font, size and line spacing
 *    stored in the file, which are exact when a sample report is uploaded.
 *  - .txt: as is.
 *  - .json: a format file saved from this site (shared by a classmate).
 *
 * Rules written in the guideline text win over values measured from a sample file.
 */
(function () {
  // ---------- getting the text out ----------
  let pdfjsPromise = null;
  function loadPdfJs() {
    if (!pdfjsPromise) {
      const base = new URL('/js/vendor/pdfjs/', document.baseURI).href;
      pdfjsPromise = import(base + 'pdf.min.js').then((lib) => {
        lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
        return lib;
      });
    }
    return pdfjsPromise;
  }

  async function pdfText(buf) {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    const out = [];
    const pages = Math.min(doc.numPages, 80);
    for (let i = 1; i <= pages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = '';
      let lastY = null;
      for (const it of content.items) {
        if (typeof it.str !== 'string') continue;
        const y = it.transform ? Math.round(it.transform[5]) : lastY;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && line.trim()) { out.push(line); line = ''; }
        line += it.str;
        lastY = y;
        if (it.hasEOL) { out.push(line); line = ''; }
      }
      if (line.trim()) out.push(line);
      out.push('');
    }
    return { text: out.join('\n'), measured: {} };
  }

  // Minimal .zip reader: enough to pull named files out of a .docx.
  async function unzip(buf, wanted) {
    const view = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This Word file looks damaged.');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const files = {};
    for (let n = 0; n < count; n += 1) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (!wanted.includes(name)) continue;
      const lNameLen = view.getUint16(local + 26, true);
      const lExtraLen = view.getUint16(local + 28, true);
      const data = new Uint8Array(buf, local + 30 + lNameLen + lExtraLen, size);
      if (method === 0) files[name] = dec.decode(data);
      else if (method === 8) {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        files[name] = await new Response(stream).text();
      }
    }
    return files;
  }

  async function docxText(buf) {
    const files = await unzip(buf, ['word/document.xml', 'word/styles.xml']);
    const xml = files['word/document.xml'];
    if (!xml) throw new Error('This does not look like a Word (.docx) file.');
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const lines = [];
    for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
      let t = '';
      p.querySelectorAll('*').forEach((el) => {
        if (el.localName === 't') t += el.textContent;
        else if (el.localName === 'tab') t += '\t';
        else if (el.localName === 'br') t += '\n';
      });
      lines.push(t);
    }
    const measured = {};
    const attr = (el, name) => (el ? el.getAttributeNS(W, name) || el.getAttribute('w:' + name) : null);
    const pgMar = doc.getElementsByTagNameNS(W, 'pgMar')[0];
    if (pgMar) {
      const m = {};
      ['top', 'right', 'bottom', 'left'].forEach((k) => {
        const v = parseInt(attr(pgMar, k), 10);
        if (Number.isFinite(v) && v > 0) m[k] = Math.round((Math.abs(v) / 1440) * 100) / 100;
      });
      if (Object.keys(m).length === 4) measured.margins = m;
    }
    const pgSz = doc.getElementsByTagNameNS(W, 'pgSz')[0];
    if (pgSz) {
      const w = parseInt(attr(pgSz, 'w'), 10);
      if (Math.abs(w - 11906) < 150) measured.size = 'A4';
      else if (Math.abs(w - 12240) < 150) measured.size = 'Letter';
    }
    const styles = files['word/styles.xml'] ? parser.parseFromString(files['word/styles.xml'], 'application/xml') : null;
    if (styles) {
      // The "Normal" paragraph style, else the document defaults.
      const normal = Array.from(styles.getElementsByTagNameNS(W, 'style'))
        .find((s) => attr(s, 'type') === 'paragraph' && (attr(s, 'default') === '1' || attr(s, 'styleId') === 'Normal'));
      const defaults = styles.getElementsByTagNameNS(W, 'docDefaults')[0];
      for (const scope of [normal, defaults]) {
        if (!scope) continue;
        const fonts = scope.getElementsByTagNameNS(W, 'rFonts')[0];
        const font = attr(fonts, 'ascii') || attr(fonts, 'hAnsi');
        if (font && !measured.font) measured.font = font;
        const sz = scope.getElementsByTagNameNS(W, 'sz')[0];
        const half = parseInt(attr(sz, 'val'), 10);
        if (half && !measured.bodySize) measured.bodySize = half / 2;
        const sp = scope.getElementsByTagNameNS(W, 'spacing')[0];
        const line = parseInt(attr(sp, 'line'), 10);
        if (line && (attr(sp, 'lineRule') || 'auto') === 'auto' && !measured.lineSpacing) measured.lineSpacing = Math.round((line / 240) * 100) / 100;
      }
    }
    return { text: lines.join('\n'), measured };
  }

  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.json')) return { format: JSON.parse(await file.text()) };
    if (name.endsWith('.txt')) return { text: await file.text(), measured: {} };
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return pdfText(buf); // %PDF
    if (head[0] === 0x50 && head[1] === 0x4b) return docxText(buf); // PK (zip)
    if (name.endsWith('.doc')) throw new Error(`${file.name} is an old Word file (.doc). Open it in Word and use Save As → .docx or PDF, then upload that.`);
    throw new Error(`${file.name} is not a PDF or Word file.`);
  }

  // ---------- recognising rules in the text ----------
  const FONT_NAMES = ['Times New Roman', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Book Antiqua', 'Garamond', 'Verdana', 'Helvetica'];
  const toInches = (v, unit) => {
    const u = unit.toLowerCase();
    if (u.startsWith('cm')) return v / 2.54;
    if (u.startsWith('mm')) return v / 25.4;
    return v;
  };
  const round = (n) => Math.round(n * 100) / 100;
  const UNIT = '(inch(?:es)?|in\\b|"|”|cm|mm|centimet(?:er|re)s?|millimet(?:er|re)s?)';
  const NUM = '(\\d*\\.\\d+|\\d+|½|one|two)';
  const num = (s) => ({ '½': 0.5, one: 1, two: 2 }[String(s).toLowerCase()] ?? parseFloat(s));

  // Returns { top, right, bottom, left (any found), unit: 'in' | 'cm' | 'mm' } or null.
  function findMargins(text) {
    const m = {};
    const units = {};
    const sides = ['top', 'bottom', 'left', 'right'];
    const t = text.replace(/\s+/g, ' ');
    function set(side, value, unit) {
      const u = /^c/i.test(unit) ? 'cm' : /^m/i.test(unit) ? 'mm' : 'in';
      const v = num(value);
      const inches = toInches(v, u);
      if (m[side] != null || inches <= 0.2 || inches >= 3) return;
      m[side] = v;
      units[side] = u;
    }

    // Consume each measurement once, even when a PDF flattens adjacent rows
    // into "Left margin: 3 cm Right margin: 2 cm".
    const side = '(?:' + sides.join('|') + ')';
    const separator = '\\s*(?:,\\s*(?:and\\s+)?|and\\s+|[&/]\\s*)';
    const labels = '\\b(' + side + '(?:' + separator + side + '){0,3})\\b';
    const value = NUM + '\\s*' + UNIT;
    const assignment = '\\s*(?:-?\\s*hand\\s*)?(?:side\\s*)?(?:margins?\\s*)?(?:of|is|are|should be|must be|[:=–—-])?\\s*';
    const placement = '\\s*(?:margins?\\s*)?(?:(?:on|at|from|for)\\s+)?(?:the\\s+)?';
    const labelFirst = labels + assignment + value;
    const valueFirst = value + placement + labels;
    const pair = new RegExp(labelFirst + '|' + valueFirst, 'gi');
    for (const match of t.matchAll(pair)) {
      const [, names, amount, unit, leadingAmount, leadingUnit, trailingNames] = match;
      const group = (names || trailingNames).toLowerCase();
      for (const name of sides) {
        if (group.includes(name)) set(name, amount || leadingAmount, unit || leadingUnit);
      }
    }

    // Apply shared defaults only to sides without an explicit rule.
    const shared = '(?:all\\s+)?(?:all|each|every|other|remaining)\\s*(?:four\\s*|three\\s*)?(?:sides?|around|edges?)';
    const all = new RegExp(value + placement + shared, 'i').exec(t)
      || new RegExp(shared + assignment + value, 'i').exec(t);
    if (all) sides.forEach((k) => set(k, all[1], all[2]));
    if (!Object.keys(m).length) return null;
    const used = [...new Set(Object.values(units))];
    if (used.length === 1) return Object.assign(m, { unit: used[0] });
    for (const k of Object.keys(m)) m[k] = round(toInches(m[k], units[k]));
    return Object.assign(m, { unit: 'in' });
  }

  function findFont(text) {
    let best = null;
    let bestScore = 0;
    for (const f of FONT_NAMES) {
      const re = new RegExp(f.replace(/ /g, '\\s+'), 'gi');
      const hits = (text.match(re) || []).length;
      if (!hits) continue;
      const nearFont = new RegExp(`(font|typeface)[^.\\n]{0,60}${f.replace(/ /g, '\\s+')}|${f.replace(/ /g, '\\s+')}[^.\\n]{0,30}font`, 'i').test(text);
      const score = hits + (nearFont ? 10 : 0);
      if (score > bestScore) { best = f; bestScore = score; }
    }
    return best === 'Helvetica' ? 'Arial' : best;
  }

  // Sizes like "Chapter headings: 16 pt bold", "Text 12 point", "sub-heading 14pt", "font size 12 for text".
  // Each size is classed by the words just before it (or just after, for "12 pt for body text").
  function findSizes(text) {
    const out = {};
    const t = text.replace(/[ \t]+/g, ' ');
    const re = /(?:font\s*size\s*(?:of|:|-|=)?\s*)?(\d+(?:\.\d+)?)\s*-?\s*(pts?\b|points?\b)?/gi;
    // Use the ranges offered by the format editor, independent of which
    // heading the college wants to be larger.
    const ranges = { body: [8, 16], heading: [10, 28], sub: [9, 22] };
    const cls = (c) => (/sub[\s-]*(section|heading|title)|section (heading|title)|\d\.\d\s*heading/.test(c) ? 'sub'
      : /chapter|main heading|heading|title/.test(c) ? 'heading'
        : /text|body|paragraph|content|matter|normal|running/.test(c) ? 'body' : null);
    let x;
    let lastEnd = 0;
    while ((x = re.exec(t))) {
      const v = parseFloat(x[1]);
      const isSize = x[2] || /font\s*size/i.test(x[0]);
      const startCtx = Math.max(lastEnd, t.lastIndexOf('\n', x.index) + 1, x.index - 60);
      const beforeCtx = t.slice(startCtx, x.index).toLowerCase().split(/[,;]|\band\b/).pop();
      const afterCtx = t.slice(re.lastIndex, re.lastIndex + 40).toLowerCase().split(/[,;.\n\d]|\band\b/)[0];
      lastEnd = re.lastIndex;
      if (!isSize || !(v >= 8 && v <= 28)) continue;
      const k = cls(beforeCtx) || cls(afterCtx);
      if (k && out[k] == null && v >= ranges[k][0] && v <= ranges[k][1]) out[k] = v;
    }
    return out;
  }

  function findSpacing(text) {
    const t = text.replace(/\s+/g, ' ');
    const m = /(?:line\s*spacing|spacing\s*(?:between|of)\s*lines|line\s*space)[^.\d]{0,40}?(\d(?:\.\d{1,2})?|single|double|one and a half)/i.exec(t)
      || /(\d(?:\.\d{1,2})?|single|double|one and a half)[\s-]*(?:line[\s-]*)?spac(?:ing|ed)/i.exec(t);
    if (!m) return null;
    const v = { single: 1, double: 2, 'one and a half': 1.5 }[m[1].toLowerCase()] ?? parseFloat(m[1]);
    return v >= 1 && v <= 3 ? v : null;
  }

  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
  const cleanTitle = (s) => s.replace(/\.{2,}.*$/, '').replace(/[\s.…_-]*\d{1,3}\s*$/, '').replace(/^[\s:.\-–—]+|[\s:.\-–—]+$/g, '').replace(/\s+/g, ' ').trim();
  const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b([a-z])([a-z]*)/g, (m, a, b) => (/^(and|of|the|for|in|on|to|with|a|an)$/.test(a + b) ? a + b : a.toUpperCase() + b)).replace(/^./, (c) => c.toUpperCase()) : s);

  function findChapters(text) {
    const lines = text.split('\n').map((l) => l.trim());
    const chapters = new Map();
    const subs = new Map();
    const chapterRe = /^(?:chapter|ch\.)\s*[-–:]?\s*(\d{1,2}|[ivx]{1,4})\b\s*[:.\-–—)]?\s*(.*)$/i;
    for (let i = 0; i < lines.length; i += 1) {
      const m = chapterRe.exec(lines[i]);
      if (!m || /^(?:must|should|shall|describes?|covers?|discusses?|contains?|includes?)\b/i.test(m[2])) continue;
      const n = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : ROMAN[m[1].toLowerCase()];
      if (!n || n > 15) continue;
      let title = cleanTitle(m[2]);
      if (!title && lines[i + 1] && /^[A-Za-z][A-Za-z ,&/()-]{2,70}$/.test(lines[i + 1])) title = cleanTitle(lines[i + 1]);
      if (!title || title.length > 80 || !/[a-z]/i.test(title)) continue;
      if (!chapters.has(n)) chapters.set(n, titleCase(title));
    }
    const subRe = /^(\d{1,2})\.(\d{1,2})\.?\s+([A-Za-z][^\n]{2,90})$/;
    for (const l of lines) {
      const m = subRe.exec(l);
      if (!m) continue;
      const c = parseInt(m[1], 10);
      const title = cleanTitle(m[3]);
      if (!title || title.split(' ').length > 12 || /[.?!]$/.test(m[3].trim()) && title.split(' ').length > 8) continue;
      if (!subs.has(c)) subs.set(c, new Map());
      const sm = subs.get(c);
      const k = parseInt(m[2], 10);
      if (!sm.has(k)) sm.set(k, titleCase(title));
    }
    if (!chapters.size) return null;
    return [...chapters.keys()].sort((a, b) => a - b).map((n) => ({
      title: chapters.get(n),
      subsections: subs.has(n) ? [...subs.get(n).keys()].sort((a, b) => a - b).map((k) => subs.get(n).get(k)) : [],
    }));
  }

  function findNames(text) {
    const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 6 && l.length < 110);
    const college = lines.find((l) => /(college|institute|school) of|engineering college|institute of technology|\bcollege\b/i.test(l)
      && !/university|vishwavidyalaya|vidyapeeth/i.test(l) && !/(project|report|guideline|format|submitted|certif|declar|affiliated)/i.test(l));
    const university = lines.find((l) => /university|vishwavidyalaya|vidyapeeth|vidyapith/i.test(l) && !/(degree|award|submitted|certif|declar|guideline|affiliated to)/i.test(l));
    const degree = /bachelor of (technology|engineering)|master of (technology|engineering|computer applications)|bachelor of computer applications/i.exec(text);
    const tidy = (s) => (s ? titleCase(s.replace(/^[^A-Za-z]+/, '').replace(/[,.:;]+$/, '')) : '');
    return { college: tidy(college), university: tidy(university), degree: degree ? titleCase(degree[0]) : '' };
  }

  // A front page's wording from a sample report: the text after a "DECLARATION" heading.
  function findPassage(text, heading, mustHave) {
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (!new RegExp(`^\\s*${heading}\\s*$`, 'i').test(lines[i])) continue;
      const parts = [];
      for (let j = i + 1; j < lines.length && parts.join(' ').length < 1500; j += 1) {
        const l = lines[j].trim();
        if (/^[A-Z][A-Z &]{5,}$/.test(l) && parts.length) break; // next heading
        if (/^(signature|date|name|roll|place)\b/i.test(l)) break;
        if (!l) { if (parts.length && parts[parts.length - 1] !== '\n\n') parts.push('\n\n'); continue; }
        parts.push(l);
      }
      const para = parts.join(' ').replace(/ ?\n\n ?/g, '\n\n').replace(/[ \t]+/g, ' ').trim();
      if (para.length > 120 && mustHave.test(para)) return para;
    }
    return null;
  }

  function withPlaceholders(p) {
    return p
      .replace(/(entitled|titled)\s*[“"'‘][^”"'’]{3,200}[”"'’]/i, '$1 “{title}”')
      .replace(/<[^>]{2,40}>|\[[^\]]{2,40}\]|_{4,}|\.{5,}|…{2,}/g, (m) => {
        const k = m.toLowerCase();
        if (/title|project name/.test(k)) return '{title}';
        if (/branch|department/.test(k)) return '{branch}';
        if (/guide|supervisor/.test(k)) return '{guide}';
        if (/student|candidate|name/.test(k)) return '{students}';
        return m;
      });
  }

  function findAbstractLimit(text) {
    // Read the entire count so 1200 or 1,200 can never be read as 200.
    const m = /\babstract\b[^.]{0,80}?\b(\d[\d,]*)\s*[-–]?\s*words?\b/i.exec(text.replace(/\s+/g, ' '));
    if (!m || !/^(?:\d+|\d,\d{3})$/.test(m[1])) return null;
    const v = Number(m[1].replace(',', ''));
    return v >= 50 && v <= 2000 ? v : null;
  }

  /*
   * Read every uploaded file and fill a format.
   * Returns { format, found: [labels], missing: [labels], errors: [messages] }.
   */
  async function readGuidelines(files, startFormat) {
    const CF = window.CustomFormat;
    const f = CF.normalizeFormat(startFormat || CF.blankFormat());
    const found = [];
    const errors = [];
    let text = '';
    const measured = {};
    for (const file of files) {
      try {
        const r = await readFile(file);
        if (r.format) {
          return { format: CF.normalizeFormat(r.format), found: ['the whole format, from a saved format file'], missing: [], errors: [], fromFile: true };
        }
        text += '\n' + r.text;
        for (const [k, v] of Object.entries(r.measured)) if (measured[k] == null) measured[k] = v;
      } catch (e) {
        errors.push(e.message || `Could not read ${file.name}.`);
      }
    }
    if (!text.trim() && !Object.keys(measured).length) {
      if (!errors.length) errors.push('No text could be read from the file. If it is a scanned PDF (a photo of pages), upload the Word version instead.');
      return { format: f, found, missing: [], errors };
    }

    // page
    const margins = findMargins(text);
    if (margins || measured.margins) {
      // guideline text first; a sample Word file (always inches) fills the sides it doesn't mention
      const unit = margins ? margins.unit : 'in';
      const conv = (v) => round(unit === 'cm' ? v * 2.54 : unit === 'mm' ? v * 25.4 : v);
      ['top', 'right', 'bottom', 'left'].forEach((k) => {
        if (margins && margins[k] != null) f.page[k] = margins[k];
        else if (measured.margins && measured.margins[k] != null) f.page[k] = conv(measured.margins[k]);
        else if (f.page.unit !== unit) f.page[k] = conv(toInches(f.page[k], f.page.unit));
      });
      f.page.unit = unit;
      found.push(`Margins: top ${f.page.top} ${unit}, bottom ${f.page.bottom} ${unit}, left ${f.page.left} ${unit}, right ${f.page.right} ${unit}`);
    }
    const paper = /\bA4\b/i.test(text) ? 'A4'
      : /\bletter\s*(size|paper)\b|\bpaper\s*(?:size)?\s*[:=-]?\s*(?:US\s+)?letter\b/i.test(text) ? 'Letter'
        : measured.size;
    if (paper) {
      f.page.size = paper;
      found.push(`Paper size: ${paper}`);
    }
    // type
    const font = findFont(text) || (measured.font && FONT_NAMES.find((n) => n.toLowerCase() === measured.font.toLowerCase())) || measured.font;
    if (font) { f.font = font; found.push(`Font: ${font}`); }
    const sizes = findSizes(text);
    if (sizes.body || measured.bodySize) f.bodySize = sizes.body || measured.bodySize;
    if (sizes.heading) f.headingSize = sizes.heading;
    if (sizes.sub) f.subheadingSize = sizes.sub;
    const sizeBits = [];
    if (sizes.body || measured.bodySize) sizeBits.push(`text ${f.bodySize} pt`);
    if (sizes.heading) sizeBits.push(`chapter headings ${f.headingSize} pt`);
    if (sizes.sub) sizeBits.push(`section headings ${f.subheadingSize} pt`);
    if (sizeBits.length) found.push('Font sizes: ' + sizeBits.join(', '));
    const spacing = findSpacing(text) || measured.lineSpacing;
    if (spacing) { f.lineSpacing = spacing; found.push(`Line spacing: ${spacing}`); }
    // structure
    const chapters = findChapters(text);
    if (chapters) {
      // keep ids of chapters with the same title so content already written stays attached
      f.chapters = chapters.map((c) => {
        const old = f.chapters.find((o) => o.title.toLowerCase() === c.title.toLowerCase());
        return { id: old ? old.id : CF.uid(), title: c.title, subsections: c.subsections };
      });
      found.push(`${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}: ${chapters.map((c) => c.title).join(', ')}`);
    }
    if (/sustainable development goals|\bSDGs?\b/.test(text)) { f.sdg = true; found.push('An SDG chapter'); }
    const abs = findAbstractLimit(text);
    if (abs) { f.abstractMax = abs; found.push(`Abstract: up to ${abs} words`); }
    const names = findNames(text);
    if (names.college) { f.college = names.college; found.push(`College: ${names.college}`); }
    if (names.university) { f.university = names.university; found.push(`University: ${names.university}`); }
    if (names.degree) { f.degree = names.degree; found.push(`Degree: ${names.degree}`); }
    // wording, when a sample report is included
    const decl = findPassage(text, 'DECLARATION', /declare/i);
    if (decl) {
      let d = withPlaceholders(decl);
      if (!/\{students\}/.test(d)) d = d.replace(/^(We|I)\s+(?=(hereby|do hereby)\b)/i, '$1, {students}, ');
      f.text.declaration = d;
      found.push('Declaration wording');
    }
    const cert = findPassage(text, 'CERTIFICATE', /certif/i);
    if (cert) { f.text.certificate = withPlaceholders(cert); found.push('Certificate wording'); }
    const ack = findPassage(text, 'ACKNOWLEDGE?MENTS?', /(grateful|gratitude|thank|acknowledge)/i);
    if (ack) { f.text.acknowledgement = withPlaceholders(ack); found.push('Acknowledgement wording'); }

    const missing = [];
    if (!margins && !measured.margins) missing.push('Page margins');
    if (!font) missing.push('Font');
    if (!sizes.body && !measured.bodySize) missing.push('Text size');
    if (!spacing) missing.push('Line spacing');
    if (!chapters) missing.push('Chapter list');
    if (!names.college) missing.push('College name');
    return { format: f, found, missing, errors };
  }

  window.GuidelineReader = { readGuidelines, _test: { findMargins, findFont, findSizes, findSpacing, findChapters, findNames, findPassage, withPlaceholders } };
})();
