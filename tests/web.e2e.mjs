import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

let server, browser, endpoint;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.ttf': 'font/ttf', '.css': 'text/css', '.ico': 'image/x-icon' };
before(async () => {
  server = createServer(async (req, res) => {
    const route = normalize(new URL(req.url, 'http://localhost').pathname).replace(/^[/\\]/, '');
    const path = extname(route) ? route : 'index.html';
    try {
      res.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
      res.end(await readFile(join('dist',path)));
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  endpoint = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
});
after(async () => { await browser?.close(); await new Promise((resolve) => server?.close(resolve) ?? resolve()); });

test('desktop reads reports and saves an expense offline through reload', async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 950 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(endpoint);
  await page.getByText('Monthly overview', { exact: true }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Monthly overview', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByRole('textbox', { name: 'Amount in INR' }).fill('105.25');
  await page.getByRole('button', { name: 'Transport / Petrol', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note (optional)' }).fill('Offline smoke test');
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await page.getByText('Entry saved. Add the next one using the same date.').waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Amount in INR' }).inputValue(), '');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.goto(endpoint + '/activity', { waitUntil: 'domcontentloaded' });
  const entry = page.getByText('Offline smoke test', { exact: true });
  await entry.waitFor();
  const row = page.locator('div').filter({ has: entry }).filter({ has: page.getByRole('button', { name: 'Delete', exact: true }) }).last();
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await entry.waitFor();
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('button', { name: 'Trash', exact: true }).click();
  await entry.waitFor();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByText('Trash is empty.').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
test('narrow web layout exposes every primary destination', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
  await page.goto(endpoint);
  await page.getByText('Monthly overview', { exact: true }).waitFor({ timeout: 10000 });
  const overviewSpending = page.getByText('Total spending', { exact: true });
  await overviewSpending.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await page.getByRole('textbox', { name: 'Amount in INR' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const saveEntry = await page.getByRole('button', { name: 'Save entry', exact: true }).boundingBox();
  assert.ok(saveEntry && saveEntry.y + saveEntry.height <= 800, 'Save entry stays in the phone viewport');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('tab', { name: 'Budgets', exact: true }).click();
  await page.getByText('Set my monthly limit').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Saved items', exact: true }).click();
  await page.getByRole('button', { name: 'Add saved item' }).waitFor();
  await page.close();
});

test('Appearance applies light, dark and device themes and remembers the choice', async () => {
  const page = await browser.newPage({ colorScheme: 'light' });
  await page.goto(endpoint + '/settings');
  const heading = page.getByRole('heading', { name: 'Settings', exact: true });
  const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
  const choose = (name) => page.getByRole('button', { name, exact: true }).click();
  const ink = () => heading.evaluate((node) => getComputedStyle(node).color);
  await appearance.click();
  const lightInk = await ink();
  await choose('Dark');
  const darkInk = await ink();
  assert.notEqual(darkInk, lightInk);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await appearance.click();
  assert.equal(await ink(), darkInk);
  await choose('Light');
  assert.equal(await ink(), lightInk);
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await ink(), lightInk);
  await choose('Follow device');
  assert.equal(await ink(), darkInk);
  await page.close();
});

test('pins, bill review, duplicate confirmation, budget drill-down and CSV are available from the UI', async () => {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1200, height: 900 } });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(endpoint);
  await button('Pin saved items').click();
  const petrol = page.getByText('Petrol', { exact: true });
  const item = page.locator('div').filter({ has: petrol }).filter({ has: button('Edit') }).last();
  await item.getByRole('button', { name: 'Pin to Overview', exact: true }).click();
  await item.getByRole('button', { name: 'Unpin from Overview', exact: true }).waitFor();
  await page.goto(endpoint);
  await button('Petrol').click();
  const amount = page.getByRole('textbox', { name: 'Amount in INR' });
  const note = page.getByRole('textbox', { name: 'Note (optional)' });
  assert.equal(await note.inputValue(), 'Petrol');
  await amount.fill('359.77');
  await button('Save and add another').click();
  await page.getByText('Entry saved. Add the next one using the same date.').waitFor();
  await amount.fill('359.77');
  await button('Save entry').click();
  await page.getByText('Possible duplicate', { exact: false }).waitFor();
  await button('Save anyway').click();
  await button('Review Home internet').click();
  assert.equal(await amount.inputValue(), '799');
  await amount.fill('815.50');
  await button('Confirm expense').click();
  await button('See expenses').first().click();
  await button('Clear budget filter').waitFor();
  await page.getByText('Groceries', { exact: true }).filter({ visible: true }).last().waitFor();
  assert.equal(await page.getByText('Lunch', { exact: true }).count(), 0);
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await button('Workspace').click();
  await page.getByText('Backup status is unavailable in the sample workspace.', { exact: true }).waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), button('Export CSV').click()]);
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(download.suggestedFilename(), /^expense-ledger-.*\.csv$/);
  assert.equal(csv.split('359.77').length - 1, 2);
  assert.match(csv, /815\.50/);
  assert.doesNotMatch(csv, /Home internet/);
  await page.close();
});
