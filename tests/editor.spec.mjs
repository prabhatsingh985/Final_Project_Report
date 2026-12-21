import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const storageKey = 'project-report-maker.draft.v1';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#start-college')).toBeEnabled();
});

test('FAQ and footer work on mobile and stay out of the editor', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const faq = page.getByRole('region', { name: 'Frequently asked questions' });
  const question = faq.getByText('Where is my draft saved?');
  const answer = faq.getByText(/Your draft saves in this browser/);
  await expect(answer).toBeHidden();
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(answer).toBeVisible();
  await question.click();
  await expect(answer).toBeHidden();
  await page.getByRole('link', { name: 'Back to top' }).click();
  await expect(page.locator('.intro')).toBeInViewport();
  await page.locator('#start-college').click();
  await expect(faq).toBeHidden();
  await expect(page.getByRole('contentinfo')).toBeHidden();
  await page.locator('#home-link').click();
  await expect(faq).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
});

test('social previews use the public wide card', async ({ page }) => {
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', image);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  const { pathname } = new URL(image, page.url());
  expect(pathname).toBe('/social/preview.jpg');
  const dimensions = await page.evaluate(async path => {
    const card = new Image();
    card.src = path;
    await card.decode();
    return [card.naturalWidth, card.naturalHeight];
  }, pathname);
  expect(dimensions).toEqual([1200, 630]);
});

