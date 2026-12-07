/**
 * check-print-pdf -- every way a document leaves the till: printed, or as a PDF.
 *
 * 17 Nov: printing a bill from inside the till sent the side bar and the header to the printer with
 * the bill floating in the middle. This walks every document kind, on a laptop and a phone, and checks:
 *   - what the printer gets: the document alone, at the paper's width, from the left edge (print media);
 *   - what the browser's print engine makes of it: paper width and number of pages (page.pdf);
 *   - the PDF a bill downloads: a real PDF from the server, and the PDF button opening it;
 *   - reprints marked DUPLICATE; 58 mm paper; the customer's public link, and a bad one.
 *
 *     node scripts/check-print-pdf.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, API, token, signIn, db, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-print-pdf\n');
const MM = 96 / 25.4;      // CSS px per mm
const PT = 72 / 25.4;      // PDF points per mm

const one = (where, extra = '') => db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop', ${where} }, orderBy: { createdAt: 'desc' }, select: { id: true, invoiceNo: true, receiptToken: true ${extra} } }));`);
const cases = {
  'an ordinary bill': one(`status: 'COMPLETED', customerId: { not: null }, buyerGstin: null`),
  'a business (B2B) bill': one(`buyerGstin: { not: null }`),
  'a bill in metres': one(`lines: { some: { soldBy: { not: 'PIECE' } } }`),
  'a returned bill': one(`status: 'RETURNED'`),
  'an exchange bill': one(`exchangedFrom: { some: {} }`),
  'a kept order': one(`kind: 'KEPT'`)
};
const note = db(`return (await p.return.findFirst({ where: { clientId: 'dev-shop' }, orderBy: { createdAt: 'desc' }, select: { id: true, creditNoteNo: true } }));`);

/** What a PDF says about itself: real or not, its pages, and its paper width in mm. */
function pdfFacts(buf) {
  const s = buf.toString('latin1');
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(s);
  return {
    isPdf: s.startsWith('%PDF-') && s.trimEnd().endsWith('%%EOF'),
    pages: (s.match(/\/Type\s*\/Page(?!s)/g) ?? []).length,
    widthMm: box ? Math.round(Number(box[1]) / PT) : null,
    bytes: buf.length
  };
}

/** Under print media: is only the document showing, at the paper's width, from the left? */
const printView = (page, docSel) => page.evaluate((sel) => {
  const shown = el => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const doc = document.querySelector(sel);
  const r = doc?.getBoundingClientRect();
  return {
    frame: [...document.querySelectorAll('.nav-rail, .nav-bottom, .app-header')].some(shown),
    tools: [...document.querySelectorAll('.doc-bar, .no-print')].some(shown),
    doc: shown(doc), left: r ? Math.round(r.left) : null, width: r ? Math.round(r.width) : null
  };
}, docSel);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const staff = await token('owner');

