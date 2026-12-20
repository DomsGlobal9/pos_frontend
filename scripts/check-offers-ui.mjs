/**
 * check-offers-ui -- offers at the till, as the cashier sees them. Contract §9.
 *
 *     node scripts/check-offers-ui.mjs
 *
 * Inventory's quote is MOCKED at the network edge (/sales/quote), because this checks the till:
 * that it asks as the basket changes and the latest answer wins, shows each line's offer and the
 * total after offers, takes a coupon code, drops the offer on a line whose price was typed over,
 * says so in one line when no quote can be had, and sends the quote's ID -- never a figure -- with
 * the sale. The server's half is verify-inventory-link (stand-in) and verify-inventory-e2e (live).
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-offers-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const text = () => page.locator('body').innerText();
try {
  // The till quotes only when ITS shop is linked. The dev shop may not be; say it is.
  await page.route('**/api/v1/shop', async route => {
    const res = await route.fetch();
    const json = await res.json();
    json.data.inventoryConnected = true;
    await route.fulfill({ response: res, json });
  });

  // The stand-in quote: 10% off every line, E2E10 accepted, anything else refused with a reason.
  const asked = [];
  let answer = 'offers'; // 'offers' | 'down'
  await page.route('**/api/v1/sales/quote', async route => {
    const body = route.request().postDataJSON();
    asked.push(body);
    if (answer === 'down') return route.fulfill({ json: { success: true, data: { ok: false, reason: 'Offers could not be checked: Inventory did not answer.' } } });
    const lines = body.lines.map(l => {
      const listUnitPaise = 129900; // COT-010
      const discountPaise = Math.round(listUnitPaise * l.qty / 10);
      return { itemCode: 'COT-010', qty: l.qty, listUnitPaise, discountPaise, lineTotalPaise: listUnitPaise * l.qty - discountPaise, offers: [{ offerId: 'offer-ten', name: 'Ten percent off', discountPaise }] };
    });
    const coupon = body.couponCode ? (body.couponCode === 'E2E10' ? { code: 'E2E10', accepted: true } : { code: body.couponCode, accepted: false, reason: 'There is no offer with that code.' }) : undefined;
    return route.fulfill({ json: { success: true, data: { ok: true, quote: { quoteId: `q-${asked.length}`, validUntil: new Date(Date.now() + 900_000).toISOString(), lines, totalPaise: lines.reduce((t, l) => t + l.lineTotalPaise, 0), ...(coupon ? { coupon } : {}), notes: [] } } } });
  });

  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  await find.fill('COT-010'); await find.press('Enter');
  await page.getByText('offer −₹129.90').first().waitFor({ timeout: 5000 });
  ok('a scanned line shows its offer, from the quote', true);
  ok('the total is after offers, rounded to the rupee', (await text()).includes('₹1,169'));
  ok('and the panel says what the offers came to', /Offers\s*−₹129\.90/.test(await text()));
  ok('the till asked with ids and quantities, never prices', asked.length >= 1 && asked[0].lines[0].qty === 1 && !('pricePaise' in asked[0].lines[0]) && !('lineTotalPaise' in asked[0].lines[0]), JSON.stringify(asked[0]));

  await page.getByRole('button', { name: 'One more' }).first().click();
  await page.getByText('offer −₹259.80').first().waitFor({ timeout: 5000 });
  ok('one more of it: asked again, the new answer shown', asked[asked.length - 1].lines[0].qty === 2);

  // 14 Oct, owner's decision (Inventory's rule): a percent comes off what the offers left.
  // 2 × ₹1,299 = ₹2,598, offers −₹259.80, left ₹2,338.20: 10% is ₹233.82, not ₹259.80.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: 'Discount' }).click();
  ok('the discount box says what a percent is of: what is left after offers', (await page.locator('.ask-panel').innerText()).includes('10% of ₹2,338.20 (after offers)'), await page.locator('.ask-panel').innerText());
  await page.locator('.ask-panel input').fill('10%');
  await page.locator('.ask-panel input').press('Enter');
  await page.getByText('Discount −₹233.82').waitFor({ timeout: 5000 });
  ok('10% after offers is ₹233.82, and the bill is ₹2,104', (await text()).includes('₹2,104'));
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Change discount' }).click();
  await page.locator('.ask-panel input').fill('');
  await page.locator('.ask-panel input').press('Enter');
  await page.waitForTimeout(400);

  // A coupon, through the till's own question box.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Coupon code' }).click();
  await page.locator('.ask-panel input').fill('e2e10');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByText('Code E2E10 applied').waitFor({ timeout: 5000 });
  ok('a coupon code is sent upper-cased and its acceptance shown', asked[asked.length - 1].couponCode === 'E2E10');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Coupon E2E10' }).click();
  await page.locator('.ask-panel input').fill('NOPE99');
  await page.getByRole('button', { name: 'Apply' }).click();
  // 20 Dec (#53): a refused code is a pop-up with its reason, once -- not grey text under the total.
  await page.locator('.ask-panel', { hasText: 'There is no offer with that code.' }).waitFor({ timeout: 5000 });
  ok('a refused code is told once, as a pop-up', (await page.getByText('There is no offer with that code.').count()) === 1);
  await page.locator('.ask-panel').getByRole('button', { name: 'OK' }).click();
  ok('and the line offers stay', (await text()).includes('offer −₹259.80'));

  // A price typed over a line drops that line's offer on the screen, as it will on the server.
  await page.getByRole('button', { name: /Change the price of/ }).first().click();
  await page.locator('.ask-panel input').fill('1200');
  await page.locator('.ask-panel input').press('Enter');
  await page.waitForTimeout(700);
  ok('an override drops the offer on that line', !(await text()).includes('offer −') && (await text()).includes('₹2,400'));

  // The sale carries the quote's ID and the code -- and nothing else from the quote.
  let sent = null;
  // A refusal, not a dropped line: a dropped line would (rightly) keep the sale on the device as an offline sale.
  await page.route('**/api/v1/sales', async route => { sent = route.request().postDataJSON(); await route.fulfill({ status: 400, json: { success: false, message: 'Stopped by the test.' } }); });
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.waitForTimeout(1500);
  ok('the sale names the quote and the code, never a price from the quote',
    sent && typeof sent.quoteId === 'string' && sent.quoteId.startsWith('q-') && sent.couponCode === 'NOPE99' && !('lineTotalPaise' in (sent.lines[0] ?? {})) && !('offers' in (sent.lines[0] ?? {})), JSON.stringify(sent));
  await page.unroute('**/api/v1/sales');
  const back = page.getByRole('button', { name: 'Back' });
  if (await back.count()) await back.first().click(); else await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Nothing to be had: one plain line, and the sale goes on at the shop's prices.
  answer = 'down';
  await page.getByRole('button', { name: 'One more' }).first().click();
  await page.getByText('Offers could not be checked').waitFor({ timeout: 5000 });
  ok('no quote: one plain line, the tag prices stand', (await text()).includes('₹3,600'));
} finally {
  await browser.close();
}
finish();