test('start page, instructions, and local draft controls', async ({ page }) => {
  const files = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  expect(files.every(url => new URL(url).origin === new URL(page.url()).origin)).toBeTruthy();
  expect(files.join(' ')).not.toMatch(/paged\.polyfill|pdf\.min|pdf\.worker/);
  if (process.env.TEST_SERVER === 'cloudflare') {
    const css = files.find(url => url.includes('/_astro/') && url.endsWith('.css'));
    const cssResponse = await page.request.get(css);
    expect(cssResponse.headers()['cache-control']).toContain('immutable');
    expect((await page.request.get('/')).headers()['cache-control']).not.toContain('immutable');
    expect((await page.request.get('/package.json')).status()).toBe(404);
  }
  await page.getByRole('button', { name: 'How it works' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#start-college').click();
  await page.getByLabel('Project title').fill('Campus navigation');
  await page.getByPlaceholder('Student 1').fill('Alex');
  await page.getByRole('button', { name: /Next: Abstract/ }).click();
  await page.locator('.rte-body').fill('A campus map for new students.');
  await expect(page.locator('#save-status')).toContainText('✓ Saved');
  await page.reload();
  await expect(page.locator('.rte-body')).toHaveText('A campus map for new students.');
  await page.locator('header a').click();
  await expect(page.locator('#draft-title')).toHaveText('Campus navigation');
  await page.locator('#continue').click();
  await expect(page.locator('.rte-count')).toContainText('6 words');

  await page.locator('#draft-menu summary').click();
  const download = page.waitForEvent('download');
  await page.locator('#btn-export').click();
  const saved = await readFile(await (await download).path());
  expect(JSON.parse(saved).details.title).toBe('Campus navigation');
  await expect(page).toHaveURL('/editor/');
  await page.locator('#draft-menu summary').click();
  await page.locator('#btn-reset').click();
  await expect(page.getByRole('dialog', { name: 'Start a new report?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.rte-count')).toContainText('6 words');
  await page.locator('#draft-menu summary').click();
  await page.locator('#btn-reset').click();
  await page.getByRole('button', { name: 'Start new report' }).click();
  await expect(page.getByLabel('Project title')).toHaveValue('');
  await page.locator('#input-import').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: saved });
  await page.getByRole('button', { name: 'Replace draft' }).click();
  await expect(page.getByLabel('Project title')).toHaveValue('Campus navigation');
});

test('built-in template restores a version 1 draft, paginates and prints', async ({ page }) => {
  const draft = {
    v: 1, college: 'its-greater-noida', abstract: '<p>A study in navigation.</p>',
    details: { title: 'Campus map', students: [{ name: 'Alex', roll: '123' }], branch: 'Computer Science', supervisor: 'Dr. Shah' },
  };
  await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [storageKey, draft]);
  await page.reload();
  await page.locator('#continue').click();
  await expect(page.getByLabel('Project title')).toHaveValue(draft.details.title);
  await page.locator('.side-link').filter({ hasText: '1. Introduction' }).click();
  await page.locator('.sub-block .rte-body').first().fill('A campus navigation system.');
  await page.locator('.figs input').first().setInputFiles('public/assets/its/its-logo.png');
  await expect(page.locator('.fig-card')).toHaveCount(1);
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = await popup;
  await expect(preview.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(preview.locator('.tp-title').first()).toHaveText('Campus map');
  await expect(preview.locator('.title-page').first()).toHaveCSS('text-align', 'center');
  await expect(preview.locator('.tp-logo').first()).toHaveCSS('height', '96px');
  await expect(preview.locator('.pagedjs_page .fig figcaption').first()).toContainText('Figure 1.1');
  await expect(preview.locator('[data-pg-for]').first()).not.toBeEmpty();
  expect(await preview.locator('.pagedjs_page').count()).toBeGreaterThan(10);
  await checkCover(preview);
  await preview.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await preview.getByRole('button', { name: 'Download PDF' }).click();
  expect(await preview.evaluate(() => window.printRequested)).toBe(true);
  await Promise.all([preview.waitForEvent('close'), preview.getByRole('link', { name: 'Back to editor' }).click()]);
  await expect(page.locator('.sub-block .rte-body').first()).toHaveText('A campus navigation system.');
});

test('chapter edits keep writing and images with the right chapter and renumber the preview', async ({ page }) => {
  await page.locator('#start-college').click();
  await page.locator('[data-target="sec-ch-introduction"]').click();
  await page.locator('.sub-block .rte-body').first().fill('Text about campus maps.');
  await page.locator('.figs input').first().setInputFiles('public/assets/its/its-logo.png');
  await expect(page.locator('.fig-card')).toHaveCount(1);
  const dialog = page.locator('#chapters-dialog');
  await page.getByRole('button', { name: 'Edit chapters' }).click();
  await dialog.getByLabel('Chapter 1 title').fill('Chapter 1: Project overview');
  await dialog.getByRole('button', { name: 'Delete chapter 2' }).click();
  await dialog.getByRole('button', { name: 'Move chapter 1 down' }).click();
  await dialog.getByRole('button', { name: 'Add chapter' }).click();
  await dialog.getByLabel('Chapter 7 title').fill('Evaluation');
  await dialog.getByText('Save changes').click();
  await expect(page.locator('#prompt-items')).toHaveText('Literature Survey');
  await page.getByText('Keep editing').click();
  await expect(dialog.getByLabel('Chapter 2 title')).toHaveValue('Chapter 1: Project overview');
  await dialog.getByText('Save changes').click();
  await page.getByText('Delete and save').click();
  await expect(page.locator('.card h1')).toHaveText('Chapter 2: Project overview');
  await page.reload();
  await expect(page.locator('.side-link.active')).toHaveText('2. Project overview');
  await expect(page.locator('.sub-num').first()).toHaveText('2.1');
  await expect(page.locator('.sub-block .rte-body').first()).toHaveText('Text about campus maps.');
  await expect(page.locator('.fig-card')).toHaveCount(1);
  await page.locator('.sub-block .rte-body').nth(1).fill('A note added after reordering.');
  await expect(page.locator('.side-link').filter({ hasText: '7. Evaluation' })).toHaveCount(1);
  const popup = page.waitForEvent('popup');
  await page.locator('#btn-preview').click();
  await page.getByText('Preview anyway').click();
  const preview = await popup;
  await checkCover(preview);
  await expect(preview.locator('#ch-2 .chapter-title')).toHaveText('PROJECT OVERVIEW');
  await expect(preview.locator('#ch-2')).toContainText('Text about campus maps.');
  await expect(preview.locator('#ch-2')).toContainText('A note added after reordering.');
  await expect(preview.locator('#sec-2-1')).toHaveText('2.1 Background');
  await expect(preview.locator('.fig figcaption').first()).toContainText('Figure 2.1');
  await expect(preview.locator('#fm-toc')).toContainText('CHAPTER 2: PROJECT OVERVIEW');
  await expect(preview.locator('#fm-toc')).not.toContainText('LITERATURE SURVEY');
  await expect(preview.locator('#ch-7 .chapter-title')).toHaveText('EVALUATION');
  await preview.close();

  await page.locator('#draft-menu summary').click();
  const download = page.waitForEvent('download');
  await page.locator('#btn-export').click();
  const buffer = await readFile(await (await download).path());
  await page.locator('#draft-menu summary').click();
  await page.locator('#btn-reset').click();
  await page.getByText('Start new report', { exact: true }).click();
  await expect(page.locator('[data-target="sec-ch-introduction"]')).toHaveText('1. Introduction');
  await page.locator('#input-import').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer });
  await page.getByText('Replace draft', { exact: true }).click();
  await expect(page.locator('[data-target="sec-ch-introduction"]')).toHaveText('2. Project overview');
});

