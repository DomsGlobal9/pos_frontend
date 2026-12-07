/**
 * check-camera-scan-ui (25 Nov, owner: "it opens small, it is not instant; even with text in the scanning area
 * it should scan fast"): a fake camera shows a price tag -- text above and below an EAN-13. The scanner fills the
 * phone, reads the barcode inside the box fast, adds the item and STAYS OPEN for the next one, does not add the
 * same tag twice while it is held there, and Done closes it.
 *
 *     node scripts/check-camera-scan-ui.mjs [tag.y4m] [screenshot-folder]
 *
 * 8 Dec: with no video named, the check draws its own price tag (make-barcode-video.py ... tag) and deletes it
 * after. It used to need one made by hand; run without it, Chrome's camera showed its test pattern, nothing was
 * ever read, and the check failed in a way that looked like a slow scanner.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish } from './lib/pos.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const made = process.argv[2] ? null : path.join(os.tmpdir(), `price-tag-${Date.now()}.y4m`);
// 8901234500033: the cotton saree's barcode in the dev shop (verify-phase10-ui and verify-sell-ui scan it too).
if (made) execFileSync('python', ['scripts/make-barcode-video.py', '8901234500033', made, 'tag'], { stdio: 'ignore' });
const Y4M = process.argv[2] ?? made;
const SHOTS = process.argv[3] ?? null;
console.log('\ncheck-camera-scan-ui\n');
const cam = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${Y4M}`] });
try {
  // An Android tablet (800x1280): the POS does not run on phones (7 Dec), and the camera is a tablet's scanner.
  const ctx = await cam.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true });
  await ctx.grantPermissions(['camera'], { origin: WEB });
  const phone = await ctx.newPage();
  await signIn(phone, 'cashier', '/sell');
  await phone.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await phone.reload({ waitUntil: 'load' });
  await phone.getByRole('button', { name: 'Scan with camera' }).waitFor({ timeout: 15000 });
  const t0 = Date.now();
  await phone.getByRole('button', { name: 'Scan with camera' }).click();
  const dlg = phone.getByRole('dialog', { name: 'Scan with camera' });
  await dlg.waitFor();
  const box = await dlg.boundingBox();
  ok('the scanner fills the phone', box && box.width >= 410 && box.height >= 900, JSON.stringify(box));
  const added = await phone.getByText(/^Added/).waitFor({ timeout: 8000 }).then(() => true, () => false);
  const took = Date.now() - t0;
  ok('the tag is read with text right above and below the barcode', added, `${took} ms`);
  ok('...fast: well under 3 seconds from opening the camera', added && took < 3000, `${took} ms`);
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/camera-scan.png` });
  ok('...and the camera stays open for the next item', await dlg.isVisible());
  await phone.waitForTimeout(3000);
  ok('the same tag held in view is not added again', /Done · 1 added/.test(await dlg.getByRole('button', { name: /Done/ }).innerText()));
  // 25 Nov (owner: "what if I scanned the wrong one?"): Undo takes it back off the bill, the camera stays open.
  const undo = dlg.getByRole('button', { name: /^Undo/ });
  ok('Undo is offered for the last item scanned', await undo.isVisible());
  await phone.route('**/*', r => r.continue());
  const stopCam = await phone.evaluate(() => { const v = document.querySelector('video'); v?.srcObject?.getTracks().forEach(t => t.enabled = false); return true; });
  await undo.click();
  await phone.waitForTimeout(400);
  const after = await phone.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []);
  ok('Undo takes it off the bill, and says so', after.length === 0 && await dlg.getByText(/^Removed: /).isVisible(), JSON.stringify(after));
  ok('...the camera is still open for the right one', await dlg.isVisible() && !(await dlg.getByRole('button', { name: /^Undo/ }).count()));
  await dlg.getByRole('button', { name: /Done/ }).click();
  await dlg.waitFor({ state: 'detached', timeout: 5000 });
  const basket = await phone.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []);
  ok('Done closes it, and the basket is as Undo left it (empty)', basket.length === 0, JSON.stringify(basket).slice(0, 120));
  ok('the camera is let go when it closes', await phone.evaluate(() => !document.querySelector('video')));
  await ctx.close();
} catch (e) { ok('the run finished', false, e.stack); }
finally { await cam.close(); if (made) fs.rmSync(made, { force: true }); finish(); }
