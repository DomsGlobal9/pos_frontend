/**
 * show-password-email -- screenshots of "Forgot your password?" by email, start to finish, at phone width
 * (25 Nov). Needs the local server started with DEV_MAIL_FILE (mail captured to that file).
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'
import { readFileSync, writeFileSync } from 'fs'
import { WEB, ok, finish } from './lib/pos.mjs'

const SHOTS = process.env.SHOTS
const MAIL = process.env.DEV_MAIL_FILE
const EMAIL = 'demo-owner@example.test'
const lastMail = (kind) => readFileSync(MAIL, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.kind === kind && m.to === EMAIL).at(-1)

console.log('\nshow-password-email\n')
writeFileSync(MAIL, '')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 380), height: Number(process.env.H ?? 860) } })
  await page.goto(`${WEB}/sell`)
  await page.getByRole('button', { name: 'Forgot your password?' }).click()
  await page.screenshot({ path: `${SHOTS}/ui-1-forgot.png`, fullPage: true })
  await page.getByLabel('Email address').fill(EMAIL)
  await page.getByRole('button', { name: 'Email me a link' }).click()
  ok('the link is asked for, and the screen says what happens next', await page.getByRole('status').filter({ hasText: '30 minutes' }).waitFor({ timeout: 10000 }).then(() => true, () => false))
  await page.screenshot({ path: `${SHOTS}/ui-2-sent.png`, fullPage: true })

  const mail = lastMail('reset')
  ok('the email arrives, with the link', !!mail && /\/reset#/.test(mail.text))
  const inbox = await browser.newPage({ viewport: { width: 380, height: 760 } })
  await inbox.setContent(mail.html)
  await inbox.screenshot({ path: `${SHOTS}/ui-3-email.png`, fullPage: true })

  const link = mail.text.match(/(http\S+\/reset#[\w.-]+)/)[1].replace(/^https?:\/\/[^/]+/, WEB)
  await page.goto(link)
  ok('the link opens "Choose a new password"', await page.getByRole('heading', { name: 'Choose a new password' }).waitFor({ timeout: 10000 }).then(() => true, () => false))
  await page.screenshot({ path: `${SHOTS}/ui-4-reset.png`, fullPage: true })
  await page.getByLabel('Password', { exact: true }).fill('demo-new-pass-2')
  await page.getByLabel('The same password again').fill('demo-new-pass-2')
  await page.getByRole('button', { name: 'Save and open the till' }).click()
  ok('saved, and the till opens', await page.waitForURL(/\/sell/, { timeout: 15000 }).then(() => true, () => false))
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${SHOTS}/ui-5-till.png` })
  const changed = lastMail('password-changed')
  if (changed) { await inbox.setContent(changed.html); await inbox.screenshot({ path: `${SHOTS}/ui-6-changed-email.png`, fullPage: true }) }
  ok('a "password changed" email follows', !!changed)
  await page.goto(link)
  ok('the same link again: refused in words', await page.getByRole('heading', { name: 'This link cannot be used' }).waitFor({ timeout: 10000 }).then(() => true, () => false))
  await page.screenshot({ path: `${SHOTS}/ui-7-used.png`, fullPage: true })
} finally { await browser.close() }
finish()
