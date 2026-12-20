/*
 * College template: I.T.S Engineering College, Greater Noida (AKTU), VIII semester major project.
 *
 * A template is pure data plus a few text builders. The editor and the renderer are
 * shared by every college, so adding a college means adding one file like this one
 * and a <script> tag in index.html.
 *
 * Text builders receive values that are already HTML-escaped.
 */
(function () {
  const T = {
    id: 'its-greater-noida',
    name: 'I.T.S Engineering College, Greater Noida',
    university: {
      name: 'DR. A.P.J. ABDUL KALAM TECHNICAL UNIVERSITY',
      place: 'LUCKNOW, UTTAR PRADESH',
      inline: 'Dr. A.P.J. Abdul Kalam Technical University, Lucknow',
    },
    logos: {
      college: 'assets/its/its-logo.png',
      university: 'assets/its/aktu-logo.png',
    },
    degree: 'Bachelor of Technology',
    maxStudents: 4,
    branchSuggestions: [
      'Computer Science and Engineering',
      'Computer Science and Engineering (Artificial Intelligence and Machine Learning)',
      'Computer Science and Engineering (Data Science)',
      'Computer Science and Engineering (Internet of Things)',
      'Information Technology',
      'Electronics and Communication Engineering',
      'Electrical and Electronics Engineering',
      'Mechanical Engineering',
      'Civil Engineering',
      'Biotechnology',
    ],
    defaults: {
      session: 'May 2026',
      semester: 'VIII',
      coordinator: 'Mr. Manish Kumar Sharma',
      hod: 'Dr. Jaya Sinha',
      dean: 'Prof. (Dr.) Vishnu Sharma',
    },

    // Typography and page set-up, from the college's "Final Year Project Report Formatting Guidelines" (2025-26).
    style: {
      pageSize: 'A4',
      margins: { top: '1in', right: '1in', bottom: '1in', left: '1.5in' },
      font: '"Times New Roman", Times, "Liberation Serif", serif',
      bodySize: '12pt',
      lineHeight: 1.15, // chapters
      frontLineHeight: 1.5, // declaration, certificate, acknowledgement, abstract
      headingSize: '16pt', // DECLARATION, CERTIFICATE, CHAPTER titles… (bold, UPPERCASE, centre)
      subheadingSize: '12pt', // 1.1, 1.2 … (bold, UPPERCASE)
      frontBodySize: '12pt', // declaration, certificate, acknowledgement text
      listSize: '12pt', // symbols, abbreviations
    },

    chapters: [
      {
        key: 'introduction',
        title: 'Introduction',
        hint: 'Introduce the topic, why it matters, previous work in brief, and how this report is organised.',
        subsections: [
          { title: 'Background', hint: 'Overview of fundamental concepts and significance of the research area.' },
          { title: 'Motivation', hint: 'Rationale behind undertaking the study.' },
          { title: 'Objectives of the Study', hint: 'Key goals to be achieved.' },
          { title: 'Scope of the Research', hint: 'Boundaries and extent of the work.' },
        ],
      },
      {
        key: 'literature',
        title: 'Literature Survey',
        hint: 'A critical appraisal of previous work published on the topic. Add sub-sections (for example one per paper or theme) if you need them.',
        subsections: [],
      },
      {
        key: 'design',
        title: 'System Design',
        hint: 'This chapter usually needs diagrams: use “Add diagram / image” under each section.',
        subsections: [
          { title: 'System Architecture', hint: 'Structural design of the system components.' },
          { title: 'Data Flow and Control Flow Diagrams', hint: 'Representation of data and process flow.' },
          { title: 'Module Design', hint: 'Functional decomposition of the system into modules.' },
          { title: 'User Interface Design', hint: 'Layout and interaction design aspects.' },
        ],
      },
      {
        key: 'methodology',
        title: 'Methodology and Technology',
        hint: '',
        subsections: [
          { title: 'Research Approach', hint: 'Overall strategy adopted to address the problem.' },
          { title: 'Proposed Algorithm / Framework', hint: 'Detailed description of the designed solution.' },
          { title: 'Workflow / Process Model', hint: 'Step-by-step methodology representation.' },
          { title: 'Novelty of the Approach', hint: 'Distinctive features and advantages of the proposed method.' },
        ],
      },
      {
        key: 'implementation',
        title: 'Implementation and Result Analysis',
        hint: '',
        subsections: [
          { title: 'Development Environment', hint: 'Tools, technologies, and platforms used.' },
          { title: 'Implementation Details', hint: 'Explanation of code modules and functionalities.' },
          { title: 'Testing and Validation', hint: 'Verification of system functionality and correctness.' },
          { title: 'Experimental Setup', hint: 'Description of datasets, parameters, and testing environment.' },
          { title: 'Results and Performance Analysis', hint: 'Presentation of outcomes with metrics.' },
          { title: 'Comparative Study and Discussion', hint: 'Benchmarking against existing approaches, interpretation of results and key findings.' },
        ],
      },
      {
        key: 'conclusion',
        title: 'Conclusion and Future Work',
        hint: 'Conclusions (point form is fine), whether the work suggests further avenues, and its practical implications.',
        subsections: [
          { title: 'Conclusion', hint: 'Summary of research outcomes and contributions, constraints encountered during the study.' },
          { title: 'Future Scope', hint: 'Possible extensions and improvements for further research.' },
        ],
      },
      {
        key: 'sdg',
        kind: 'sdg',
        title: 'Alignment with Sustainable Development Goals (SDGs)',
      },
    ],

    references: {
      hint: 'One reference per line. Prefer papers from the last 5 years. Example: Abraham, J., F.V. Bracco, and R.D. Reitz (1985), Comparison of Computed and Measured Premixed Charge Engine Combustion. Combustion and Flame, Vol. 60, 309–322.',
      allowAlphabetical: true,
    },

    publishedPaper: true,

    contribution: [
      { key: 'objective', num: '1', title: 'Objective and Relevance of Project', min: 250, max: 500 },
      { key: 'novelty', num: '2', title: 'Technical Novelty and Utility', min: 250, max: 500 },
      { key: 'deliverables', num: '3', title: 'Deliverables', min: 200, max: 250 },
      { key: 'social', num: '4a', title: 'Social Relevance', group: 'Concerns Related to the Project', min: 200, max: 250 },
      { key: 'environment', num: '4b', title: 'Environmental Sustainability', group: 'Concerns Related to the Project', min: 200, max: 250 },
      { key: 'ethical', num: '4c', title: 'Ethical, Legal and Cultural Aspect', group: 'Concerns Related to the Project', min: 200, max: 250 },
    ],

    text: {
      // d.studentsInline = "Name1 (Roll1), Name2 (Roll2) and Name3 (Roll3)"
      declaration(d) {
        return `We ${d.studentsInline} hereby declare that this submission is our own work and that, to the best of our knowledge and belief, it contains no material previously published or written by another person nor material which to a substantial extent has been accepted for the award of any other degree of the university or other institute of higher learning, except where due acknowledgment has been made in the text.`;
      },
      certificate(d) {
        const own = d.plural ? 'the candidates’ own work carried out by them' : 'the candidate’s own work carried out by him/her';
        return `This is to certify that Project Report entitled “${d.title}” which is submitted by ${d.studentsInline} in partial fulfillment of the requirement for the award of degree B. Tech. in Department of ${d.branch} of ${d.universityInline}, is a record of ${own} under my supervision. The matter embodied in this thesis is original and has not been submitted for the award of any other degree.`;
      },
      acknowledgement(d) {
        const p = d.guidePronoun; // his | her
        const P = p.charAt(0).toUpperCase() + p.slice(1);
        const paras = [
          `It gives us a great sense of pleasure to present the report of the B. Tech Project undertaken during B.Tech.${d.semester ? ` (${d.semester}- Semester)` : ''} Final Year. We owe special debt and gratitude to ${d.guide} for ${p} constant support and guidance throughout the course of our work. ${P} sincerity, thoroughness and perseverance have been a constant source of inspiration for us. It is only ${p} cognizant efforts that our endeavors have seen light of the day.`,
        ];
        if (d.other) {
          paras.push(`We also take the opportunity to acknowledge the contribution of ${d.other} for ${d.otherPronoun} full support and assistance during the development of the project.`);
        }
        paras.push('We also do not like to miss the opportunity to acknowledge the contribution of all faculty members of the department for their kind assistance and cooperation during the development of our project. Last but not the least, we acknowledge our group members for their contribution in the completion of the project.');
        return paras;
      },
    },
  };

  window.REPORT_TEMPLATES = window.REPORT_TEMPLATES || {};
  window.REPORT_TEMPLATES[T.id] = T;
})();
