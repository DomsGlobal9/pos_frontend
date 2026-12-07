/**
 * check-boutique-status-ui -- a module's screens appear only when the shop uses it (the owner, 20 Nov).
 *
 * On the two local test shops linked to Inventory's real 4036: the one with the boutique "pos-boutique-e2e"
 * shows the Boutique app card (the boutique, when POS last asked Inventory, its answer); the one with none shows
 * no such card. Neither uses ScaleEzy CRM, so neither shows a CRM card. Phone width; screenshots to SHOTS.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'
import { createRequire } from 'module'
import { WEB, API, db, ok, finish } from './lib/pos.mjs'

const require = createRequire('D:/villy/pos/backend/package.json')
const bcrypt = require('bcryptjs')
const SHOTS = process.env.SHOTS ?? null
const PASSWORD = 'local-test-owner-7391'
const shops = [['pos-boutique-e2e-till', true], ['pos-no-boutique-till', false]]

console.log('\ncheck-boutique-status-ui\n')
const hash = await bcrypt.hash(PASSWORD, 10)
// Whoever owns each test shop now (another suite, verify-inventory-door, replaces an owner on every run).
const ownerOf = {}
for (const [shop] of shops) {
  ownerOf[shop] = db(`const u = await p.user.findFirst({ where: { clientId: args[0], deletedAt: null, status: 'ACTIVE', email: { not: null }, roles: { some: { role: { name: 'OWNER' } } } }, orderBy: { createdAt: 'desc' }, select: { id: true, email: true } }); if (u) { await p.user.update({ where: { id: u.id }, data: { passwordHash: args[1] } }); return u.email; } const role = await p.role.findFirst({ where: { clientId: args[0], name: 'OWNER' } }); if (!role) return null; const email = args[0] + '@example.test'; const made = await p.user.upsert({ where: { clientId_email: { clientId: args[0], email } }, update: { passwordHash: args[1], status: 'ACTIVE', deletedAt: null }, create: { clientId: args[0], name: 'Test owner', email, passwordHash: args[1] } }); await p.userRole.upsert({ where: { userId_roleId: { userId: made.id, roleId: role.id } }, update: {}, create: { userId: made.id, roleId: role.id } }); return email;`, shop, hash)
}
// The server asks Inventory 20 s after it starts; give a fresh start time for that first answer.
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${API}/health`)).ok) break } catch { /* starting */ } await new Promise(r => setTimeout(r, 1500)) }
if (process.env.FRESH) await new Promise(r => setTimeout(r, 25_000))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const [shop, hasBoutique] of shops) {
    const open = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: ownerOf[shop] ?? `${shop}@example.test`, password: PASSWORD, shopId: shop, deviceId: 'boutique-status' }) })).json()
    ok(`${shop}: the owner signs in`, !!open.data?.tillToken, JSON.stringify(open).slice(0, 200))
    const page = await browser.newPage({ viewport: { width: 360, height: 860 } })
    await page.goto(`${WEB}/scaleezy-mark.svg`)
    await page.evaluate(x => localStorage.setItem('pos.session.v1', JSON.stringify({ tillToken: x.tillToken, staffToken: x.staffToken, offlineKey: x.offlineKey, shopName: 'Test shop', person: x.person })), open.data)
    await page.goto(`${WEB}/inventory-link`, { waitUntil: 'networkidle' })
    await page.getByText('Waiting to send').waitFor({ timeout: 10000 }).catch(() => {})
    const card = page.getByRole('region', { name: 'The Boutique app' })
    if (hasBoutique) {
      const text = await card.waitFor({ timeout: 10000 }).then(() => card.innerText(), () => '')
      ok(`${shop}: the Boutique app card names the boutique`, /pos-boutique-e2e/.test(text), text)
      ok(`${shop}: ...with when POS last asked Inventory, and what it said`, /Last checked/.test(text) && !/Not yet/.test(text) && /Linked\./.test(text), text)
    } else {
      ok(`${shop}: no boutique linked, so no Boutique app card at all`, (await card.count()) === 0)
    }
    const crmCards = await page.getByRole('region', { name: /CRM/ }).count()
    ok(`${shop}: the shop does not use ScaleEzy CRM, so no CRM card`, crmCards === 0, String(crmCards))
    ok(`${shop}: nothing runs off the screen`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/module-cards-${shop}.png`, fullPage: true })
    await page.close()
  }
} finally { await browser.close() }
finish()