try {
  // ---------------------------------------------------------------- the PDF the server makes
  console.log('the bill PDF from the server');
  for (const [name, bill] of Object.entries(cases)) {
    if (!bill) { console.log(`  (no ${name} in the test shop -- skipped)`); continue; }
    const res = await fetch(`${API}/bills/${bill.id}/receipt.pdf`, { headers: { authorization: `Bearer ${staff}` } });
    const f = pdfFacts(Buffer.from(await res.arrayBuffer()));
    ok(`${name} (${bill.invoiceNo}): a real PDF`, res.status === 200 && /application\/pdf/.test(res.headers.get('content-type') ?? '') && f.isPdf && f.bytes > 1500, JSON.stringify({ status: res.status, ...f }));
  }
  const nobody = await fetch(`${API}/bills/${cases['an ordinary bill'].id}/receipt.pdf`);
  ok('without a sign-in, the bill PDF is refused', nobody.status === 401, String(nobody.status));

  // ---------------------------------------------------------------- printing, laptop and phone
  // A phone no longer runs the POS (7 Dec): the small case is a 7-inch tablet.
  for (const [w, h, label] of [[1366, 900, 'laptop'], [600, 960, 'small tablet']]) {
    console.log(`\nprinting a bill, ${label}`);
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768 });
    await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed ?? 0) + 1 } });
    for (const [name, bill] of Object.entries(cases)) {
      if (!bill) continue;
      await signIn(page, 'owner', `/bills/${bill.id}`);
      await page.locator('.receipt').waitFor();
      await page.emulateMedia({ media: 'print' });
      const v = await printView(page, '.receipt');
      ok(`${name}: only the bill prints`, !v.frame && !v.tools && v.doc, JSON.stringify(v));
      ok(`${name}: from the left edge, 80 mm wide`, v.left <= 1 && Math.abs(v.width - 80 * MM) < 8, JSON.stringify(v));
      const f = pdfFacts(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
      ok(`${name}: the print engine uses 80 mm paper, one roll`, f.widthMm === 80 && f.pages === 1, JSON.stringify(f));
      await page.emulateMedia({ media: 'screen' });
    }

    // Print, then print again: the second copy says DUPLICATE (POS-RCPT-004).
    const bill = cases['an ordinary bill'];
    await signIn(page, 'owner', `/bills/${bill.id}`);
    const before = await page.evaluate(() => window.__printed ?? 0);
    await page.getByRole('button', { name: /^Print/ }).first().click();
    await page.waitForFunction((n) => (window.__printed ?? 0) > n, before);
    ok('Print asks the browser to print', true);
    // The first copy is the original; the next one printed says DUPLICATE (POS-RCPT-004).
    await page.getByRole('button', { name: /^Print/ }).first().click();
    await page.waitForFunction((n) => (window.__printed ?? 0) > n + 1, before);
    ok('a second copy is marked DUPLICATE', /DUPLICATE/.test(await page.locator('.receipt').innerText()));

    // The PDF button: fetched with the sign-in, opened in a new tab.
    const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: /PDF/ }).first().click()]);
    await tab.waitForURL(/^blob:/, { timeout: 15_000 }).catch(() => {});
    ok('the PDF button opens the bill as a PDF', tab.url().startsWith('blob:'), tab.url());
    await tab.close();
    await page.close();
  }

  // ---------------------------------------------------------------- 58 mm paper
  console.log('\n58 mm paper');
  {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    await signIn(page, 'owner', '/');
    const dev = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.device.v1') ?? 'null'));
    const was = db(`return (await p.device.findUnique({ where: { id: $1 }, select: { paperWidthMm: true } }))?.paperWidthMm ?? null;`.replace('$1', JSON.stringify(dev.id)));
    db(`await p.device.updateMany({ where: { id: ${JSON.stringify(dev.id)} }, data: { paperWidthMm: 58 } }); return 1;`);
    await page.evaluate((d) => localStorage.setItem('pos.device.v1', JSON.stringify({ ...d, paperWidthMm: 58 })), dev);
    try {
      await page.goto(`${WEB}/bills/${cases['an ordinary bill'].id}`, { waitUntil: 'networkidle' });
      await page.locator('.receipt').waitFor();
      await page.emulateMedia({ media: 'print' });
      const v = await printView(page, '.receipt');
      ok('a 58 mm till prints the bill 58 mm wide', Math.abs(v.width - 58 * MM) < 8, JSON.stringify(v));
      const f = pdfFacts(await page.pdf({ preferCSSPageSize: true }));
      ok('...on 58 mm paper', f.widthMm === 58, JSON.stringify(f));
    } finally {
      db(`await p.device.updateMany({ where: { id: ${JSON.stringify(dev.id)} }, data: { paperWidthMm: ${was ?? 80} } }); return 1;`);
      await page.evaluate((d) => localStorage.setItem('pos.device.v1', JSON.stringify(d)), dev);
      await page.close();
    }
  }

  // ---------------------------------------------------------------- credit note
  console.log('\nthe credit note');
  {
    const page = await browser.newPage({ viewport: { width: 600, height: 960 }, isMobile: true, hasTouch: true });
    await signIn(page, 'owner', `/returns/${note.id}`);
    await page.locator('.receipt').waitFor();
    await page.emulateMedia({ media: 'print' });
    const v = await printView(page, '.receipt');
    ok(`${note.creditNoteNo}: only the credit note prints, 80 mm, from the left`, !v.frame && !v.tools && v.doc && v.left <= 1 && Math.abs(v.width - 80 * MM) < 8, JSON.stringify(v));
    const f = pdfFacts(await page.pdf({ preferCSSPageSize: true }));
    ok('...one roll of 80 mm paper', f.widthMm === 80 && f.pages === 1, JSON.stringify(f));
    await page.close();
  }

  // ---------------------------------------------------------------- estimate
  console.log('\nthe estimate');
  {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    await signIn(page, 'owner', '/sell');
    await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
    await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
    await page.getByLabel('Find an item').fill('COT-011');
    await page.getByLabel('Find an item').press('Enter');
    await page.getByRole('button', { name: 'One more' }).first().waitFor();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Estimate' }).click();
    await page.locator('.estimate-print').waitFor();
    await page.emulateMedia({ media: 'print' });
    const v = await printView(page, '.estimate-print');
    ok('only the estimate prints, from the left', !v.frame && v.doc && v.left <= 1, JSON.stringify(v));
    const f = pdfFacts(await page.pdf({ preferCSSPageSize: true }));
    ok('...on 80 mm paper, no blank pages after it', f.widthMm === 80 && f.pages === 1, JSON.stringify(f));
    await page.emulateMedia({ media: 'screen' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
    await page.close();
  }

  // ---------------------------------------------------------------- labels
  console.log('\nbarcode labels');
  {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    await signIn(page, 'owner', '/labels');
    await page.getByLabel('Find an item to label').fill('COT-010');
    await page.getByRole('button', { name: /^Add / }).first().click();
    await page.locator('.label-sheet').waitFor();
    await page.emulateMedia({ media: 'print' });
    const v = await printView(page, '.label-sheet');
    ok('only the labels print, from the left', !v.frame && v.doc && v.left <= 1, JSON.stringify(v));
    const f = pdfFacts(await page.pdf({ preferCSSPageSize: true }));
    ok('...with no blank pages after them', f.pages >= 1 && f.pages <= 2, JSON.stringify(f));
    await page.close();
  }

  // ---------------------------------------------------------------- the customer's own link
  console.log('\nthe customer\'s link (no sign-in)');
  {
    const bill = cases['an ordinary bill'];
    if (!bill.receiptToken) console.log('  (this bill has no public link -- skipped)');
    else {
      const res = await fetch(`${API}/public/receipts/${bill.receiptToken}/pdf`);
      const f = pdfFacts(Buffer.from(await res.arrayBuffer()));
      ok('the public link gives a real PDF, with no sign-in', res.status === 200 && f.isPdf, JSON.stringify({ status: res.status, ...f }));
      const bad = await fetch(`${API}/public/receipts/not-a-real-token-123/pdf`);
      ok('a made-up link gives nothing', bad.status === 404, String(bad.status));
      const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
      await page.goto(`${WEB}/r/${bill.receiptToken}`, { waitUntil: 'networkidle' });
      await page.locator('.invoice-paper').waitFor();
      await page.emulateMedia({ media: 'print' });
      const v = await printView(page, '.invoice-paper');
      ok('the customer prints the invoice alone, no buttons', !v.tools && v.doc, JSON.stringify(v));
      const g = pdfFacts(await page.pdf({ format: 'A4', preferCSSPageSize: true }));
      ok('...on one A4 page', g.pages === 1 && Math.abs(g.widthMm - 210) < 2, JSON.stringify(g));
      await page.close();
    }
  }
} finally {
  await browser.close();
}
finish();
