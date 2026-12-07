/**
 * check-bank-cheque-ui -- bank transfer and cheque (10 Oct, agreed with Inventory). The owner switches them
 * on; a cheque bill saves with its number and bank and waits under Payment checks; "It cleared" counts it.
 * Off again at the end, as the demo shop had it.
 *
 *     node scripts/check-bank-cheque-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually, db } from './lib/pos.mjs';

console.log('\ncheck-bank-cheque-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const box = () => page.getByRole('region', { name: 'Ways customers pay' });
const setPay = async (on) => {
  await page.goto(`${WEB}/settings`, { waitUntil: 'networkidle' });
  await box().waitFor();
  for (const name of ['Bank transfer (NEFT, IMPS, RTGS)', 'Cheque']) {
    const c = box().getByLabel(name);
    if ((await c.isChecked()) !== on) await c.click();
  }
  if (await box().getByRole('button', { name: 'Save' }).isEnabled()) {
    await box().getByRole('button', { name: 'Save' }).click();
    await page.getByText('Saved. The payment screen offers only these.').first().waitFor();
  }
};
const chequeNo = String(Date.now()).slice(-6);
try {
  await signIn(page, 'owner', '/settings');
  await setPay(true);
  ok('the owner can switch on bank transfer and cheque', await box().getByLabel('Cheque').isChecked());

  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill('COT-011');
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'One more' }).first().waitFor();
  await page.getByRole('button', { name: 'Take payment' }).click();
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await pay.getByRole('button', { name: 'Cheque', exact: true }).click();
  ok('Cheque asks for its number and bank, and says it counts when it clears',
    (await pay.getByLabel('Cheque number').count()) === 1 && (await pay.getByText(/Counted when it clears/).count()) === 1);
  ok('and waits for them', await pay.getByRole('button', { name: 'Complete sale' }).isDisabled());
  await pay.getByLabel('Cheque number').fill(chequeNo);
  await pay.getByLabel('Cheque bank').fill('HDFC · MG Road');
  ok('a "·" cannot even be typed into the bank', (await pay.getByLabel('Cheque bank').inputValue()) === 'HDFC  MG Road');
  await pay.getByLabel('Cheque bank').fill('HDFC');
  await pay.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByText(/being checked/).first().waitFor({ timeout: 15_000 });
  ok('the receipt says the cheque is being checked', (await page.getByText(new RegExp(`${chequeNo} / HDFC`)).count()) > 0);

  await page.goto(`${WEB}/payment-checks`, { waitUntil: 'networkidle' });
  const row = page.getByRole('listitem').filter({ hasText: `${chequeNo} / HDFC` });
  await row.waitFor();
  ok('it waits under Payment checks, named Cheque, with It cleared and It bounced',
    (await row.getByText('Cheque').count()) > 0 && (await row.getByRole('button', { name: 'It cleared' }).count()) === 1 && (await row.getByRole('button', { name: 'It bounced' }).count()) === 1);
  await row.getByRole('button', { name: 'It cleared' }).click();
  await eventually(async () => (await row.count()) === 0, 10_000).catch(() => {});
  const saved = db(`return p.payment.findFirst({ where: { reference: args[0] }, select: { status: true, method: true } })`, `${chequeNo} / HDFC`);
  eq('cleared with one press, counted as money', [saved?.method, saved?.status], ['CHEQUE', 'COLLECTED']);
} finally {
  await setPay(false).catch(() => {});
  await browser.close();
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a)); }
finish();