test('mobile chapter editor can cancel, remove all chapters and rebuild an uploaded outline', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const upload = { v: 1, college: 'Example', chapters: [{ id: 'maps', title: 'Maps', subsections: ['Data'] }], sdg: true };
  await page.locator('#guidelines input').setInputFiles({
    name: 'format.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(upload)),
  });
  const edit = page.getByRole('button', { name: 'Edit chapters' });
  const dialog = page.locator('#chapters-dialog');
  await edit.click();
  await expect(dialog).toBeInViewport();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByLabel('Chapter 2 title').fill('Impact');
  await dialog.getByRole('button', { name: 'Move chapter 2 up' }).click();
  await dialog.getByText('Save changes').click();
  await expect(page.getByLabel('Sections of 2. Maps')).toHaveValue('Data');
  const download = page.waitForEvent('download');
  await page.getByText('Save format file').click();
  const format = JSON.parse(await readFile(await (await download).path()));
  expect(format).toMatchObject({ sdgIndex: 0, sdgTitle: 'Impact', chapters: upload.chapters });
  await page.locator('.jump').selectOption('sec-ch-sdg');
  await expect(page.locator('.card h1')).toHaveText('Chapter 1: Impact');
  await edit.click();
  await dialog.getByRole('button', { name: 'Delete chapter 1' }).click();
  await dialog.getByText('Cancel').click();
  await expect(page.locator('.card h1')).toHaveText('Chapter 1: Impact');
  await edit.click();
  await dialog.getByRole('button', { name: 'Delete chapter 1' }).click();
  await dialog.getByRole('button', { name: 'Delete chapter 1' }).click();
  await dialog.getByText('Save changes').click();
  await page.getByText('Delete and save').click();
  await expect(page.locator('#sec-references')).toBeVisible();
  await page.reload();
  await edit.click();
  await expect(dialog.locator('li')).toHaveCount(0);
  await dialog.getByText('Add chapter', { exact: true }).click();
  await dialog.getByLabel('Chapter 1 title').fill('Findings');
  await dialog.getByText('Save changes').click();
  await page.locator('.jump').selectOption({ label: '1. Findings' });
  await page.getByText('+ Add section 1.1').click();
  await expect(page.locator('.sub-num')).toHaveText('1.1');
});

