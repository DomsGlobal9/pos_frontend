/**
 * check-boutique-ui -- the owner's view of the Boutique app billing at the shop (20 Nov).
 *
 * Connections: the Boutique app's card appears only once Inventory has linked a boutique; the owner chooses
 * what it may do and pauses or resumes it. Staff: someone billing through the Boutique app is shown as such,
 * cannot be given a PIN or password here, and can be stopped from billing. Phone and laptop, nothing off the
 * screen. Screenshots to SHOTS when given.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'
import { signIn, db, ok, finish } from './lib/pos.mjs'

const SHOTS = process.env.SHOTS ?? null
const SHOP = 'dev-shop'
const run = Math.random().toString(36).slice(2, 8)
const TENANT = `boutique-ui-${run}`

console.log('\ncheck-boutique-ui\n')
// A boutique linked to the shop, as Inventory would say, and one of its people, as their first call would make.
db(`
  const counter = await p.counter.upsert({ where: { clientId_name: { clientId: args[0], name: 'Boutique counter' } }, update: { active: true }, create: { clientId: args[0], name: 'Boutique counter' } });
  await p.moduleLink.deleteMany({ where: { clientId: args[0], module: 'boutique' } });
  await p.moduleLink.create({ data: { clientId: args[0], module: 'boutique', tenant: args[1], scopes: ['pos:customer','pos:bill:create','pos:bill:read','pos:payment','pos:return','pos:day'], counterId: counter.id, createdBy: 'Inventory', lastCallAt: new Date() } });
  const role = await p.role.findUnique({ where: { clientId_name: { clientId: args[0], name: 'CASHIER' } } });
  const u = await p.user.upsert({ where: { clientId_externalRef: { clientId: args[0], externalRef: 'boutique:ui-' + args[2] } }, update: { status: 'ACTIVE' }, create: { clientId: args[0], externalRef: 'boutique:ui-' + args[2], name: 'Lakshmi from the boutique ' + args[2] } });
  await p.userRole.upsert({ where: { userId_roleId: { userId: u.id, roleId: role.id } }, update: {}, create: { userId: u.id, roleId: role.id } });
  return true;`, SHOP, TENANT, run)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const [w, h, d] of [[360, 860, 'phone'], [1366, 900, 'laptop']]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await signIn(page, 'owner', '/connections')
    const card = page.getByRole('heading', { name: 'The Boutique app' })
    ok(`${d}: Connections shows the Boutique app, linked by Inventory`, await card.waitFor({ timeout: 8000 }).then(() => true, () => false))
    const section = page.locator('section', { has: card })
    ok(`${d}: ...with its counter and what it may do, all six`, /Boutique counter/.test(await section.innerText()) && (await section.getByRole('checkbox').count()) === 6)
    if (d === 'phone') {
      await section.getByRole('checkbox', { name: 'Returns and exchanges' }).uncheck()
      await section.getByRole('button', { name: 'Save' }).click()
      await page.waitForTimeout(600)
      const saved = db(`return (await p.moduleLink.findFirst({ where: { clientId: args[0], module: 'boutique' } })).scopes;`, SHOP)
      ok('phone: the owner takes returns away, and it is saved', !saved.includes('pos:return') && saved.length === 5, JSON.stringify(saved))
      await section.getByRole('button', { name: 'Pause' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Pause' }).click()
      await page.waitForTimeout(600)
      ok('phone: paused, and the card says so', /Paused: the Boutique app cannot bill here/.test(await section.innerText())
        && db(`return (await p.moduleLink.findFirst({ where: { clientId: args[0], module: 'boutique' } })).paused;`, SHOP) === true)
      if (SHOTS) { await section.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/boutique-card-${d}.png` }) }
      await section.getByRole('button', { name: 'Resume' }).click()
      await page.waitForTimeout(600)
      ok('phone: resumed', db(`return (await p.moduleLink.findFirst({ where: { clientId: args[0], module: 'boutique' } })).paused;`, SHOP) === false)
    } else if (SHOTS) { await section.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/boutique-card-${d}.png` }) }
    ok(`${d}: nothing runs off the Connections screen`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)))

    await page.goto(page.url().replace(/\/connections.*$/, '/staff'), { waitUntil: 'networkidle' })
    const row = page.locator(`[data-person="Lakshmi from the boutique ${run}"]`)
    ok(`${d}: Staff shows the Boutique person, as billing through the Boutique app`, await row.waitFor({ timeout: 8000 }).then(async () => /bills through the Boutique app/.test(await row.innerText()), () => false))
    ok(`${d}: ...with no Change (no PIN or password can be given here)`, (await row.getByRole('button', { name: 'Change' }).count()) === 0)
    ok(`${d}: ...and a way to stop them billing here`, (await row.getByRole('button', { name: 'Stop billing here' }).count()) === 1)
    if (SHOTS) { await row.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/boutique-staff-${d}.png` }) }
    ok(`${d}: nothing runs off the Staff screen`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)))
    await page.close()
  }
} finally {
  await browser.close()
  db(`await p.moduleLink.deleteMany({ where: { clientId: args[0], module: 'boutique', tenant: args[1] } }); await p.user.updateMany({ where: { clientId: args[0], externalRef: 'boutique:ui-' + args[2] }, data: { status: 'SUSPENDED' } }); return true;`, SHOP, TENANT, run)
}
finish()
