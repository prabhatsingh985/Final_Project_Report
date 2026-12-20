import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const storageKey = 'project-report-maker.draft.v1';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#start-college')).toBeEnabled();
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
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#draft-menu summary').click();
  await page.locator('#btn-reset').click();
  await expect(page.getByLabel('Project title')).toHaveValue('');
  await page.locator('#input-import').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: saved });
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
  await page.locator('#btn-generate-top').click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: /Preview my report/ }).click();
  const preview = await popup;
  await expect(preview.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(preview.locator('.tp-title').first()).toHaveText('Campus map');
  await expect(preview.locator('.title-page').first()).toHaveCSS('text-align', 'center');
  await expect(preview.locator('.tp-logo').first()).toHaveCSS('height', '96px');
  await expect(preview.locator('.pagedjs_page .fig figcaption').first()).toContainText('Figure 1.1');
  await expect(preview.locator('[data-pg-for]').first()).not.toBeEmpty();
  expect(await preview.locator('.pagedjs_page').count()).toBeGreaterThan(10);
  const pdf = await preview.pdf({ preferCSSPageSize: true });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
});

test('read PDF guidelines on demand and pass custom settings to the preview', async ({ page, context }) => {
  const sample = await context.newPage();
  await sample.setContent('<p>Use Arial, 12 pt, with 1.5 line spacing. Paper size A4.</p>');
  const buffer = await sample.pdf();
  await sample.close();
  await page.locator('#guidelines input').setInputFiles({ name: 'guideline.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('.found')).toContainText('Arial');
  await page.getByLabel('College name').fill('City Institute of Technology');
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  await page.locator('.step-nav .primary').click();
  await expect(page.getByRole('combobox', { name: 'College', exact: true }).locator('option:checked')).toContainText('City Institute');
  await page.getByLabel('Project title').fill('Custom report');
  await expect(page.locator('#save-status')).toHaveText('✓ Saved');
  // Same-tab fallback if pop-ups are blocked.
  await page.goto('/report.html?t=1');
  await expect(page.locator('.rp-toolbar')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.tp-title').first()).toHaveText('Custom report');
  await expect(page.locator('.title-page').first()).toContainText(/City Institute/i);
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
  await page.locator('header a').click();
  await page.locator('#guidelines input').setInputFiles({
    name: 'format.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1,"college":"Test College"}'),
  });
  await expect(page.getByLabel('College name')).toHaveValue('Test College');
});