test('read PDF guidelines on demand and pass custom settings to the preview', async ({ page, context }) => {
  const sample = await context.newPage();
  await sample.setContent('<p>Use Arial, 12 pt, with 1.5 line spacing. Paper size A4.<br>Left margin: 3 cm<br>Right margin: 2 cm<br>Top margin: 2.5 cm<br>Bottom margin: 1.8 cm</p>');
  const buffer = await sample.pdf();
  await sample.close();
  await page.locator('#guidelines input').setInputFiles({ name: 'guideline.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('.found')).toContainText('Arial');
  await expect(page.getByLabel('Margins in')).toHaveValue('cm');
  await expect(page.getByLabel('Left margin')).toHaveValue('3');
  await expect(page.getByLabel('Right margin')).toHaveValue('2');
  await expect(page.getByLabel('Top margin')).toHaveValue('2.5');
  await expect(page.getByLabel('Bottom margin')).toHaveValue('1.8');
  await page.getByLabel('College name').fill('City Institute of Technology');
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  await page.locator('.step-nav .primary').click();
  await expect(page.getByRole('combobox', { name: 'College', exact: true }).locator('option:checked')).toContainText('City Institute');
  await page.getByLabel('Project title').fill('Custom report');
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  // Same-tab fallback if pop-ups are blocked.
  await page.evaluate(() => { window.open = () => null; });
  await page.locator('#btn-preview').click();
  await page.getByRole('button', { name: 'Preview anyway' }).click();
  await expect(page).toHaveURL('/preview/');
  await expect(page.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.tp-title').first()).toHaveText('Custom report');
  await expect(page.locator('.title-page').first()).toContainText(/City Institute/i);
  await checkCover(page);
  await page.getByRole('link', { name: 'Back to editor' }).click();
  await expect(page).toHaveURL('/editor/');
  await expect(page.getByLabel('Project title')).toHaveValue('Custom report');
});

test('a single-chapter PDF uses the latest sections and the specified font sizes on immediate preview', async ({ page, context }) => {
  const sample = await context.newPage();
  await sample.setContent('<p>Body text: 16 pt<br>Chapter heading: 12 pt<br>Section heading: 10 pt<br>Abstract: 1,200 words<br>Chapter 1: Case Study<br>1.1 Findings</p>');
  const buffer = await sample.pdf();
  await sample.close();
  await page.locator('#guidelines input').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('.ch-subs')).toHaveCount(1);
  await expect(page.locator('.ch-subs')).toHaveValue('Findings');
  await expect(page.getByLabel('Text size (pt)')).toHaveValue('16');
  await expect(page.getByLabel('Chapter heading (pt)')).toHaveValue('12');
  await expect(page.getByLabel('Section heading (pt)')).toHaveValue('10');
  await expect(page.getByLabel('Abstract word limit')).toHaveValue('1200');
  await page.locator('.step-nav .primary').click();
  await page.getByLabel('Project title').fill('Demo');
  await page.getByLabel('Branch', { exact: true }).fill('EEE');
  await page.getByLabel('Guide’s name', { exact: true }).fill('Guide');
  await page.getByPlaceholder('Student 1').fill('Alex');
  await page.locator('.side-link').filter({ hasText: 'College format' }).click();
  const popup = page.waitForEvent('popup');
  // Run both actions in a single browser task, before the delayed format update.
  await page.locator('.ch-subs').evaluate(el => {
    el.value = 'Revised scope';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#btn-preview').click();
  });
  const preview = await popup;
  await checkCover(preview);
  await expect(preview.locator('.chapter-title')).toHaveCount(1);
  await expect(preview.locator('#ch-1 h2.sec')).toContainText('Revised scope');
  await expect(preview.locator('#fm-toc')).toContainText('Revised scope');
  for (const [selector, pt] of [['#ch-1', 16], ['.chapter-title', 12], ['#ch-1 h2.sec', 10]]) {
    const px = await preview.locator(selector).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(px * 72 / 96).toBeCloseTo(pt, 1);
  }
});

test('guidelines read whole word counts, supported font sizes and explicit chapter titles', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const read = async text => (await window.GuidelineReader.readGuidelines([new File([text], 'guide.txt', { type: 'text/plain' })])).format;
    const counts = [];
    for (const count of ['50', '125', '1000', '1200', '1500', '1,500', '2000', '2200', '12000']) {
      counts.push((await read('Abstract up to ' + count + ' words')).abstractMax);
    }
    const sizes = await read('16 pt for body text and 12 pt for chapter headings, 9 pt for section headings');
    const limits = await read('Body font size: 8, Chapter heading: 28 pt and section headings: 22 pt');
    const prose = await read('Chapter 1 describes the project.');
    return { counts, sizes, limits, prose };
  });
  expect(result.counts).toEqual([50, 125, 1000, 1200, 1500, 1500, 2000, 250, 250]);
  expect(result.sizes).toMatchObject({ bodySize: 16, headingSize: 12, subheadingSize: 9 });
  expect(result.limits).toMatchObject({ bodySize: 8, headingSize: 28, subheadingSize: 22 });
  expect(result.prose.chapters.length).toBeGreaterThan(1);
});

test('an immediate draft download includes edited sections and only the allowed empty rows', async ({ page }) => {
  await page.locator('#manual').click();
  const limit = page.getByLabel('Students per team (max)');
  await limit.fill('1');
  await limit.fill('1.5');
  await expect(page.getByText('Enter a whole number from 1 to 10.')).toBeVisible();
  await limit.blur();
  await expect(limit).toHaveValue('1');
  const download = page.waitForEvent('download');
  await page.locator('.ch-subs').first().evaluate(el => {
    el.value = 'Project scope';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#btn-export').click();
  });
  const draft = JSON.parse(await readFile(await (await download).path()));
  expect(draft.details.students).toEqual([{ name: '', roll: '' }]);
  expect(draft.chapters[0].subsections.map(s => s.title)).toEqual(['Project scope']);
  expect(draft.customFormat.chapters[0].subsections).toEqual(['Project scope']);
});

