/*
 * Cleans pasted HTML (from Word, Google Docs, web pages) down to a small, safe set of tags:
 * paragraphs, bold/italic/underline, sub/superscript, lists, tables, line breaks and
 * embedded (data:) images. All fonts, colours, sizes and classes are dropped so the
 * college template decides how the text looks.
 */
(function () {
  const SKIP = new Set(['STYLE', 'SCRIPT', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
  const PARA = new Set(['P', 'DIV', 'BLOCKQUOTE', 'ADDRESS', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'DD', 'DT', 'CENTER']);
  const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const KEEP_STRUCT = new Set(['UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'PRE']);
  const BLOCKS = new Set([...PARA, ...HEADINGS, ...KEEP_STRUCT, 'DL', 'HR']);

  function styleOf(el) {
    return (el.getAttribute && el.getAttribute('style') || '').toLowerCase();
  }

  function hasBlockChild(el) {
    for (const c of el.children) if (BLOCKS.has(c.tagName)) return true;
    return false;
  }

  // Word's list paragraphs carry their bullet/number in a span styled "mso-list:Ignore".
  function markWordLists(root) {
    root.querySelectorAll('[style]').forEach((el) => {
      if (!/mso-list:\s*ignore/.test(styleOf(el))) return;
      const marker = el.textContent.replace(/\s+/g, '');
      const p = el.closest('p, h1, h2, h3, h4, h5, h6, div');
      if (p) p.setAttribute('data-wl', /^[\divxlc]+[.)]|^[a-z][.)]/i.test(marker) ? 'ol' : 'ul');
      el.remove();
    });
    root.querySelectorAll('p[class*="MsoListParagraph" i]:not([data-wl])').forEach((p) => p.setAttribute('data-wl', 'ul'));
  }

  function inlineWrappers(el) {
    const tag = el.tagName;
    const s = styleOf(el);
    const w = [];
    const boldTag = tag === 'B' || tag === 'STRONG';
    const notBold = /font-weight:\s*(normal|[1-4]00)\b/.test(s);
    if ((boldTag && !notBold) || /font-weight:\s*(bold|bolder|[6-9]00)\b/.test(s)) w.push('b');
    if (tag === 'I' || tag === 'EM' || /font-style:\s*italic/.test(s)) w.push('i');
    if (tag === 'U' || /text-decoration[^;]*underline/.test(s)) w.push('u');
    if (tag === 'SUP' || /vertical-align:\s*super/.test(s)) w.push('sup');
    if (tag === 'SUB' || /vertical-align:\s*sub/.test(s)) w.push('sub');
    return w;
  }

  function cleanChildren(src, out, doc) {
    for (const node of Array.from(src.childNodes)) cleanNode(node, out, doc);
  }

  function cleanNode(node, out, doc) {
    if (node.nodeType === 3) {
      const text = node.nodeValue.replace(/[ \t\r\n]+/g, ' ');
      if (text) out.appendChild(doc.createTextNode(text));
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    const s = styleOf(node);
    if (SKIP.has(tag) || /display:\s*none/.test(s)) return;

    if (tag === 'BR') { out.appendChild(doc.createElement('br')); return; }
    if (tag === 'HR') return;
    if (tag === 'IMG') {
      const src = node.getAttribute('src') || '';
      if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) {
        const img = doc.createElement('img');
        img.setAttribute('src', src);
        out.appendChild(img);
      }
      return;
    }

    // Word list paragraph → <li>, grouped with its neighbours into one list.
    const wl = node.getAttribute('data-wl');
    if (wl) {
      let list = out.lastChild;
      if (!(list && list.nodeType === 1 && list.tagName === wl.toUpperCase() && list.hasAttribute('data-wordlist'))) {
        list = doc.createElement(wl);
        list.setAttribute('data-wordlist', '');
        out.appendChild(list);
      }
      const li = doc.createElement('li');
      cleanChildren(node, li, doc);
      list.appendChild(li);
      return;
    }

    if (KEEP_STRUCT.has(tag)) {
      const el = doc.createElement(tag.toLowerCase());
      if (tag === 'TD' || tag === 'TH') {
        ['colspan', 'rowspan'].forEach((a) => {
          const v = node.getAttribute(a);
          if (v && /^\d+$/.test(v)) el.setAttribute(a, v);
        });
      }
      if (tag === 'CAPTION') {
        const p = doc.createElement('p');
        cleanChildren(node, p, doc);
        out.appendChild(p);
        return;
      }
      cleanChildren(node, el, doc);
      out.appendChild(el);
      return;
    }

    if (HEADINGS.has(tag)) {
      const p = doc.createElement('p');
      const b = doc.createElement('b');
      p.appendChild(b);
      cleanChildren(node, b, doc);
      out.appendChild(p);
      return;
    }

    if (PARA.has(tag)) {
      if (hasBlockChild(node)) { cleanChildren(node, out, doc); return; }
      // Inside a list item or table cell, a paragraph becomes inline text plus a line break.
      if (out.nodeType === 1 && /^(LI|TD|TH|P|B|I|U)$/.test(out.tagName)) {
        if (out.childNodes.length) out.appendChild(doc.createElement('br'));
        cleanChildren(node, out, doc);
        return;
      }
      const p = doc.createElement('p');
      cleanChildren(node, p, doc);
      out.appendChild(p);
      return;
    }

    // Inline element (span, font, a, b, i …): keep only the formatting.
    let target = out;
    for (const w of inlineWrappers(node)) {
      const el = doc.createElement(w);
      target.appendChild(el);
      target = el;
    }
    cleanChildren(node, target, doc);
  }

  function isEmptyBlock(el) {
    return !el.textContent.replace(/[\s ]+/g, '') && !el.querySelector('img');
  }

  function tidy(root) {
    root.querySelectorAll('[data-wordlist]').forEach((el) => el.removeAttribute('data-wordlist'));
    // Drop empty formatting wrappers and empty paragraphs.
    root.querySelectorAll('b, i, u, sup, sub').forEach((el) => { if (!el.textContent && !el.querySelector('img, br')) el.remove(); });
    root.querySelectorAll('p, li').forEach((el) => { if (isEmptyBlock(el)) el.remove(); });
    root.querySelectorAll('ul, ol').forEach((el) => { if (!el.querySelector('li')) el.remove(); });
    // Text sitting directly at the top level goes into paragraphs.
    let run = null;
    for (const node of Array.from(root.childNodes)) {
      const inline = node.nodeType === 3 || (node.nodeType === 1 && !/^(P|UL|OL|TABLE|PRE)$/.test(node.tagName));
      if (inline) {
        if (node.nodeType === 1 && node.tagName === 'BR') { run = null; node.remove(); continue; }
        if (!run) { run = root.ownerDocument.createElement('p'); root.insertBefore(run, node); }
        run.appendChild(node);
      } else run = null;
    }
    root.querySelectorAll('p').forEach((el) => { if (isEmptyBlock(el)) el.remove(); });
  }

  function sanitizeHTML(html) {
    const src = new DOMParser().parseFromString(String(html || ''), 'text/html');
    markWordLists(src.body);
    const doc = document.implementation.createHTMLDocument('');
    const out = doc.createElement('div');
    cleanChildren(src.body, out, doc);
    tidy(out);
    return out.innerHTML;
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Plain text (for example copied from a PDF): blank lines separate paragraphs,
  // lines that start with a bullet become list items, other line breaks are joined.
  function textToHTML(text) {
    const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
    const out = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      let para = [];
      let list = null;
      const flushPara = () => { if (para.length) out.push(`<p>${escapeHTML(para.join(' '))}</p>`); para = []; };
      const flushList = () => { if (list) out.push(`<${list.type}>${list.items.map((i) => `<li>${escapeHTML(i)}</li>`).join('')}</${list.type}>`); list = null; };
      for (const line of lines) {
        const bullet = line.match(/^([•●▪◦·\-–*])\s+(.*)$/);
        const num = line.match(/^(\d{1,2}[.)]|[a-z][.)]|\((?:\d{1,2}|[a-z])\))\s+(.*)$/i);
        if (bullet || num) {
          flushPara();
          const type = bullet ? 'ul' : 'ol';
          if (!list || list.type !== type) { flushList(); list = { type, items: [] }; }
          list.items.push((bullet || num)[2]);
        } else if (list) {
          list.items[list.items.length - 1] += ' ' + line;
        } else {
          para.push(line);
        }
      }
      flushPara();
      flushList();
    }
    return out.join('');
  }

  function countWords(html) {
    const div = document.createElement('div');
    div.innerHTML = html || '';
    const t = div.textContent.trim();
    return t ? t.split(/\s+/).length : 0;
  }

  window.ReportUtil = { sanitizeHTML, escapeHTML, textToHTML, countWords };
})();
