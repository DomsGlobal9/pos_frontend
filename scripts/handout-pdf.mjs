/**
 * handout-pdf -- POS's handout for the Boutique developers as a PDF, beside the Markdown (20 Nov).
 *
 *   node scripts/handout-pdf.mjs
 *
 * Reads D:\villy\pos\handouts\ScaleEzy-POS-Boutique-Counter-API.md, renders it with plain print styles,
 * and prints it with Chrome to the same folder.
 */
import { readFileSync, writeFileSync } from 'fs'
import { marked } from 'marked'
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs'

const DIR = 'D:/villy/pos/handouts'
const NAME = process.argv[2] ?? 'ScaleEzy-POS-Boutique-Counter-API'
const md = readFileSync(`${DIR}/${NAME}.md`, 'utf8')
const body = marked.parse(md)
const html = `<!doctype html><html><head><meta charset="utf-8"><title>${NAME}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font: 10.5pt/1.5 "Segoe UI", system-ui, sans-serif; color: #1b1f1d; }
  h1 { font-size: 19pt; margin: 0 0 8pt; }
  h2 { font-size: 14pt; margin: 18pt 0 6pt; border-bottom: 1px solid #d5dbd7; padding-bottom: 3pt; break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 14pt 0 4pt; break-after: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0; }
  td, th { border: 1px solid #d5dbd7; padding: 4pt 6pt; vertical-align: top; text-align: left; }
  code { font: 9pt Consolas, monospace; background: #f1f4f2; padding: 0 2pt; border-radius: 2pt; }
  pre { background: #f6f8f7; border: 1px solid #e1e6e3; padding: 6pt 8pt; border-radius: 3pt; white-space: pre-wrap; word-break: break-word; font-size: 8.5pt; break-inside: auto; }
  pre code { background: none; padding: 0; font-size: 8.5pt; }
  a { color: #1f5a3c; text-decoration: none; }
  ul { padding-left: 16pt; }
</style></head><body>${body}</body></html>`
writeFileSync(`${DIR}/.${NAME}.html`, html)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
await page.setContent(html, { waitUntil: 'load' })
await page.pdf({ path: `${DIR}/${NAME}.pdf`, format: 'A4', printBackground: true, displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="font:8pt Segoe UI,sans-serif;color:#777;width:100%;text-align:center">ScaleEzy POS: Boutique counter API &middot; page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' } })
await browser.close()
console.log(`${DIR}/${NAME}.pdf`)
