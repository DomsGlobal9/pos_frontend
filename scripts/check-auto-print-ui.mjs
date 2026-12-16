/**
 * check-auto-print-ui (16 Dec, owner: "when a printer is connected it should print automatically") -- a till a manager
 * set to "Print each bill by itself" prints the original the moment a sale is completed, through Print (counted as
 * copy 1), once; a till left as it was prints nothing by itself; opening the bill again later never prints it again.
 * The browser's print is stood in for, so nothing reaches a real printer.
 *
 *     node scripts/check-auto-print-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, eq, finish, fits, db } from './lib/pos.mjs';

console.log('\ncheck-auto-print-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
// Every print counted, none printed. Kept in the tab's session, so it adds up across page loads.
await page.addInitScript(() => { window.print = () => sessionStorage.setItem('printed', String(Number(sessionStorage.getItem('printed') ?? 0) + 1)); });
const printed = () => page.evaluate(() => Number(sessionStorage.getItem('printed') ?? 0));
const marks = [];
page.on('request', r => { if (/\/bills\/[^/]+\/printed$/.test(r.url()) && r.method() === 'POST') marks.push(r.url()); });

const sell = async () => {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  const find = page.getByLabel('Find an item');
  await find.fill('COT-011'); await find.press('Enter');
  await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Take payment', exact: true }).click();
  await page.getByRole('button', { name: 'Complete sale', exact: true }).click();
  await page.getByRole('button', { name: /Next sale/ }).waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1_200);
};
const me = () => page.evaluate(() => JSON.parse(localStorage.getItem('pos.device.v1') ?? '{}').id);

try {
  await signIn(page, 'owner', '/devices');
  await page.getByText('This device').waitFor({ timeout: 10_000 });
  const id = await me();
  await call('owner', 'PATCH', `/devices/${id}`, { autoPrint: false });
  await page.reload({ waitUntil: 'networkidle' });

  // ---- left as it is: nothing prints by itself ------------------------------------------------------------
  await sell();
  eq('a till not set to print: the sale completes and nothing prints by itself', await printed(), 0);
  await page.getByRole('button', { name: /Next sale/ }).click();

  // ---- the manager sets it on Devices ---------------------------------------------------------------------
  await page.goto(`${WEB}/devices`, { waitUntil: 'networkidle' });
  const row = page.locator('li').filter({ hasText: 'This device' });
  await row.getByRole('button', { name: 'Change' }).click();
  await row.getByRole('button', { name: 'Print each bill by itself' }).click();
  ok('choosing it says how to stop Chrome\'s print box', await row.getByText(/print shortcut/).isVisible());
  await row.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved.').first().waitFor({ timeout: 5_000 });
  ok('the device list says it prints each bill', await page.locator('li').filter({ hasText: 'This device' }).getByText(/prints each bill/).isVisible());
  ok('...and it is kept on the server', (await call('owner', 'GET', '/devices')).devices.find(d => d.id === id)?.autoPrint === true);

  // ---- a sale on that till prints itself, once, as the original -------------------------------------------
  const before = marks.length;
  await sell();
  eq('the sale is completed and the bill prints by itself, once', await printed(), 1);
  eq('...through Print, so it is counted as copy 1 (the original)', marks.length - before, 1);
  ok('...and the paper is not marked DUPLICATE', (await page.getByText(/DUPLICATE/).count()) === 0);
  await page.waitForTimeout(800);
  eq('...not twice', await printed(), 1);

  // ---- opened again from Bills: never prints by itself --------------------------------------------------
  await page.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await page.locator('[data-bill]').first().click();
  await page.getByRole('button', { name: /^Print/ }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1_000);
  eq('opening the bill again later does not print it again', await printed(), 1);
  ok('...and a reprint pressed there says DUPLICATE', await (async () => { await page.getByRole('button', { name: /^Print/ }).click(); await page.waitForTimeout(400); return (await page.getByText(/DUPLICATE/).count()) > 0 && (await printed()) === 2; })());

  // ---- the line drops: the sale is kept on the till, and its bill still prints -------------------------
  {
    const was = await printed();
    await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
    const find = page.getByLabel('Find an item');
    await find.fill('COT-011'); await find.press('Enter');
    await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 });
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Take payment', exact: true }).click();
    await page.getByRole('button', { name: 'Complete sale', exact: true }).click();
    await page.getByRole('button', { name: /Next sale/ }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(1_200);
    // Kept on the till with no bill number yet: the server numbers it when the line is back, and a GST bill is never
    // printed without its number. It is printed from Bills once it is sent.
    eq('internet off: the sale is kept on the till, and nothing prints until it has its bill number', await printed(), was);
    await page.context().setOffline(false);
    await page.getByRole('button', { name: /Next sale/ }).click();
    await page.waitForTimeout(500);
  }

  // ---- where it must never print by itself ---------------------------------------------------------------
  {
    const was = await printed();
    const token = db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop', receiptToken: { not: null } }, orderBy: { createdAt: 'desc' }, select: { receiptToken: true } }))?.receiptToken;`);
    if (token) {
      await page.goto(`${WEB}/r/${token}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1_000);
      eq('the customer\'s own receipt page (opened from the QR) never prints by itself', await printed(), was);
    } else ok('(a bill with a customer link to open)', false);
    await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
    const find = page.getByLabel('Find an item');
    await find.fill('COT-011'); await find.press('Enter');
    await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Estimate' }).click();
    await page.waitForTimeout(1_000);
    eq('an estimate never prints by itself: it is not a bill', await printed(), was);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Clear bill' }).click();
    await page.getByRole('button', { name: 'Clear bill' }).last().click();
  }

  // ---- the setting on a phone and a tablet ---------------------------------------------------------------
  await page.goto(`${WEB}/devices`, { waitUntil: 'networkidle' });
  await page.locator('li').filter({ hasText: 'This device' }).getByRole('button', { name: 'Change' }).click();
  await fits(page, 'the Devices setting, open');
  await page.setViewportSize({ width: 1366, height: 900 });

  // ---- switched off again --------------------------------------------------------------------------------
  await call('owner', 'PATCH', `/devices/${id}`, { autoPrint: false });
  await page.goto(`${WEB}/devices`, { waitUntil: 'networkidle' });     // the till learns it at its next check-in
  await page.waitForTimeout(600);
  await sell();
  eq('switched off: the next sale prints nothing by itself', await printed(), 2);
} catch (e) {
  ok('the run finished', false, e.stack);
} finally {
  await browser.close();
}
finish();