test('reducing the team limit protects entered students and blocks editor and direct previews until resolved', async ({ page, context }) => {
  await page.locator('#manual').click();
  await page.locator('.step-nav .primary').click();
  await page.getByPlaceholder('Student 1').fill('Alex');
  await page.getByPlaceholder('Student 2').fill('Sam');
  await page.locator('.side-link').filter({ hasText: 'College format' }).click();
  await page.getByLabel('Students per team (max)').fill('1');
  await expect(page.getByText('Your team has 2 students.', { exact: false })).toBeVisible();
  await page.locator('#btn-preview').click();
  await expect(page.getByText('Team limit exceeded')).toBeVisible();
  await page.getByRole('button', { name: 'Edit team' }).click();
  await expect(page.getByPlaceholder('Student 1')).toHaveValue('Alex');
  await expect(page.getByPlaceholder('Student 2')).toHaveValue('Sam');
  await expect(page.getByPlaceholder('Student 3')).toHaveCount(0);
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  const direct = await context.newPage();
  await direct.goto('/preview/');
  await expect(direct.locator('.rp-reason')).toContainText('Your team has 2 students.');
  await direct.close();
  await page.getByPlaceholder('Roll no.').nth(1).fill('R2');
  await page.getByPlaceholder('Student 2').fill('');
  await expect(page.locator('.students')).toContainText('Your team has 2 students.');
  await page.locator('.students button[title="Remove this student"]').last().click();
  await expect(page.locator('.students')).not.toContainText('Your team has');
  await page.locator('#btn-preview').click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview anyway' }).click();
  const preview = await popup;
  await expect(preview.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(preview.locator('.tp-students')).toHaveText('Alex');
});

test('margin pairs stay together and partial uploads preserve existing dimensions', async ({ page }) => {
  const pages = await page.evaluate(async () => {
    const read = async (text, start) => {
      const file = new File([text], 'guidelines.txt', { type: 'text/plain' });
      return (await window.GuidelineReader.readGuidelines([file], start)).format;
    };
    const original = await read('Paper size: Letter. Left: 3 cm Right: 2 cm Top: 2.2 cm Bottom: 2.4 cm');
    const partial = await read('A4. Right margin: 1.8 cm', original);
    const converted = await read('25 mm on the bottom', partial);
    const grouped = await read('Left margin: 1.5 inches. Top, right and bottom: 1 inch.');
    const mixed = await read('1 inch on all sides except 38.1 mm on the left.');
    return [original, partial, converted, grouped, mixed].map(f => f.page);
  });
  expect(pages[0]).toEqual({ size: 'Letter', unit: 'cm', top: 2.2, bottom: 2.4, left: 3, right: 2 });
  expect(pages[1]).toEqual({ ...pages[0], size: 'A4', right: 1.8 });
  expect(pages[2]).toEqual({ size: 'A4', unit: 'mm', top: 22, bottom: 25, left: 30, right: 18 });
  expect(pages[3]).toEqual({ size: 'A4', unit: 'in', top: 1, bottom: 1, left: 1.5, right: 1 });
  expect(pages[4]).toEqual(pages[3]);
});

test('a two-logo Letter cover keeps all students and the session on page one', async ({ page }) => {
  const logo = async name => 'data:image/png;base64,' + (await readFile('public/assets/its/' + name)).toString('base64');
  const format = {
    college: 'River College', university: 'Delta University', universityPlace: 'Pune',
    logos: { college: await logo('its-logo.png'), university: await logo('aktu-logo.png') },
    page: { size: 'Letter', unit: 'mm', top: 22, bottom: 20, left: 32, right: 18 },
    font: 'Georgia', bodySize: 13, headingSize: 20, subheadingSize: 15, lineSpacing: 2,
    maxStudents: 10,
  };
  const details = {
    title: 'A study of navigation and accessible transport across university campuses',
    branch: 'Computer Science and Engineering', supervisor: 'Dr. Smith', session: 'June 2026',
    students: Array.from({ length: 10 }, (_, i) => ({ name: 'Student ' + (i + 1), roll: 'R' + (i + 1) })),
  };
  const draft = { v: 1, college: 'custom', customFormat: format, details };
  await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [storageKey, draft]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/preview/');
  const { first, pageBox } = await checkCover(page);
  expect(pageBox).toEqual([0, 0, 612, 792]); // Letter, in PDF points
  expect(first).toContain('DELTA UNIVERSITY PUNE');
  expect(first).toContain('SESSION: June 2026');
  for (const student of details.students) expect(first).toContain(student.name + ' (' + student.roll + ')');
  await expect(page.locator('.pagedjs_page').first().locator('.tp-logo')).toHaveCount(2);
  const headingPx = await page.locator('.chapter-title').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(headingPx * 72 / 96).toBeCloseTo(format.headingSize, 1);
});

test('impossible margins show a recoverable warning instead of a clipped PDF', async ({ page }) => {
  const draft = { v: 1, college: 'custom', customFormat: { page: { unit: 'in', top: 6, bottom: 6 } } };
  await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [storageKey, draft]);
  await page.goto('/preview/');
  await expect(page.locator('.rp-reason')).toContainText('Reduce the margins');
  await expect(page.getByRole('link', { name: 'Back to editor' })).toBeVisible();
  await expect(page.locator('.rp-toolbar')).toHaveCount(0);
});

