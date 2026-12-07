/**
 * check-hw-scanner-ui (25 Nov, owner: "within milliseconds; check for a real scanner like DMart's"): a USB or
 * Bluetooth barcode scanner is a keyboard that types a code in a few milliseconds and presses Enter. Twelve scans
 * back to back at scanner speed: each one timed from Enter to the line on the bill, none lost, none doubled.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';
console.log('\ncheck-hw-scanner-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  // Real items of the test shop, by the code a scanner reads (barcode when there is one).
  const want = ['COT-010', 'BLO-101', 'KAN-002'];
  const codes = [];
  for (const q of want) {
    const r = await call('owner', 'GET', `/sales/items?q=${q}`);
    const it = (r.items ?? []).find(i => i.code === q);
    if (it) codes.push({ scan: it.barcode || it.code, code: it.code });
  }
  ok('three real items to scan', codes.length === 3, JSON.stringify(codes));
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await signIn(page, 'cashier', '/sell');
  await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await page.reload({ waitUntil: 'load' });
  const box = page.getByLabel('Find an item');
  await box.waitFor({ timeout: 15000 });
  await box.focus();
  // Note the moment each basket change is written, inside the page (no polling delay in the number).
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'pos.basket.v2') window.__lastLineAt = performance.now(); return set.call(this, k, v); };
  });
  const qtyOf = (code) => page.evaluate(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).filter(l => l.code === c).reduce((n, l) => n + l.qty, 0), code);

  // Warm-up scan (the first lookup loads the screen's code); not timed.
  await page.keyboard.type(codes[0].scan, { delay: 3 }); await page.keyboard.press('Enter');
  await page.waitForFunction(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).some(l => l.code === c), codes[0].code, { timeout: 5000 });

  const times = [];
  const expect = { [codes[0].code]: 1 };
  for (let i = 0; i < 12; i++) {
    const c = codes[i % 3];
    expect[c.code] = (expect[c.code] ?? 0) + 1;
    await page.keyboard.type(c.scan, { delay: 3 });      // a scanner types about one character every few ms
    // Timed from Enter (the scanner's last key) to the line on the bill: the test's own typing is not the till's time.
    const t0 = await page.evaluate(() => performance.now());
    await page.keyboard.press('Enter');
    await page.waitForFunction(([code, n]) => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).filter(l => l.code === code).reduce((a, l) => a + l.qty, 0) >= n,
      [c.code, expect[c.code]], { timeout: 5000, polling: 5 });
    times.push(Math.round(await page.evaluate(() => window.__lastLineAt ?? performance.now()) - t0));
    await page.waitForTimeout(40);                        // the cashier's next tag
  }
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)], worst = sorted[sorted.length - 1];
  console.log(`      each scan, Enter -> on the bill: ${times.join(', ')} ms (median ${median}, worst ${worst})`);
  ok('every scan lands, none lost, none doubled', (await Promise.all(codes.map(c => qtyOf(c.code)))).every((q, i) => q === expect[codes[i].code]), JSON.stringify(expect));
  ok('median scan to bill under 50 ms', median < 50, `${median} ms`);
  ok('worst scan to bill under 100 ms', worst < 100, `${worst} ms`);
  ok('the box is empty and focused, ready for the next scan', (await box.inputValue()) === '' && await box.evaluate(el => el === document.activeElement));
  // Two scans with no pause at all, as when a cashier sweeps two tags.
  const before = await qtyOf(codes[1].code);
  await page.keyboard.type(codes[1].scan, { delay: 2 }); await page.keyboard.press('Enter');
  await page.keyboard.type(codes[1].scan, { delay: 2 }); await page.keyboard.press('Enter');
  const both = await page.waitForFunction(([c, n]) => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).filter(l => l.code === c).reduce((a, l) => a + l.qty, 0) >= n, [codes[1].code, before + 2], { timeout: 5000 }).then(() => true, () => false);
  ok('two scans with no pause between them: both counted', both, `${await qtyOf(codes[1].code)} (from ${before})`);

  // A NEW item and a PRICE change made elsewhere reach the till's scan list by themselves (the live line), so a
  // scan never sells at an old price. Live is off in automated browsers unless asked for.
  const code = 'SCANLIVE-' + Date.now().toString(36).toUpperCase();
  const p2 = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await signIn(p2, 'cashier', '/sell');
  await p2.evaluate(() => { localStorage.setItem('pos.live', 'on'); localStorage.removeItem('pos.basket.v2') });
  await p2.reload({ waitUntil: 'load' });
  await p2.getByLabel('Find an item').waitFor({ timeout: 15000 });
  await p2.waitForTimeout(1500);
  await call('owner', 'POST', '/items', { code, name: 'Scan live test', price: 100, gst: 5 });
  await p2.waitForTimeout(2500);
  await p2.getByLabel('Find an item').focus();
  await p2.keyboard.type(code, { delay: 3 }); await p2.keyboard.press('Enter');
  const line = () => p2.evaluate(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).find(l => l.code === c), code);
  await p2.waitForFunction(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).some(l => l.code === c), code, { timeout: 5000 }).catch(() => {});
  ok('an item added elsewhere a moment ago scans at once', (await line())?.pricePaise === 10000, JSON.stringify(await line()));
  await call('owner', 'POST', '/items', { code, name: 'Scan live test', price: 150, gst: 5 });
  await p2.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await p2.reload({ waitUntil: 'load' });
  await p2.getByLabel('Find an item').waitFor({ timeout: 15000 });
  await p2.waitForTimeout(1200);
  await call('owner', 'POST', '/items', { code, name: 'Scan live test', price: 175, gst: 5 });
  await p2.waitForTimeout(2500);
  await p2.getByLabel('Find an item').focus();
  await p2.keyboard.type(code, { delay: 3 }); await p2.keyboard.press('Enter');
  await p2.waitForFunction(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).some(l => l.code === c), code, { timeout: 5000 }).catch(() => {});
  ok('a price changed elsewhere while the till is open: the next scan sells at the new price', (await line())?.pricePaise === 17500, JSON.stringify(await line()));
  await call('owner', 'POST', '/items', { code, name: 'Scan live test', price: 175, gst: 5, active: false }).catch(() => {});
} catch (e) { ok('the run finished', false, e.stack); }
finally { await browser.close(); finish(); }
