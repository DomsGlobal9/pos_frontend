/**
 * verify-connections-ui -- the owner's Connections screen, in real Chrome. Phase 12.
 *
 *     (backend on 4007, frontend on 5175, local database running)
 *     node scripts/verify-connections-ui.mjs [screenshot-folder]
 *
 * The owner half runs against a second backend on 4008 with DEV_ACTOR=dev-owner and background jobs
 * off, as the other UI suites do. A key made on the screen is then USED against the real API; an
 * address added on the screen is tested against a real receiving server; files are really chosen
 * and really downloaded.
 */
import { spawn, execSync, execFileSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';

import { WEB, API as API_BASE, call as signedCall, signIn, answerAsked, pickDate } from './lib/pos.mjs';
const OWN = 'owner';
const SHOTS = process.argv[2] ?? null;
const run = Math.random().toString(16).slice(2, 8).toUpperCase();

let passed = 0;
let failed = 0;
const ok = (name, condition, detail = '') => {
  if (condition) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

const helper = path.join(os.tmpdir(), `pos-conn-db-${Date.now()}.cjs`);
fs.writeFileSync(helper, `
const { PrismaClient } = require('D:/villy/pos/backend/node_modules/@prisma/client');
const p = new PrismaClient();
const [cmd, a] = process.argv.slice(2);
(async () => {
  let out;
  if (cmd === 'item') out = await p.item.findFirst({ where: { clientId: 'dev-shop', code: a }, select: { code: true, name: true, pricePaise: true, taxRate: true, cachedQty: true } });
  if (cmd === 'cleanup') {
    await p.item.deleteMany({ where: { clientId: 'dev-shop', code: { startsWith: a } } });
    const eps = await p.webhookEndpoint.findMany({ where: { clientId: 'dev-shop', name: { contains: a } }, select: { id: true } });
    await p.webhookDelivery.deleteMany({ where: { endpointId: { in: eps.map(e => e.id) } } });
    await p.webhookEndpoint.deleteMany({ where: { id: { in: eps.map(e => e.id) } } });
    out = await p.apiKey.deleteMany({ where: { clientId: 'dev-shop', name: { contains: a } } });
  }
  process.stdout.write(JSON.stringify(out ?? null));
  await p.$disconnect();
})();
`);
const db = (...args) => JSON.parse(execFileSync('node', [helper, ...args], { cwd: 'D:/villy/pos/backend', encoding: 'utf8' }));

const stop = () => {  try { fs.unlinkSync(helper); } catch {} };
process.on('exit', stop);

// The shop's own software, receiving updates.
const hook = { got: [], answer: 200 };
const rx = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => (raw += c));
  req.on('end', () => { hook.got.push({ headers: req.headers, body: raw }); res.writeHead(hook.answer); res.end('ok'); });
});
await new Promise(r => rx.listen(0, '127.0.0.1', r));
const hookUrl = `http://127.0.0.1:${rx.address().port}/pos`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
await signIn(page, 'cashier');
const answers = answerAsked(page, { autoConfirm: true })   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const noRawErrors = (t) => !/\b(40\d|50\d)\b(?!\))|undefined|Error:|ECONN|stack/i.test(t);

