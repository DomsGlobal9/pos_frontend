/**
 * check-popups-ui -- every popup on the till fits the screen, at a small laptop and a phone (seen 9 Oct:
 * the Customer box and the More menu ran off the bottom of a laptop). On a computer the bottom sheets sit
 * in the middle. Opens each one for real and measures it.
 *
 *     node scripts/check-popups-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually, call } from './lib/pos.mjs';

// The customer the sheets pick (a run of another suite can erase it): made again if it is gone.
await call('owner', 'POST', '/customers', { phone: '9876500101', name: 'Popup check customer' }).catch(() => {});

console.log('\ncheck-popups-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const SIZES = [['laptop', { width: 1366, height: 768 }], ['phone', { width: 390, height: 844 }]];

async function fits(page, label, dialogName, { centred = false } = {}) {
  const d = page.getByRole('dialog', { name: dialogName }).last();
  await d.waitFor({ timeout: 10_000 });
  const box = await d.locator('xpath=./*[not(self::style)]').first().boundingBox();
  const vp = page.viewportSize();
  const inside = box && box.y >= 0 && box.x >= -1 && box.y + box.height <= vp.height + 1 && box.x + box.width <= vp.width + 1;
  const middle = !centred || (box.y > 8 && vp.height - (box.y + box.height) > 8);
  ok(`${label}: fits the screen${centred ? ', in the middle' : ''}`, inside && middle, JSON.stringify({ box, vp }));
  await shot(page, label);
}
// A picture of each, to look at by eye: fitting is not the same as looking right.
const shot = (page, label) => page.screenshot({ path: `${SHOTS}/${label.replace(/[^a-z0-9]+/gi, '-')}.png` });
const SHOTS = 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-pos/65732035-50b3-4e11-a64d-7cbde1d12037/scratchpad/popups';
const close = (page) => page.keyboard.press('Escape').catch(() => {});

for (const [size, viewport] of SIZES) {
  const page = await browser.newPage({ viewport });
  const lines = () => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
  await signIn(page, 'cashier', '/sell');
  // A full bill: five items, so the boxes are as tall as they get.
  for (const code of ['COT-011', 'BLO-101', 'KAN-001', 'DUP-201', 'COT-010']) {
    const n = await lines();
    await page.getByLabel('Find an item').fill(code);
    await page.getByLabel('Find an item').press('Enter');
    await eventually(async () => (await lines()) > n, 20_000).catch(() => {});
  }
  const laptop = size === 'laptop';

  await page.getByRole('button', { name: 'Add customer' }).first().click();
  await fits(page, `${size} · Customer`, 'Customer', { centred: laptop });
  await page.getByRole('dialog', { name: 'Customer' }).getByRole('button', { name: 'Skip' }).click();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await fits(page, `${size} · More for this bill`, 'More actions');
  await page.getByRole('button', { name: 'Parked bills' }).click();
  await fits(page, `${size} · Parked bills`, 'Parked bills', { centred: laptop });
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Keep for customer' }).click();
  await page.getByLabel('Customer phone number').fill('9876500101');
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByRole('button', { name: /^Use / }).first().click();
  await fits(page, `${size} · Keep for customer`, 'Keep for customer');
  await close(page);
  await page.getByRole('dialog', { name: 'Keep for customer' }).getByRole('button', { name: /Cancel|Back|Close/ }).first().click().catch(() => {});

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Estimate' }).click();
  await page.waitForTimeout(500);
  const est = page.getByRole('dialog').last();
  const ebox = await est.locator('xpath=./*[not(self::style)]').first().boundingBox();
  ok(`${size} · Estimate: fits the screen`, ebox && ebox.y >= 0 && ebox.y + ebox.height <= viewport.height + 1, JSON.stringify(ebox));
  await shot(page, `${size} · Estimate`);
  await est.getByRole('button', { name: 'Close' }).first().click().catch(() => close(page));

  await page.getByRole('button', { name: 'Take payment' }).click();
  await fits(page, `${size} · Take payment`, 'Take payment');
  const stray = [];
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press(i < 12 ? 'Tab' : 'Shift+Tab');
    if (!(await page.evaluate(() => !!document.activeElement.closest('[role="dialog"]')))) stray.push(i);
  }
  ok(`${size} · Tab and Shift+Tab stay inside Take payment`, stray.length === 0, JSON.stringify(stray));
  // A saree scanned with the payment box open: never a 16-digit amount, never a sale without it.
  await page.getByLabel('Amount for payment 1').focus();
  await page.keyboard.type('8901234599991', { delay: 5 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  ok(`${size} · a scan into the amount empties it, says why, completes nothing`,
    (await page.getByLabel('Amount for payment 1').inputValue()) === '' &&
    await page.getByRole('dialog', { name: 'Take payment' }).isVisible() &&
    (await page.getByText('That was a barcode. To add an item, press Back first.').count()) > 0);
  // Split shows only while some is still to pay: part in each.
  for (let i = 0; i < 2; i++) {
    await page.getByRole('dialog', { name: 'Take payment' }).getByLabel('Amount').last().fill('5000');
    await page.getByRole('button', { name: 'Split — add another payment' }).click();
  }
  ok(`${size} · split really made three payments`, (await page.getByRole('dialog', { name: 'Take payment' }).getByLabel('Amount').count()) === 3);
  await fits(page, `${size} · Take payment, split three ways`, 'Take payment');
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Sell on credit' }).click();
  await page.getByRole('button', { name: /^Use / }).first().click().catch(() => {});
  await page.getByRole('button', { name: 'Sell on credit' }).last().click().catch(() => {});
  await fits(page, `${size} · Manager approval`, 'Manager approval');
  await page.getByRole('dialog', { name: 'Manager approval' }).getByRole('button', { name: 'Back' }).click();
  await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Back' }).click().catch(() => {});

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  const ask = page.getByRole('dialog').last();
  const abox = await ask.locator('xpath=./*[not(self::style)]').first().boundingBox();
  ok(`${size} · Clear this bill?: fits the screen`, abox && abox.y >= 0 && abox.y + abox.height <= viewport.height + 1, JSON.stringify(abox));
  await shot(page, `${size} · Clear this bill`);
  await close(page);

  // Typed questions: money off, a coupon.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: /^(Change discount|Discount)$/ }).click();
  await fits(page, `${size} · Money off the whole bill`, 'Money off the whole bill');
  await close(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  if (await page.getByRole('button', { name: /^Coupon/ }).count()) {
    await page.getByRole('button', { name: /^Coupon/ }).click();
    await fits(page, `${size} · Coupon code`, 'Coupon code');
  }
  await close(page);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Clear bill' }).last().click();

  // The same saree in three: the chooser.
  await page.getByLabel('Find an item').fill('Kanchipuram');
  await page.getByRole('button', { name: /Kanchipuram silk saree/ }).first().click();
  await fits(page, `${size} · Choose a variant`, /^Choose /, { centred: laptop });
  await close(page);
  await page.getByLabel('Find an item').fill('');

  // The camera: headless has none, so this is the box saying so.
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await fits(page, `${size} · Scan with camera`, 'Scan with camera');
  await close(page);
  await page.getByRole('dialog', { name: 'Scan with camera' }).getByRole('button').first().click().catch(() => {});

  // The shift: cash in, close.
  // A manager: a cashier may not close a shift.
  await signIn(page, 'manager', '/shift');
  if (await page.getByRole('button', { name: 'Open shift' }).isVisible().catch(() => false)) {
    await page.getByLabel(/Opening cash|Cash in the drawer now/).fill('1000');
    await page.getByRole('button', { name: 'Open shift' }).click();
  }
  await page.getByRole('button', { name: 'Cash in', exact: true }).click();
  await fits(page, `${size} · Cash in`, 'Cash in');
  await page.getByRole('dialog', { name: 'Cash in' }).getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Close shift' }).click();
  await fits(page, `${size} · Close shift`, 'Close shift');
  await page.getByRole('dialog', { name: 'Close shift' }).getByRole('button', { name: 'Back' }).click();

  // Help search.
  await page.goto(`${WEB}/help`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').last().waitFor({ timeout: 5000 }).catch(async () => { await page.getByRole('button', { name: /search/i }).first().click(); });
  await fits(page, `${size} · Help search`, /search/i);
  await page.close();
}
await browser.close();
finish();