test('file picker error leaves the drop zone available for a replacement guideline', async ({ page }) => {
  const picker = page.waitForEvent('filechooser');
  await page.locator('#guidelines').click();
  await (await picker).setFiles({ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
  await expect(page.locator('#upload-status')).toContainText('No text could be read');
  const dataTransfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['Use Arial, A4 paper and 1.5 line spacing.'], 'format.txt', { type: 'text/plain' }));
    return data;
  });
  await page.locator('#guidelines').dispatchEvent('drop', { dataTransfer });
  await expect(page.locator('.found')).toContainText('Arial');
  await page.locator('header a').click();
  await expect(page.locator('#upload-status')).toBeEmpty();
});

test('the draft menu stays opaque and inside the mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 346, height: 770 });
  for (const screen of ['home', 'editor']) {
    if (screen === 'editor') await page.locator('#start-college').click();
    await page.locator('#draft-menu summary').click();
    const menu = page.locator('#draft-menu .menu-list');
    await expect(menu).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
});

test('mobile dropdowns fit the viewport and retain keyboard selection', async ({ page }) => {
  test.skip(!await page.evaluate(() => CSS.supports('appearance: base-select')), 'Platform uses its native picker');
  await page.setViewportSize({ width: 360, height: 740 });
  const college = page.getByRole('combobox', { name: 'Your college' });
  await expect(college).toHaveCSS('appearance', 'base-select');
  await college.click();
  await expect(college.locator('option:checked')).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.locator('#start-college').click();
  const jump = page.getByRole('combobox', { name: 'Go to step' });
  await expect(jump).toHaveCSS('appearance', 'base-select');
  await jump.click();
  const options = jump.locator('option');
  expect(await options.evaluateAll(items => items.every(item => {
    const rect = item.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && item.scrollWidth <= item.clientWidth;
  }))).toBe(true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.card h1')).toHaveText('Abstract');
  await jump.selectOption('sec-ch-methodology');
  await expect(jump.locator('selectedcontent')).toContainText('Methodology');
  expect(await jump.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('small screens fit all steps and manual setup', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  async function fits() {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
  await fits();
  await page.locator('#start-college').click();
  for (const step of await page.locator('.jump option').evaluateAll(opts => opts.map(opt => opt.value))) {
    await page.locator('.jump').selectOption(step);
    await expect(page.locator('.card')).toHaveId(step);
    await fits();
  }
  await page.locator('header a').click();
  await page.locator('#manual').click();
  await expect(page.locator('#sec-format')).toBeVisible();
  await fits();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeInViewport();
  await fits();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sec-format')).toBeVisible();
});

async function checkCover(preview) {
  await expect(preview).toHaveURL('/preview/');
  await expect(preview.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(preview.locator('.title-page')).toHaveCount(1);
  await expect(preview.locator('.pagedjs_page').nth(1)).toContainText('DECLARATION');
  await expect(preview.locator('[data-pg-for="fm-declaration"]')).toHaveText('i');
  await expect(preview.locator('[data-pg-for="ch-1"]')).toHaveText('1');
  // Read the printed document as well. Screen layout and print layout can differ.
  const pdf = await preview.pdf({ preferCSSPageSize: true });
  const { texts, pageBox } = await preview.evaluate(async data => {
    const pdfjs = await import('/js/vendor/pdfjs/pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = '/js/vendor/pdfjs/pdf.worker.min.js';
    const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), isEvalSupported: false }).promise;
    const pageBox = (await doc.getPage(1)).view;
    const result = [];
    for (const n of [1, 2]) {
      const text = await (await doc.getPage(n)).getTextContent();
      result.push(text.items.map(item => item.str).join(' ').replace(/\s+/g, ' ').trim());
    }
    await doc.destroy();
    return { texts: result, pageBox };
  }, pdf.toString('base64'));
  expect(texts[0]).toMatch(/PROJECT REPORT/);
  expect(texts[0]).not.toContain('Download PDF');
  // Chromium can emit the Roman footer before the heading in PDF text order.
  expect(texts[1]).toMatch(/^(?:i )?DECLARATION/);
  return { first: texts[0], pageBox };
}

test('legacy bookmarks, browser history and the single preview action', async ({ page }) => {
  await page.goto('/index.html#start');
  await expect(page).toHaveURL('/');
  await page.locator('#start-college').click();
  await expect(page).toHaveURL('/editor/');
  await page.locator('.side-link').filter({ hasText: 'Review' }).click();
  await expect(page.getByRole('button', { name: /preview/i })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /download pdf/i })).toHaveCount(0);
  await expect(page.getByText('Download PDF')).not.toBeVisible();
  await page.goBack();
  await expect(page.locator('#sec-details')).toBeVisible();
  await page.goForward();
  await expect(page.locator('#sec-review')).toBeVisible();
  await page.reload();
  await expect(page.locator('#sec-review')).toBeVisible();
  await page.locator('#btn-preview').click();
  await expect(page.locator('#prompt-items li')).toHaveCount(4);
  await page.getByRole('button', { name: 'Edit details' }).click();
  await expect(page.locator('#sec-details')).toBeVisible();
  await page.goto('/index.html#sec-generate');
  await expect(page).toHaveURL('/editor/');
  await expect(page.locator('#sec-review')).toBeVisible();
});

test('a malformed draft and section removal use in-page dialogs', async ({ page }) => {
  await page.locator('#input-import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('dialog')).toContainText('Couldn’t open');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.locator('#start-college').click();
  await page.locator('.side-link').filter({ hasText: '1. Introduction' }).click();
  const section = page.locator('.sub-block').first();
  await section.locator('.rte-body').fill('Keep this section.');
  await section.getByTitle('Remove this section').click();
  await expect(page.getByRole('dialog')).toContainText('Remove section 1.1?');
  await page.keyboard.press('Escape');
  await expect(section.locator('.rte-body')).toHaveText('Keep this section.');
  await section.getByTitle('Remove this section').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Keep this section.')).toHaveCount(0);
});

for (const source of ['DOCX', 'TXT', 'JSON', 'manual']) {
  test(source + ' format produces a single cover before the declaration', async ({ page }) => {
    const input = page.locator('#guidelines input');
    if (source === 'manual') await page.locator('#manual').click();
    if (source === 'DOCX') await input.setInputFiles('tests/fixtures/guidelines.docx');
    if (source === 'TXT') await input.setInputFiles({ name: 'rules.txt', mimeType: 'text/plain', buffer: Buffer.from('Arial, A4, 1.5 line spacing') });
    if (source === 'JSON') await input.setInputFiles({ name: 'format.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1,"college":"Test College"}') });
    if (source === 'JSON') await expect(page.getByLabel('College name')).toHaveValue('Test College');
    if (source === 'DOCX' || source === 'TXT') await expect(page.locator('.found')).toContainText('Arial');
    await expect(page.locator('#sec-format')).toBeVisible();
    const popup = page.waitForEvent('popup');
    await page.locator('#btn-preview').click();
    await page.getByRole('button', { name: 'Preview anyway' }).click();
    const preview = await popup;
    await checkCover(preview);
    await preview.setViewportSize({ width: 360, height: 800 });
    await expect(preview.getByRole('button', { name: 'Download PDF' })).toBeInViewport();
    await expect.poll(() => preview.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
}
