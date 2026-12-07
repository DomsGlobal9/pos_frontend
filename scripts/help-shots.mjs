/**
 * help-shots -- the till's guide pictures, taken from the real till in the LOCAL DEMO SHOP (Lakshmi Silks,
 * test data only, never a real shop) and saved as WebP into src/help/images/<section>/<page>/.
 * Same rings, sizes and format as Inventory's robot (inventory/PLAN-help/robot), so both guides look alike.
 *
 *     node scripts/help-shots.mjs                  every scene
 *     node scripts/help-shots.mjs make-a-bill upi  only scenes whose name contains one of these
 *
 * A mark that cannot find its button fails the scene loudly: that page is out of date.
 */
import fs from 'fs';
import path from 'path';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { createRequire } from 'module';
import { signIn, call, eventually, PEOPLE, choose } from './lib/pos.mjs';
const sharp = createRequire('D:/villy/api-super-admin/package.json')('sharp');

const IMAGES = 'src/help/images';
const DESK = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** Numbered green rings around elements -- Inventory's mark(), as is. targets: [[1, locator], ...] */
async function mark(page, targets) {
  const boxes = [];
  for (const [n, locator] of targets) {
    await locator.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error(`MISSING for mark ${n}: ${locator}`); });
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    boxes.push({ n, ...(await locator.boundingBox()) });
  }
  await page.evaluate((boxes) => {
    for (const b of boxes) {
      const ring = document.createElement('div');
      ring.className = '__help_mark';
      Object.assign(ring.style, { position: 'fixed', left: `${b.x - 5}px`, top: `${b.y - 5}px`, width: `${b.width + 10}px`, height: `${b.height + 10}px`, border: '2.5px solid #164B1E', borderRadius: '10px', boxShadow: '0 0 0 4px rgba(166,217,43,.45)', zIndex: 99999, pointerEvents: 'none' });
      const badge = document.createElement('div');
      badge.className = '__help_mark';
      badge.textContent = String(b.n);
      Object.assign(badge.style, { position: 'fixed', left: `${Math.min(b.x + b.width - 6, window.innerWidth - 28)}px`, top: `${Math.max(b.y - 16, 2)}px`, width: '24px', height: '24px', borderRadius: '50%', background: '#164B1E', color: '#fff', font: '700 13px/24px Inter, Segoe UI, sans-serif', textAlign: 'center', border: '2px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,.25)', zIndex: 100000, pointerEvents: 'none' });
      document.body.append(ring, badge);
    }
  }, boxes);
}

