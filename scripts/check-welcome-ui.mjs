/**
 * check-welcome-ui -- a boutique owner's welcome link (25 Nov): see whose shop, choose a password and PIN, and
 * the till opens; the same link again is refused in words. Phone and laptop; screenshots to SHOTS.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'
import { execFileSync } from 'child_process'
import { WEB, ok, finish } from './lib/pos.mjs'

const SHOTS = process.env.SHOTS ?? null
const link = () => JSON.parse(execFileSync('npx', ['ts-node', '--transpile-only', 'src/scripts/make-welcome-link.ts'], { cwd: 'D:/villy/pos/backend', shell: true, encoding: 'utf8' }).trim().split('\n').pop())
console.log('\ncheck-welcome-ui\n')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const [w, h, d] of [[360, 800, 'phone'], [1366, 860, 'laptop']]) {
    const { token, login } = link()
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await page.goto(`${WEB}/welcome#${token}`)
    const heading = page.getByRole('heading', { name: /Welcome,/ })
    ok(`${d}: the welcome shows whose shop`, await heading.waitFor({ timeout: 10000 }).then(() => true, () => false))
    ok(`${d}: ...and what they sign in with`, (await page.getByText(login, { exact: true }).count()) === 1)
    ok(`${d}: the link is taken off the address at once`, !page.url().includes('#'))
    // Every box inside the screen (the site hides sideways scrolling, so scrollWidth alone cannot tell).
    ok(`${d}: nothing runs off the screen`, await page.evaluate(() => [...document.querySelectorAll('main *, main')].every(el => el.getBoundingClientRect().right <= innerWidth + 1)))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/welcome-${d}.png` })
    await page.getByLabel('Password', { exact: true }).fill('owner-pass-2468')
    await page.getByLabel('The same password again').fill('owner-pass-2486')
    await page.getByRole('button', { name: 'Save and open the till' }).click()
    ok(`${d}: two different passwords: said plainly`, await page.getByRole('alert').filter({ hasText: 'not the same' }).waitFor({ timeout: 4000 }).then(() => true, () => false))
    await page.getByLabel('The same password again').fill('owner-pass-2468')
    await page.getByLabel('PIN').fill('4826')
    await page.getByRole('button', { name: 'Save and open the till' }).click()
    ok(`${d}: saved, and the till opens`, await page.waitForURL(/\/sell/, { timeout: 15000 }).then(() => true, () => false), page.url())
    const again = await browser.newPage({ viewport: { width: w, height: h } })
    await again.goto(`${WEB}/welcome#${token}`)
    ok(`${d}: the same link again: refused in words`, await again.getByRole('heading', { name: 'This link cannot be used' }).waitFor({ timeout: 10000 }).then(async () => /used/.test(await again.getByRole('alert').innerText()), () => false))
    if (SHOTS) await again.screenshot({ path: `${SHOTS}/welcome-used-${d}.png` })
    await page.close(); await again.close()
  }
} finally { await browser.close() }
finish()
