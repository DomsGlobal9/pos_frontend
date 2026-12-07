/**
 * Consent is ticked at the counter (12 Nov, owner), for a new customer AND for one the till already
 * knows: on the real local server and database. Real clicks, so a tick that does not reach the server
 * shows up here.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-consent-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const phone = () => `9${String(Date.now()).slice(-9)}`;
const consentOf = async (p) => (await call('cashier', 'GET', `/customers/by-phone/${p}`))?.marketingConsent;
const openBox = async (p) => {
  // A fresh basket each time: the one before still has its customer on it.
  await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(p);
  // 25 Nov: no Look up button: the till looks by itself once the number is complete.
};
const tick = () => page.getByRole('checkbox', { name: /Happy to receive offers/ });

try {
  await signIn(page, 'cashier', '/sell');

  const fresh = phone();
  await openBox(fresh);
  await page.getByLabel('Customer name').fill('Consent New');
  await tick().check();
  await page.getByRole('button', { name: 'Add and use' }).click();
  await page.getByRole('button', { name: 'Add customer' }).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
  ok('a new customer ticked at the counter is saved as agreed', await consentOf(fresh) === true);

  const known = phone();
  await call('cashier', 'POST', '/customers', { phone: known, name: 'Consent Known' });
  ok('a known customer starts not agreed', await consentOf(known) === false);
  await openBox(known);
  ok('the counter box offers the tick for a known customer who has not agreed', await tick().waitFor({ timeout: 10_000 }).then(() => true, () => false));
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(800);
  ok('used without the tick: nothing changes', await consentOf(known) === false);

  await openBox(known);
  await tick().check();
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(1200);
  ok('ticked and used: now agreed', await consentOf(known) === true);
  ok('and the bill has them', await page.getByText('Consent Known').first().isVisible());

  await openBox(known);
  await page.getByRole('button', { name: /^Use / }).waitFor({ timeout: 10_000 });
  ok('once agreed, the tick is not offered again', (await tick().count()) === 0);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
