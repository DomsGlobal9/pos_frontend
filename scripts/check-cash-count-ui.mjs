/**
 * check-cash-count-ui -- closing a shift, the drawer can be counted note by note and the till adds it up
 * (10 Oct: one typed total, added in the head, is where a false "short" comes from). Never closes a shift.
 *
 *     node scripts/check-cash-count-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-cash-count-ui\n');
const SHOTS = 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-pos/b3ae137d-3fe4-4eaf-814a-1ecb7f93a856/scratchpad';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [size, viewport] of [['laptop', { width: 1366, height: 768 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    await signIn(page, 'manager', '/shift');
    if (await page.getByRole('button', { name: 'Open shift' }).isVisible().catch(() => false)) {
      await page.getByLabel(/Opening cash|Cash in the drawer now/).fill('1000');
      await page.getByRole('button', { name: 'Open shift' }).click();
    }
    await page.getByRole('button', { name: 'Close shift' }).click();
    const box = page.getByRole('dialog', { name: 'Close shift' });
    await box.getByRole('button', { name: 'Count note by note' }).click();
    await box.getByLabel('How many ₹500 notes').fill('3');
    await box.getByLabel('How many ₹100 notes').fill('2');
    await box.getByLabel('Coins, in rupees').fill('7');
    ok(`${size} · 3 × ₹500 + 2 × ₹100 + ₹7 coins fills Counted with 1707`, (await box.getByLabel('Counted cash').inputValue()) === '1707');
    await box.getByLabel('How many ₹500 notes').fill('3x');
    ok(`${size} · a stray letter in a note count is ignored`, (await box.getByLabel('How many ₹500 notes').inputValue()) === '3');
    const b = await box.locator('form').boundingBox();
    ok(`${size} · the counting box fits the screen`, b.y >= 0 && b.y + b.height <= viewport.height + 1, JSON.stringify(b));
    await page.screenshot({ path: `${SHOTS}/cash-count-${size}.png` });
    await box.getByLabel('Counted cash').fill('1800');
    ok(`${size} · typing the total yourself puts the note boxes away`, (await box.getByLabel('How many ₹500 notes').count()) === 0);
    await box.getByRole('button', { name: 'Back' }).click();
    ok(`${size} · Back closes nothing`, await page.getByRole('button', { name: 'Close shift' }).isVisible());
    await page.close();
  }
} finally {
  await browser.close();
}
finish();