let written = 0;
/** clip: 'full' or a locator (that element plus padding). */
async function save(page, where, name, clip = 'full', pad = 16) {
  await page.waitForTimeout(400);
  // Hide only toasts -- a status message floating above the page -- never a panel that is part of it.
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    for (const e of document.querySelectorAll('[role="status"]')) {
      let box = e;
      while (box && box !== document.body && getComputedStyle(box).position !== 'fixed') box = box.parentElement;
      if (box && box !== document.body && !e.closest('[role="dialog"]')) (e.parentElement ?? e).style.visibility = 'hidden';
    }
  });
  const phone = (page.viewportSize()?.width ?? 1280) < 600;
  let options = {};
  if (clip !== 'full') {
    await clip.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(200);
    const b = await clip.boundingBox();
    const vp = page.viewportSize();
    const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
    options = { clip: { x, y, width: Math.min(vp.width - x, b.width + pad * 2), height: Math.min(vp.height - y, b.height + pad * 2) } };
  }
  const png = await page.screenshot(options);
  await page.evaluate(() => document.querySelectorAll('.__help_mark').forEach(e => e.remove()));
  const dir = path.join(IMAGES, where);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}${phone ? '-phone' : ''}.webp`);
  await sharp(png).resize({ width: phone ? 780 : 1400, withoutEnlargement: true }).webp({ quality: 75, effort: 6 }).toFile(file);
  written++;
  console.log(`    ${where}/${path.basename(file)}  ${Math.round(fs.statSync(file).size / 1024)} KB`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
async function open(role, url, size = DESK) {
  const context = await browser.newContext(size);
  const page = await context.newPage();
  await signIn(page, role, url);
  await page.waitForLoadState('networkidle').catch(() => {});
  return page;
}
const lines = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
async function scan(page, code) {
  const before = await lines(page);
  await page.getByLabel('Find an item').fill(code);
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines(page)) > before, 20_000);
}
async function clearBill(page) {
  if (await lines(page)) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Clear bill' }).click();
    await page.getByRole('button', { name: 'Clear bill' }).last().click();
  }
}
async function customer(page, phone) {
  await page.getByRole('button', { name: 'Add customer' }).first().click();
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByRole('button', { name: /^Use / }).first().click();
}
const dialog = (page, name) => page.getByRole('dialog', { name });
// The box inside a dialog, not its full-screen backdrop: the part of the screen that matters.
const panel = (page, name) => dialog(page, name).locator('xpath=./*').first();

// The demo shop's own details for the pictures: a demo UPI ID, an open shift, and two tidy customers.
await call('owner', 'PUT', '/shop/upi', { upiId: 'lakshmisilks@okaxis' }).catch(() => {});
const MEENA = '9876500101', KAVYA = '9876500102';
for (const [phone, name] of [[MEENA, 'Meena Rao'], [KAVYA, 'Kavya Iyer']]) await call('owner', 'POST', '/customers', { phone, name }).catch(() => {});

const SCENES = {
  async 'shift'() { await SCENES['shift-again'](); },

  async 'find-your-way'() {
    const page = await open('owner', '/');
    await mark(page, [[1, page.getByRole('link', { name: /Sell/ }).first()], [2, page.getByText(/All saved/).first()], [3, page.getByRole('link', { name: 'Help for this screen' })]]);
    await save(page, 'start/find-your-way', '1-around');
  },

  async 'make-a-bill'() {
    for (const size of [DESK, PHONE]) {
      const page = await open('cashier', '/sell', size);
      await clearBill(page);
      await mark(page, [[1, page.getByLabel('Find an item')], [2, page.getByRole('button', { name: 'Scan with camera' })]]);
      await save(page, 'selling/make-a-bill', '1-find-item');
      await scan(page, 'COT-011');
      await scan(page, 'BLO-101');
      if (size === DESK) {
        await mark(page, [[1, page.getByRole('button', { name: 'One more' }).first()], [2, page.getByRole('button', { name: /Change the price of/ }).first()], [3, page.getByRole('button', { name: 'Remove' }).first()]]);
        await save(page, 'selling/make-a-bill', '2-lines');
        await choose(page.getByLabel('Served by'), { label: PEOPLE.senior.name });
        await mark(page, [[1, page.getByRole('button', { name: 'Add customer' })], [2, page.getByLabel('Served by')], [3, page.getByRole('button', { name: 'Take payment' })]]);
        await save(page, 'selling/make-a-bill', '3-customer-served-by');
      }
      await page.getByRole('button', { name: 'Take payment' }).click();
      await page.getByRole('button', { name: 'Exact' }).waitFor();
      await mark(page, [[1, page.getByRole('button', { name: 'Cash' })], [2, page.getByRole('button', { name: 'Exact' })], [3, page.getByRole('button', { name: 'Complete sale' })]]);
      await save(page, 'selling/make-a-bill', '4-take-payment', size === DESK ? panel(page, 'Take payment') : 'full');
      await page.getByRole('button', { name: 'Exact' }).click();
      await page.getByRole('button', { name: 'Complete sale' }).click();
      await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 20_000 });
      if (size === DESK) {
        await mark(page, [[1, page.getByRole('button', { name: 'Print' })], [2, page.getByRole('link', { name: 'PDF' })], [3, page.getByRole('button', { name: 'Next sale' })]]);
        await save(page, 'selling/make-a-bill', '5-the-bill');
        const r = page.locator('.receipt').first();
        await mark(page, [[1, r.getByText('Taxable value')], [2, r.getByText(/^CGST/).first()], [3, r.getByText(/^SGST/).first()]]);
        await save(page, 'gst/which-bill', '1-tax-invoice', r);
        await page.getByRole('button', { name: 'Next sale' }).click();
        await scan(page, 'COT-011');
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByText('More for this bill').waitFor();
        await save(page, 'selling/make-a-bill', '6-more', page.getByText('More for this bill').locator('xpath=ancestor::div[2]'));
        await page.getByRole('button', { name: 'Close' }).first().click();
        await clearBill(page);
      }
      await page.context().close();
    }
  },

  async 'pay'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    await scan(page, 'COT-011');
    await page.getByRole('button', { name: 'Take payment' }).click();
    await page.getByRole('button', { name: 'UPI' }).click();
    await page.getByLabel('UPI reference').waitFor();
    await mark(page, [[1, page.getByRole('button', { name: 'UPI' })], [2, page.getByLabel('UPI reference')], [3, page.getByText('Not confirmed yet', { exact: true })]]);
    await save(page, 'payments/upi', '1-upi', panel(page, 'Take payment'));
    await page.getByRole('button', { name: 'Card' }).click();
    await mark(page, [[1, page.getByRole('button', { name: 'Card' })], [2, page.getByLabel('Card last 4 digits')], [3, page.getByLabel('Card approval code')]]);
    await save(page, 'payments/card-machine', '1-card', panel(page, 'Take payment'));
    await page.getByRole('button', { name: 'Cash' }).click();
    await page.getByLabel('Amount for payment 1').fill('500');
    await mark(page, [[1, page.getByRole('button', { name: /Split/ })]]);
    await save(page, 'payments/how-customers-can-pay', '1-split', panel(page, 'Take payment'));
    await page.getByRole('button', { name: 'Back' }).click();
    await clearBill(page);
    await page.context().close();
  },

  async 'credit-and-write-off'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    await scan(page, 'COT-011');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Sell on credit' }).click();
    await page.getByLabel('Customer phone number').fill(KAVYA);
    await page.getByLabel('Customer phone number').press('Enter');
    await page.getByRole('button', { name: /^Use / }).first().click();
    await page.getByLabel('Amount for payment 1').fill('300');
    await mark(page, [[1, page.getByText('Owed on credit')], [2, page.getByRole('button', { name: 'Sell on credit' }).last()]]);
    await save(page, 'orders/sell-on-credit', '1-owed', panel(page, 'Take payment'));
    await page.getByRole('button', { name: 'Sell on credit' }).last().click();
    await page.getByLabel('Manager PIN').waitFor();
    await page.getByLabel('Reason', { exact: true }).last().fill('Regular customer, pays Saturday');
    await mark(page, [[1, page.getByLabel('Reason', { exact: true }).last()], [2, page.getByLabel('Manager PIN')], [3, page.getByRole('button', { name: 'Approve' })]]);
    await save(page, 'orders/sell-on-credit', '2-approval', page.getByText('Manager approval needed').locator('xpath=ancestor::div[2]'));
    await mark(page, [[1, page.getByLabel('Reason', { exact: true }).last()], [2, page.getByLabel('Manager PIN')], [3, page.getByRole('button', { name: 'Approve' })]]);
    await save(page, 'setup/manager-approval', '1-approval', page.getByText('Manager approval needed').locator('xpath=ancestor::div[2]'));
    await page.getByLabel('Manager PIN').fill(PEOPLE.manager.pin);
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 20_000 });
    const id = await page.evaluate(() => [...document.querySelectorAll('a')].map(a => a.href).find(h => /receipt\.pdf/.test(h))?.match(/bills\/([^/]+)\//)?.[1]);
    await page.goto(`${page.url().split('/sell')[0]}/orders/${id}`);
    await page.getByRole('button', { name: 'Write off' }).waitFor();
    await mark(page, [[1, page.getByRole('button', { name: 'Take payment' })], [2, page.getByRole('button', { name: 'Write off' })], [3, page.getByRole('link', { name: /Remind them on WhatsApp/ })]]);
    await save(page, 'orders/collect-what-is-owed', '1-order');
    await page.getByRole('button', { name: 'Write off' }).click();
    await page.getByLabel('Why it is written off').fill('Moved away, not reachable for months');
    await mark(page, [[1, page.getByLabel('Why it is written off')], [2, page.getByRole('button', { name: /^Write off ₹/ })]]);
    await save(page, 'orders/write-off', '1-reason');
    await page.getByRole('button', { name: /^Write off ₹/ }).click();
    await page.getByLabel('Manager PIN').fill(PEOPLE.manager.pin);
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('BALANCE WRITTEN OFF').waitFor({ timeout: 15_000 });
    await mark(page, [[1, page.getByText('Written off', { exact: true }).first()], [2, page.getByRole('button', { name: 'They paid after all' })]]);
    await save(page, 'orders/write-off', '2-written-off');
    await page.getByRole('link', { name: /All orders/ }).click();
    await page.getByRole('tab', { name: 'Due', exact: true }).waitFor();
    await mark(page, [[1, page.getByRole('tab', { name: 'Waiting', exact: true })], [2, page.getByRole('tab', { name: 'Ready', exact: true })], [3, page.getByRole('tab', { name: 'Due', exact: true })]]);
    await save(page, 'orders/kept-orders', '1-orders');
    await page.context().close();
  },

  async 'large-bill'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    for (let i = 0; i < 5; i++) await scan(page, 'KAN-001');
    const note = page.getByRole('note');
    await mark(page, [[1, note], [2, note.getByRole('button')]]);
    await save(page, 'gst/large-bills', '1-notice');
    await clearBill(page);
    await page.context().close();
  },

  async 'shift-again'() {
    const page = await open('owner', '/shift');
    if (await page.getByRole('button', { name: 'Open shift' }).count()) {
      await mark(page, [[1, page.getByLabel(/Opening cash|Cash in the drawer now/)], [2, page.getByRole('button', { name: 'Open shift' })]]);
      await save(page, 'day/shift-and-drawer', '1-open');
      await page.getByRole('button', { name: 'Open shift' }).click();
      await page.getByRole('button', { name: 'Close shift' }).waitFor();
    }
    await mark(page, [[1, page.getByRole('button', { name: 'Cash in', exact: true })], [2, page.getByRole('button', { name: 'Cash out', exact: true })], [3, page.getByRole('button', { name: 'Close shift' })]]);
    await save(page, 'day/shift-and-drawer', '2-during');
    await page.context().close();
  },

  async 'reports-and-staff'() {
    const page = await open('owner', '/reports');
    await page.getByText('How it was paid').first().waitFor({ timeout: 15_000 });
    await save(page, 'reports/reports', '1-reports');
    await page.goto(page.url().replace('/reports', '/staff'));
    await page.getByRole('button', { name: 'Add person' }).waitFor();
    await mark(page, [[1, page.getByRole('button', { name: 'Add person' })]]);
    await save(page, 'setup/staff-and-pins', '1-staff');
    await page.context().close();
  },

  async 'open-the-till'() {
    const page = await open('cashier', '/sell');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByText("Who's at the till?").waitFor();
    await mark(page, [[1, page.getByRole('button', { name: new RegExp(PEOPLE.cashier.name) }).first()]]);
    await save(page, 'start/open-the-till', '1-who');
    await page.context().close();
  },

  async 'customers-and-served-by'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    await scan(page, 'COT-011');
    await page.getByRole('button', { name: 'Add customer' }).first().click();
    await page.getByLabel('Customer phone number').fill(MEENA);
    await page.getByLabel('Customer phone number').press('Enter');
    const use = page.getByRole('button', { name: /^Use / }).first();
    await mark(page, [[1, page.getByLabel('Customer phone number')], [2, use]]);
    await save(page, 'selling/customers', '1-add', page.getByRole('dialog').last().locator('xpath=./*').first());
    await use.click();
    await choose(page.getByLabel('Served by'), { label: PEOPLE.senior.name });
    await mark(page, [[1, page.getByLabel('Served by')]]);
    await save(page, 'selling/served-by', '1-served-by');
    await clearBill(page);
    await page.context().close();
  },

  async 'payments-to-check'() {
    const shop = await call('owner', 'GET', '/shop');
    const item = (await call('owner', 'GET', '/sales/items?q=BLO-101')).items.find(i => i.code === 'BLO-101');
    await call('cashier', 'POST', '/sales', { onceKey: `shot-check-${Date.now()}`, counterId: shop.counters[0].id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'UPI', amountPaise: item.pricePaise, unconfirmed: true }] });
    const page = await open('owner', '/payment-checks');
    await page.getByRole('button', { name: 'It arrived' }).first().waitFor();
    await mark(page, [[1, page.getByRole('button', { name: 'It arrived' }).first()], [2, page.getByRole('button', { name: 'Never arrived' }).first()]]);
    await save(page, 'payments/payments-to-check', '1-list');
    await page.context().close();
  },

  async 'business-bill-return-exchange'() {
    const phone = '9876500103';
    const made = await call('owner', 'POST', '/customers', { phone, name: 'Priya Boutique' }).catch(() => null);
    const cust = made?.customer ?? (await call('owner', 'GET', `/customers/by-phone/${phone}`)).customer ?? (await call('owner', 'GET', `/customers/by-phone/${phone}`));
    await call('owner', 'PATCH', `/customers/${cust.id}`, { name: 'Priya Boutique', gstin: '27AAPFU0939F1ZV', address: '22 Usman Road, T Nagar\nChennai 600017' }).catch(() => {});
    const shop = await call('owner', 'GET', '/shop');
    const item = (await call('owner', 'GET', '/sales/items?q=KAN-001')).items.find(i => i.code === 'KAN-001');
    const { sale } = await call('owner', 'POST', '/sales', { onceKey: `shot-b2b-${Date.now()}`, counterId: shop.counters[0].id, customerId: cust.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] });
    const page = await open('owner', `/bills/${sale.id}`);
    const r = page.locator('.receipt').first();
    await r.getByText('Bill to').waitFor();
    await mark(page, [[1, r.getByText('Bill to')]]);
    await save(page, 'gst/business-bills', '1-bill-to', r);
    await page.goto(page.url().replace(/\/bills\/.*/, '/bills'));
    await page.getByLabel('Find a bill').waitFor();
    await mark(page, [[1, page.getByLabel('Find a bill')]]);
    await save(page, 'gst/bills-and-reprints', '1-bills');
    await page.goto(page.url().replace(/\/bills$/, `/bills/${sale.id}/return`));
    await page.getByLabel('Quantity coming back').first().waitFor();
    await mark(page, [[1, page.getByLabel('Quantity coming back').first()], [2, page.getByLabel('Reason').first()]]);
    await save(page, 'returns/return', '1-return');
    await page.goto(page.url().replace('/return', '/exchange'));
    await page.getByLabel('Find the replacement').waitFor();
    await mark(page, [[1, page.getByLabel('Quantity coming back').first()], [2, page.getByLabel('Find the replacement')]]);
    await save(page, 'returns/exchange', '1-exchange');
    await page.context().close();
  },

  async 'owner-screens'() {
    const page = await open('owner', '/day-close');
    await page.getByRole('button', { name: 'Close the day' }).first().waitFor({ timeout: 15_000 }).catch(() => {});
    await save(page, 'day/close-the-day', '1-day');
    await page.goto(page.url().replace('/day-close', '/connections'));
    const excel = page.getByRole('button', { name: 'Download Excel' });
    await excel.waitFor();
    await mark(page, [[1, page.getByLabel('From')], [2, page.getByLabel('To')], [3, excel]]);
    await save(page, 'reports/accountant-export', '1-export', excel.locator('xpath=ancestor::section[1]'));
    await page.goto(page.url().replace('/connections', '/settings'));
    await page.getByText('UPI payments').waitFor();
    await save(page, 'setup/settings', '1-settings');
    await page.goto(page.url().replace('/settings', '/inventory-link'));
    await page.getByText('Inventory link').first().waitFor();
    await save(page, 'behind/inventory-link', '1-link');
    await page.context().close();
  },

  async 'discount-park-devices'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    await scan(page, 'COT-011');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: 'Discount' }).click();
    const box = page.getByRole('dialog').last();
    await box.locator('input').first().fill('10%');
    await mark(page, [[1, box.locator('input').first()]]);
    await save(page, 'selling/discounts-and-offers', '1-discount', box.locator('xpath=./*').first());
    await box.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await mark(page, [[1, page.getByRole('button', { name: 'Park this bill' })], [2, page.getByRole('button', { name: 'Parked bills' })]]);
    await save(page, 'selling/park-a-bill', '1-park', page.getByText('More for this bill').locator('xpath=ancestor::div[2]'));
    await page.getByRole('button', { name: 'Close' }).first().click();
    await clearBill(page);
    await page.context().close();
    const owner = await open('owner', '/reports');
    const card = owner.getByRole('heading', { name: 'By salesperson' });
    await card.waitFor({ timeout: 15_000 });
    await save(owner, 'reports/sales-by-salesperson', '1-card', card.locator('xpath=ancestor::section[1]'));
    await owner.goto(owner.url().replace('/reports', '/devices'));
    await owner.getByRole('button', { name: 'Change' }).first().waitFor();
    await mark(owner, [[1, owner.getByRole('button', { name: 'Change' }).first()]]);
    await save(owner, 'setup/devices', '1-devices');
    await owner.context().close();
  },

  async 'offline'() {
    const page = await open('cashier', '/sell');
    await clearBill(page);
    await scan(page, 'BLO-101');
    await page.evaluate(() => {
      const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (m, u, ...r) { this.__m = m; this.__u = String(u); return open.call(this, m, u, ...r); };
      XMLHttpRequest.prototype.send = function (...a) {
        if (this.__m === 'POST' && /\/sales$/.test(this.__u)) { setTimeout(() => { this.onerror?.(new ProgressEvent('error')); this.onloadend?.(new ProgressEvent('loadend')); }, 50); return; }
        return send.apply(this, a);
      };
    });
    await page.getByRole('button', { name: 'Take payment' }).click();
    await page.getByRole('button', { name: 'Exact' }).click();
    await page.getByRole('button', { name: 'Complete sale' }).click();
    await page.getByText('Sale saved on this till').waitFor({ timeout: 15_000 });
    await mark(page, [[1, page.getByText('Sale saved on this till')], [2, page.getByText(/sale waiting to send/).first()]]);
    await save(page, 'behind/when-the-internet-drops', '1-saved');
    await page.reload();  // the line comes back: the till sends it by itself
    await eventually(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('pos.outbox.v1') ?? '[]').length)) === 0, 30_000);
    await page.context().close();
  }
};

const only = process.argv.slice(2);
let failures = 0;
for (const [name, scene] of Object.entries(SCENES)) {
  if (only.length && !only.some(f => name.includes(f))) continue;
  console.log(`\n${name}`);
  try { await scene(); } catch (e) { failures++; console.log(`  FAILED ${name}: ${String(e?.message ?? e).split('\n')[0]}`); }
}
await browser.close();
console.log(`\n${written} pictures, ${failures} scene${failures === 1 ? '' : 's'} failed`);
process.exitCode = failures ? 1 : 0;
