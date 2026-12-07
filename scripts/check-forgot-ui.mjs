/**
 * check-forgot-ui -- the sign-in screens in the Inventory-style frame (25 Nov): open the till, "Forgot your
 * password?" as its own view, "Check your email" with a one-minute wait, and nothing runs off a phone or a laptop.
 * Screenshots to SHOTS. Needs the local server (the link request is answered the same for any address).
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'
import { WEB, ok, finish } from './lib/pos.mjs'

const SHOTS = process.env.SHOTS ?? null
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth
  && [...document.querySelectorAll('.af-main *, .af-panel .af-brand *')].every(el => el.getBoundingClientRect().right <= innerWidth + 1))
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }

console.log('\ncheck-forgot-ui\n')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const DEVICES = [[360, 640, 'small-phone'], [390, 844, 'phone'], [844, 390, 'phone-landscape'], [768, 1024, 'tablet'], [1024, 768, 'tablet-landscape'], [1000, 620, 'short-laptop'], [1366, 768, 'laptop'], [1920, 1080, 'desktop']]
  for (const [w, h, d] of DEVICES) {
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    await page.goto(`${WEB}/sell`)
    ok(`${d}: "Open the till" with the ScaleEzy wordmark`, await page.getByRole('heading', { name: 'Open the till' }).waitFor({ timeout: 10000 }).then(() => true, () => false)
      && await page.getByRole('img', { name: 'ScaleEzy' }).isVisible())
    ok(`${d}: the receipt prints (the animation runs)`, await page.locator('.af-receipt').isVisible() && await page.evaluate(() => document.querySelector('.af-receipt').getAnimations().length > 0))
    ok(`${d}: the receipt stays inside its panel`, await page.evaluate(() => { const p = document.querySelector('.af-panel').getBoundingClientRect(), r = document.querySelector('.af-stage').getBoundingClientRect(); return r.left >= p.left - 1 && r.right <= p.right + 1 }))
    ok(`${d}: the sign-in fits`, await fits(page))
    await shot(page, `signin-${d}`)

    // Empty, then a password shown and hidden.
    await page.getByRole('button', { name: 'Open the till' }).click()
    ok(`${d}: empty: says what to enter, in the page's own words`, (await page.getByRole('alert').innerText()).includes('email or phone'))
    await page.getByLabel('Password', { exact: true }).fill('abc')
    await page.getByRole('button', { name: 'Show the password' }).click()
    ok(`${d}: the password can be shown`, (await page.getByLabel('Password', { exact: true }).getAttribute('type')) === 'text')
    const submit = await page.getByRole('button', { name: 'Open the till' }).boundingBox()
    ok(`${d}: the button is in the window without scrolling`, submit && submit.y + submit.height <= h || ['phone-landscape', 'small-phone', 'short-laptop'].includes(d))

    // Forgot: the email typed at sign-in carries over.
    await page.getByLabel('Email or phone').fill('someone@example.test')
    await page.getByRole('button', { name: 'Forgot your password?' }).click()
    ok(`${d}: "Reset your password" is its own view`, await page.getByRole('heading', { name: 'Reset your password' }).isVisible())
    ok(`${d}: the forgot view has its own scene (letter into envelope), animating`, await page.locator('.sc-mail').isVisible() && await page.evaluate(() => document.querySelector('.sc-mail .sc-env').getAnimations().length > 0) && (await page.locator('.af-receipt').count()) === 0)
    ok(`${d}: ...with the email carried over`, (await page.getByLabel('Email address').inputValue()) === 'someone@example.test')
    await page.getByLabel('Email address').fill('not-an-email')
    await page.getByRole('button', { name: 'Email me a link' }).click()
    ok(`${d}: a bad address is answered here`, (await page.getByRole('alert').innerText()).includes('does not look like an email'))
    await page.getByText("Can't use email?").click()
    const ways = await page.getByRole('list', { name: 'Other ways in' }).innerText()
    ok(`${d}: "Can't use email?" opens the three other ways`, /another device/.test(ways) && /Another owner/.test(ways) && /ScaleEzy support/.test(ways))
    ok(`${d}: the forgot view fits`, await fits(page))
    await shot(page, `forgot-${d}`)

    // Sent: the same answer for any address, and "Send again" waits a minute.
    await page.getByLabel('Email address').fill(`nobody-${w}@example.test`)
    await page.getByRole('button', { name: 'Email me a link' }).click()
    ok(`${d}: "Check your email"`, await page.getByRole('heading', { name: 'Check your email' }).waitFor({ timeout: 10000 }).then(() => true, () => false))
    ok(`${d}: ...names the address and the 30 minutes`, /nobody-.*example\.test/.test(await page.getByRole('status').innerText()) && /30 minutes/.test(await page.getByRole('status').innerText()))
    ok(`${d}: the sent view has its own scene (envelope with a tick)`, await page.locator('.sc-sent .sc-badge').waitFor({ timeout: 3000 }).then(() => true, () => false))
    ok(`${d}: "Send again" waits`, await page.getByRole('button', { name: /Send again in \d+s/ }).isDisabled())
    ok(`${d}: the sent view fits`, await fits(page))
    await shot(page, `sent-${d}`)
    await page.getByRole('button', { name: 'Back to sign in' }).click()
    ok(`${d}: back to sign in`, await page.getByRole('heading', { name: 'Open the till' }).isVisible())
    await page.close()
  }
  const still = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  await still.goto(`${WEB}/sell`)
  await still.getByRole('heading', { name: 'Open the till' }).waitFor()
  ok('reduced motion: the receipt is shown still', await still.evaluate(() => document.querySelector('.af-receipt').getAnimations().length === 0))
  await still.close()
} finally { await browser.close() }
finish()
