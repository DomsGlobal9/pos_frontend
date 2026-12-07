/**
 * check-chip-strip -- a sideways row of chips fades at the edge that has more (17 Nov).
 *
 * With scrollbars hidden, a chip cut at the screen edge looked clipped. On a phone the Reports
 * periods and the Orders tabs must fade on the right before scrolling, on the left after scrolling
 * to the end, and on a laptop (everything fits) not at all. Screenshots go to the scratch folder.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish } from './lib/pos.mjs';

const SHOTS = process.env.SHOTS ?? null;   // screenshots only when a folder is given
const browser = await chromium.launch({ channel: 'chrome', headless: true });

const fadeOf = page => page.locator('.chip-strip').first().evaluate(el => {
  const cs = getComputedStyle(el);
  return { l: parseFloat(cs.getPropertyValue('--strip-l')) || 0, r: parseFloat(cs.getPropertyValue('--strip-r')) || 0,
    scrolls: el.scrollWidth > el.clientWidth + 1, mask: cs.maskImage || cs.webkitMaskImage };
});

console.log('\ncheck-chip-strip\n');
for (const [path, name] of [['/reports', 'Reports periods'], ['/orders', 'Orders tabs']]) {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await signIn(page, 'owner', path);
  await page.locator('.chip-strip').first().waitFor();
  await page.waitForTimeout(300);
  const start = await fadeOf(page);
  ok(`${name} at 360px: it scrolls, and fades on the right only`, start.scrolls && start.r > 20 && start.l < 1, JSON.stringify(start));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/strip-${name.split(' ')[0].toLowerCase()}-start.png` });
  await page.locator('.chip-strip').first().evaluate(el => { el.scrollLeft = el.scrollWidth; });
  await page.waitForTimeout(300);
  const end = await fadeOf(page);
  ok(`${name} scrolled to the end: fades on the left only`, end.l > 20 && end.r < 1, JSON.stringify(end));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/strip-${name.split(' ')[0].toLowerCase()}-end.png` });
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.waitForTimeout(400);
  const wide = await fadeOf(page);
  ok(`${name} on a laptop: everything fits, no fade`, !wide.scrolls && wide.l < 1 && wide.r < 1, JSON.stringify(wide));
  await page.close();
}
await browser.close();
finish();
