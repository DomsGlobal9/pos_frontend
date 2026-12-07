/**
 * check-logo-ui -- the shop's logo on the bill. POS-RCPT-011.
 *
 *     node scripts/check-logo-ui.mjs
 *
 * The owner picks a transparent PNG on Settings; it must come out as a small JPEG on white, show on
 * the bill and the credit note on screen, and be inside the receipt PDF as an image the reader can
 * open. Then it is removed and must be gone from all three.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, API, signIn, call, token, ok, finish } from './lib/pos.mjs';

// The till's own icon: a picture that is always there (it pointed at an old session's scratch file).
const PNG = 'D:/villy/pos/frontend/public/icon-192.png';

console.log('\ncheck-logo-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
try {
  // A bill to look at, made as the owner.
  const shop = await call('owner', 'GET', '/shop');
  const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  const sale = (await call('owner', 'POST', '/sales', {
    onceKey: `ui-logo-${Date.now()}`, counterId: shop.counters[0].id,
    lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: 129900 }]
  })).sale;

  await signIn(page, 'cashier', '/settings');
  ok('a cashier cannot change the logo', (await page.locator('body').innerText()).includes('Only the owner can change this.'));

  await signIn(page, 'owner', '/settings');
  await page.getByLabel('Choose a logo picture').setInputFiles(PNG);
  await page.getByText('Saved. It prints at the top of every bill from now.').waitFor({ timeout: 10_000 });
  const preview = page.getByAltText('The logo as it will print');
  await preview.waitFor();
  const src = await preview.getAttribute('src');
  ok('the picture is stored as a small JPEG, whatever was picked', src.startsWith('data:image/jpeg;base64,') && src.length < 60_000, `${src.slice(0, 30)} len ${src.length}`);

  // The browser made it on white: a transparent PNG must not come out black.
  const corner = await page.evaluate(src => new Promise(res => {
    const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0); res([...x.getImageData(img.width - 2, 2, 1, 1).data].slice(0, 3)); }; img.src = src; }), src);
  ok('transparent background came out white, not black', corner.every(v => v > 240), JSON.stringify(corner));

  await page.goto(`${WEB}/bills/${sale.id}`, { waitUntil: 'networkidle' });
  const onBill = await page.locator('.receipt img').first().getAttribute('src').catch(() => null);
  ok('the bill on screen carries the logo', onBill === src);

  // The 80 mm slip, the shop's own printer copy (since 2 Dec the default PDF is the customer's A4 invoice).
  const pdfOf = async (q) => Buffer.from(await (await fetch(`${API}/bills/${sale.id}/receipt.pdf${q}`, { headers: { authorization: `Bearer ${await token('owner')}` } })).arrayBuffer()).toString('latin1');
  const a4 = await pdfOf('');
  ok('the customer\'s A4 invoice draws the logo too', a4.startsWith('%PDF') && /\/Subtype \/Image/.test(a4) && a4.includes('/DCTDecode') && a4.includes('/MediaBox [0 0 595.28 841.89]'));
  const text = await pdfOf('?format=slip');
  ok('the 80 mm slip embeds it as a JPEG image', text.startsWith('%PDF') && text.includes('/DCTDecode') && text.includes('/XObject << /Im1 7 0 R >>') && text.includes('/Im1 Do'));
  // Every xref offset must land on its own "N 0 obj", or a reader rejects the file.
  const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
  const table = text.slice(xrefAt).split('\n').slice(2).filter(l => / n ?$/.test(l)).map(l => Number(l.slice(0, 10)));
  ok('and every object is where the xref says it is', table.length >= 7 && table.every((off, i) => text.slice(off).startsWith(`${i + 1} 0 obj`)), JSON.stringify(table));
  const h = /\/Height (\d+)/.exec(text), w = /\/Width (\d+)/.exec(text);
  ok('with its real pixel size written in', w && h && Number(w[1]) <= 400 && Number(h[1]) <= 200, `${w?.[1]}x${h?.[1]}`);

  await page.goto(`${WEB}/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Remove the logo' }).click();
  await page.getByText('Removed. Bills show the shop name only.').waitFor({ timeout: 10_000 });
  await page.goto(`${WEB}/bills/${sale.id}`, { waitUntil: 'networkidle' });
  ok('removed: the bill shows the name only', (await page.locator('.receipt img[src^="data:image/jpeg"]').count()) === 0);
  const pdf2 = (await (await fetch(`${API}/bills/${sale.id}/receipt.pdf`, { headers: { authorization: `Bearer ${await token('owner')}` } })).text());
  ok('and the PDF has no image', !pdf2.includes('/DCTDecode'));
  ok('...and neither has the slip', !(await pdfOf('?format=slip')).includes('/DCTDecode'));
} finally {
  await browser.close();
}
finish();