console.log('\nverify-connections-ui\n');
try {
  // ============================================================================================
  console.log('a cashier');
  // ============================================================================================
  await page.goto(`${WEB}/more`, { waitUntil: 'networkidle' });
  ok('More has Connections, live', await page.getByRole('link', { name: /Connections/ }).isVisible());
  await page.goto(`${WEB}/connections`, { waitUntil: 'networkidle' });
  await page.getByText('Only the owner can set up connections').waitFor();
  ok('a cashier is told it is for the owner, and sees no keys or files', !(await text()).includes('New key') && !(await text()).includes('Choose file'));

  // ============================================================================================
  console.log('\nthe owner: keys');
  // ============================================================================================
  await signIn(page, 'owner');
  await page.goto(`${WEB}/connections`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'New key' }).click();
  await page.getByLabel('Key name').fill(`Tally ${run}`);
  await page.getByRole('button', { name: 'Make key' }).click();
  const secret = page.locator('[data-secret]');
  await secret.waitFor();
  const key = await secret.innerText();
  ok('POS-API-001 a key is made and shown once, with a Copy button', key.startsWith('pos_live_') && await page.getByRole('button', { name: 'Copy' }).isVisible());
  await shot('p12-key-made');
  const today = new Date().toISOString().slice(0, 10);
  let r = await fetch(`${API_BASE}/integration/sales?from=${today}&to=${today}`, { headers: { authorization: `Bearer ${key}` } });
  ok('the key works against the real API', r.status === 200);
  await page.getByRole('button', { name: 'Done' }).click();
  ok('afterwards only its start is shown', !(await text()).includes(key) && (await text()).includes(`Tally ${run}`) && (await text()).includes('Read sales and bills'));
  await page.locator('li', { hasText: `Tally ${run}` }).getByRole('button', { name: 'Stop this key' }).click();
  await page.getByText('Key stopped.').waitFor();
  r = await fetch(`${API_BASE}/integration/sales?from=${today}&to=${today}`, { headers: { authorization: `Bearer ${key}` } });
  ok('Stop this key: the software is refused at once', r.status === 401);

  // ============================================================================================
  console.log('\nthe owner: sending updates');
  // ============================================================================================
  await page.getByRole('button', { name: 'Add address' }).click();
  await page.getByLabel('Address name').fill(`Bridge ${run}`);
  await page.getByLabel('Address', { exact: true }).fill('tally bridge');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText(/not a web address/).waitFor();
  ok('a wrong address: said in words', true);
  await page.getByLabel('Address', { exact: true }).fill(hookUrl);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  if (process.env.POS_PRODUCTION === '1') {
    // Production mode: a plain-http address inside this machine must be refused.
    ok('PRODUCTION: an http address inside this computer is refused (no way into our own network)',
      await page.getByText(/must start with https|private network/).first().waitFor({ timeout: 20_000 }).then(() => true, () => false));
    await page.getByRole('button', { name: 'Cancel' }).first().click();
  } else {
  await secret.waitFor();
  const whsec = await secret.innerText();
  ok('added: the signing secret shown once', whsec.startsWith('whsec_'));
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.locator(`[data-hook="Bridge ${run}"]`);
  ok('listed with what it is sent', /sales, day close/.test(await row.innerText()) && (await row.innerText()).includes('Nothing sent yet'));

  hook.got = [];
  await row.getByRole('button', { name: 'Test' }).click();
  await page.getByText('Your software received the test.').waitFor();
  ok('Test: their software really received it', hook.got.length === 1 && JSON.parse(hook.got[0].body).type === 'ping' && /^v1=/.test(hook.got[0].headers['x-scaleezy-signature'] ?? ''));
  await row.getByText(/Working/).waitFor();
  ok('and the address shows as working', true);
  await row.getByRole('button', { name: 'History' }).click();
  await row.getByText('Received.').waitFor();
  ok('History says what happened, in words', /Test/.test(await row.innerText()));
  await shot('p12-updates');

  hook.answer = 500;
  await row.getByRole('button', { name: 'Test' }).click();
  await page.getByText(/answered with an error \(500\)\. Nothing else is affected\./).waitFor();
  ok('their software broken: said plainly, nothing else affected', noRawErrors((await page.locator('[role="status"]').allInnerTexts()).join(' ')));
  hook.answer = 200;
  await row.getByRole('button', { name: 'Pause' }).click();
  await row.getByText('Paused').waitFor();
  ok('Pause', true);
  await row.getByRole('button', { name: 'Resume' }).click();
  await row.getByRole('button', { name: 'Remove' }).click();
  await row.waitFor({ state: 'detached' });
  ok('Remove', !(await text()).includes(`Bridge ${run}`));

  } // end of the webhook section (skipped in production mode: it needs a public https receiver)

  // ============================================================================================
  console.log('\nthe owner: items from Excel');
  // ============================================================================================
  const code = (n) => `UI${run}-${n}`;
  const good = `Item Code,Item Name,MRP,GST %,Qty\r\n${code(1)},"Silk saree, maroon",12999,5,4\r\n${code(2)},Cotton saree,"1,299.00",5,10\r\n`;
  const fileInput = page.getByLabel('Item file');
  await fileInput.setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFF' + good) });
  await page.locator('[data-import-check]').waitFor();
  let t = await text();
  ok('a sheet is checked first: 2 new, nothing to fix', /New\s*2/.test(t) && /To fix\s*0/.test(t));
  ok('nothing saved by checking', db('item', code(1)) === null);
  await page.getByRole('button', { name: 'Import 2 items' }).click();
  await page.getByText('2 items saved.').waitFor();
  const saved = db('item', code(1));
  ok('imported as the sheet says', saved?.name === 'Silk saree, maroon' && saved?.pricePaise === 1299900 && saved?.cachedQty === 4, JSON.stringify(saved));

  const bad = `code,name,price,gst\r\n${code(3)},,500,5\r\n${code(4)},Thing,abc,7\r\n`;
  await fileInput.setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(bad) });
  await page.getByText('Fix these in your sheet').waitFor();
  t = await text();
  ok('a sheet with mistakes: every one by row, in words', t.includes('Row 2: the name is missing') && /Row 3: "abc" is not a price.*GST 7%/.test(t));
  ok('and no Import button until it is fixed', !(await page.getByRole('button', { name: /^Import \d/ }).count()));
  await shot('p12-import-problems');
  await fileInput.setInputFiles({ name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('xx') });
  await page.getByText(/Save As \.xlsx or \.csv/).waitFor();
  ok('an old .xls: told what to do', true);

  // ============================================================================================
  console.log('\nsales for the accountant');
  // ============================================================================================
  const [xl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  const xlPath = await xl.path();
  const xlBuf = fs.readFileSync(xlPath);
  ok('Download Excel: a real .xlsx', /^sales-\d{4}-\d{2}-01-to-\d{4}-\d{2}-\d{2}\.xlsx$/.test(xl.suggestedFilename()) && xlBuf.subarray(0, 2).toString() === 'PK', xl.suggestedFilename());
  const [cv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = fs.readFileSync(await cv.path(), 'utf8');
  ok('Download CSV: headings an accountant reads', csv.startsWith('\uFEFFDate,Time,Type,Number,Against bill,Customer'));
  await pickDate(page.getByLabel('From'), '2026-09-20');
  await pickDate(page.getByLabel('To'), '2026-09-10');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  await page.getByText('The end date is before the start date.').waitFor();
  ok('dates the wrong way round: said, nothing downloaded', true);

  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet'], [1366, 900, 'desktop']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    ok(`fits a ${name} with no sideways scroll`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    if (name === 'phone') await shot('p12-connections-phone');
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(`${WEB}/connections`, { waitUntil: 'networkidle' });
  await shot('p12-connections');
  ok('no raw errors anywhere on the screen', noRawErrors(await text()));
} finally {
  db('cleanup', `UI${run}`);
  db('cleanup', run);
  rx.close();
  await browser.close();
}

console.log(`\n${passed} passed, ${failed} failed\n`);
stop();
process.exit(failed ? 1 : 0);
