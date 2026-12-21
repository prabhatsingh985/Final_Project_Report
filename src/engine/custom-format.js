/*
 * College formats made on the site (from an uploaded guideline, or typed in by the student).
 *
 * A format is plain data (`cfg` below) that travels inside the draft as state.customFormat,
 * so the editor, the report tab and a shared draft file all rebuild the same template.
 * templateFromFormat() turns it into an object with the same shape as js/templates/*.js.
 *
 * Front-page wording uses {placeholders}; see PLACEHOLDERS.
 */
(function () {
  const { escapeHTML: esc } = window.ReportUtil;
  const uid = () => 'c' + Math.random().toString(36).slice(2, 9);
  const SDG_TITLE = 'Alignment with Sustainable Development Goals (SDGs)';

  const FONTS = {
    'Times New Roman': '"Times New Roman", Times, "Liberation Serif", serif',
    Arial: 'Arial, Helvetica, "Liberation Sans", sans-serif',
    Calibri: 'Calibri, Carlito, "Segoe UI", sans-serif',
    Cambria: 'Cambria, Caladea, Georgia, serif',
    Georgia: 'Georgia, serif',
    'Book Antiqua': '"Book Antiqua", Palatino, "Palatino Linotype", serif',
    Garamond: 'Garamond, "EB Garamond", serif',
    Verdana: 'Verdana, sans-serif',
  };

  const PLACEHOLDERS = {
    '{students}': 'student names',
    '{title}': 'project title',
    '{branch}': 'branch',
    '{degree}': 'degree',
    '{college}': 'college name',
    '{university}': 'university name',
    '{guide}': 'guide’s name and designation',
    '{his}': 'his / her / their (guide)',
    '{semester}': 'semester',
    '{session}': 'session',
    '{other}': 'extra person to thank',
  };

  const DEFAULT_TEXT = {
    declaration: 'We {students} hereby declare that this submission is our own work and that, to the best of our knowledge and belief, it contains no material previously published or written by another person nor material which to a substantial extent has been accepted for the award of any other degree of the university or other institute of higher learning, except where due acknowledgment has been made in the text.',
    certificate: 'This is to certify that the Project Report entitled “{title}” which is submitted by {students} in partial fulfillment of the requirement for the award of the degree of {degree} in {branch} of {university}, is a record of bona fide work carried out under my supervision. The matter embodied in this report is original and has not been submitted for the award of any other degree.',
    acknowledgement: [
      'It gives us a great sense of pleasure to present the report of the project undertaken during our final year. We owe special debt and gratitude to {guide} for {his} constant support and guidance throughout the course of our work. {His} sincerity, thoroughness and perseverance have been a constant source of inspiration for us.',
      'We also take the opportunity to acknowledge the contribution of {other} for {other_his} full support and assistance during the development of the project.',
      'We also do not like to miss the opportunity to acknowledge the contribution of all faculty members of the department for their kind assistance and cooperation during the development of our project. Last but not the least, we acknowledge our group members for their contribution in the completion of the project.',
    ].join('\n\n'),
  };

  const DEFAULT_CHAPTERS = [
    ['Introduction', ['Background', 'Motivation', 'Objectives', 'Scope of the Project']],
    ['Literature Survey', []],
    ['System Design', ['System Architecture', 'Data Flow Diagrams', 'Module Design']],
    ['Methodology', ['Proposed Approach', 'Algorithm / Framework']],
    ['Implementation and Results', ['Tools and Technologies', 'Implementation Details', 'Testing', 'Results and Discussion']],
    ['Conclusion and Future Work', ['Conclusion', 'Future Scope']],
  ];

  // A complete format with common Indian B.Tech defaults; the guideline reader overwrites what it finds.
  function blankFormat() {
    return {
      v: 1,
      college: '',
      university: '',
      universityPlace: '',
      degree: 'Bachelor of Technology',
      logos: { college: '', university: '' },
      page: { size: 'A4', top: 1, right: 1, bottom: 1, left: 1.5, unit: 'in' },
      font: 'Times New Roman',
      bodySize: 12,
      headingSize: 16,
      subheadingSize: 14,
      lineSpacing: 1.5,
      abstractMax: 250,
      maxStudents: 4,
      chapters: DEFAULT_CHAPTERS.map(([title, subs]) => ({ id: uid(), title, subsections: subs.slice() })),
      sdg: false,
      text: Object.assign({}, DEFAULT_TEXT),
    };
  }

  // Fill gaps in a format from an older version or a hand-edited file.
  function normalizeFormat(f) {
    const base = blankFormat();
    if (!f || typeof f !== 'object') return base;
    const out = Object.assign({}, base, f);
    out.page = Object.assign({}, base.page, f.page || {});
    out.logos = Object.assign({}, base.logos, f.logos || {});
    out.text = Object.assign({}, base.text, f.text || {});
    const ids = new Set(['sdg']);
    out.chapters = (Array.isArray(f.chapters) ? f.chapters : base.chapters)
      .filter((c) => c && typeof c === 'object')
      .map((c) => {
        const id = c.id && !ids.has(String(c.id)) ? String(c.id) : uid();
        ids.add(id);
        return { id, title: String(c.title || ''), subsections: Array.isArray(c.subsections) ? c.subsections.map(String) : [] };
      });
    ['bodySize', 'headingSize', 'subheadingSize', 'lineSpacing', 'abstractMax', 'maxStudents'].forEach((k) => {
      const n = parseFloat(out[k]);
      out[k] = Number.isFinite(n) && n > 0 ? n : base[k];
    });
    out.maxStudents = Math.min(10, Math.max(1, Math.round(out.maxStudents)));
    ['top', 'right', 'bottom', 'left'].forEach((k) => {
      const n = parseFloat(out.page[k]);
      out.page[k] = Number.isFinite(n) && n >= 0 ? n : base.page[k];
    });
    if (!['in', 'cm', 'mm'].includes(out.page.unit)) out.page.unit = 'in';
    if (!['A4', 'Letter'].includes(out.page.size)) out.page.size = 'A4';
    return out;
  }

  function fill(text, vars) {
    return esc(String(text || '')).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m));
  }

  function templateFromFormat(raw) {
    const f = normalizeFormat(raw);
    const chapters = f.chapters.filter((c) => c.title.trim())
      .map((c) => ({ key: c.id, title: c.title.trim(), hint: '', subsections: c.subsections.filter((s) => s.trim()).map((s) => ({ title: s.trim(), hint: '' })) }));
    if (f.sdg) {
      const index = Number.isInteger(f.sdgIndex) && f.sdgIndex >= 0 ? f.sdgIndex : chapters.length;
      chapters.splice(index, 0, { key: 'sdg', kind: 'sdg', title: String(f.sdgTitle || SDG_TITLE) });
    }
    const u = f.page.unit;
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const shared = {
      college: esc(f.college || 'College Name'), university: esc(f.university || ''), degree: esc(f.degree || ''),
    };
    return {
      id: 'custom',
      custom: true,
      format: f,
      name: f.college || 'Your college',
      university: {
        name: (f.university || '').toUpperCase(),
        place: (f.universityPlace || '').toUpperCase(),
        inline: f.university || f.college || '',
      },
      logos: { college: f.logos.college || '', university: f.logos.university || '' },
      degree: f.degree || 'Bachelor of Technology',
      maxStudents: f.maxStudents,
      abstractMax: Math.round(f.abstractMax) || 250,
      branchSuggestions: [
        'Computer Science and Engineering', 'Information Technology', 'Electronics and Communication Engineering',
        'Electrical Engineering', 'Mechanical Engineering', 'Civil Engineering',
        'Computer Science and Engineering (Artificial Intelligence and Machine Learning)',
        'Computer Science and Engineering (Data Science)',
      ],
      defaults: { session: '', semester: '', coordinator: '', hod: '', dean: '' },
      style: {
        pageSize: f.page.size,
        margins: { top: f.page.top + u, right: f.page.right + u, bottom: f.page.bottom + u, left: f.page.left + u },
        font: FONTS[f.font] || `"${String(f.font).replace(/["\\;{}<>]/g, '')}", "Times New Roman", serif`,
        bodySize: f.bodySize + 'pt',
        lineHeight: f.lineSpacing,
        frontLineHeight: Math.max(f.lineSpacing, 1.5),
        headingSize: f.headingSize + 'pt',
        subheadingSize: f.subheadingSize + 'pt',
        frontBodySize: f.bodySize + 'pt',
        listSize: f.bodySize + 'pt',
      },
      chapters,
      references: { hint: 'One reference per line, in the style your guideline asks for.', allowAlphabetical: true },
      publishedPaper: true,
      contribution: [],
      text: {
        declaration(d) { return fill(f.text.declaration, Object.assign({}, shared, { students: d.studentsInline })); },
        certificate(d) {
          return fill(f.text.certificate, Object.assign({}, shared, {
            students: d.studentsInline, title: d.title, branch: d.branch, guide: d.guide || '', session: d.session || '',
            university: shared.university || esc(f.college || ''),
          }));
        },
        acknowledgement(d) {
          const vars = Object.assign({}, shared, {
            guide: d.guide, his: d.guidePronoun, His: cap(d.guidePronoun || 'his'), semester: d.semester || '',
            other: d.other || '', other_his: d.otherPronoun || 'his',
          });
          return String(f.text.acknowledgement || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
            .filter((p) => !/\{other\}/.test(p) || d.other)
            .map((p) => fill(p.replace(/\s*\n\s*/g, ' '), vars));
        },
      },
    };
  }

  // The template a draft uses: a built-in college, or the format stored inside it.
  function resolveTemplate(state) {
    if (!state) return null;
    if (state.college === 'custom') return state.customFormat ? templateFromFormat(state.customFormat) : null;
    const base = (window.REPORT_TEMPLATES || {})[state.college];
    if (!base) return null;
    const outline = state.chapterPlans?.[base.id];
    if (!Array.isArray(outline)) return base;
    // Reject malformed overrides from hand-edited draft files. Duplicate
    // keys would make two editor steps write to the same chapter.
    const keys = new Set();
    for (const item of outline) {
      if (typeof item?.key !== 'string' || !item.key || keys.has(item.key) ||
          typeof item.title !== 'string' || !item.title.trim()) return base;
      keys.add(item.key);
    }
    const chapters = outline.map(({ key, title }) => {
      const original = base.chapters.find(c => c.key === key);
      return { ...original, key, title, subsections: original?.subsections || [], kind: key === 'sdg' ? 'sdg' : original?.kind };
    });
    return { ...base, chapters };
  }

  function hasStudent(student) {
    return !!(String(student?.name ?? '').trim() || String(student?.roll ?? '').trim());
  }

  function teamLimitError(students, max) {
    const count = Array.isArray(students) ? students.filter(hasStudent).length : 0;
    return count > max
      ? `Your team has ${count} students. This format allows ${max}. Update the team in Basic details before previewing.`
      : '';
  }

  window.CustomFormat = { blankFormat, normalizeFormat, templateFromFormat, resolveTemplate, hasStudent, teamLimitError, FONTS, PLACEHOLDERS, DEFAULT_TEXT, SDG_TITLE, uid };
})();
