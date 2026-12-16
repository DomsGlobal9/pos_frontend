/**
 * check-help-translations (16 Dec, owner: "all how it works also should be in all langs") -- every translated Help
 * page against its English page, with no browser:
 *   - the same parts: headings and steps, tip/note/warning/question boxes in the same order, the same links,
 *     pictures, numbered marks and list items (the Help Center shows English for a page that differs, so a
 *     mismatch here means readers silently get English);
 *   - a title, a summary and a "for" line;
 *   - every number and Rs amount of the English kept exactly;
 *   - screen and button names (the English **bold** words) kept in English: listed to read, as bold is also emphasis;
 *   - never that fabric details print on the bill (owner, 16 Dec).
 *
 *     node scripts/check-help-translations.mjs
 */
import fs from 'fs';
import path from 'path';

const ROOT = 'D:/villy/pos/frontend/src/help/content';
const LANGS = ['hi', 'te', 'ta', 'kn'];
let passed = 0, failed = 0;
const ok = (name, cond, detail = '') => {
  if (cond) passed++;
  else { failed++; console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

const split = (raw) => {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  return { meta, body: m ? raw.slice(m[0].length) : raw };
};
const parts = (body) => ({
  heads: (body.match(/^#{2,3}\s/gm) || []).length,
  boxes: (body.match(/^:::[a-z]+/gm) || []).join(','),
  links: (body.match(/\]\(([^)\s]+)/g) || []).join(','),
  marks: (body.match(/\[\[\d+\]\]/g) || []).join(','),
  steps: (body.match(/^\s*\d+\.\s/gm) || []).length,
  bullets: (body.match(/^\s*-\s/gm) || []).length
});
// Numbers as written, outside links and picture names (those are compared as links).
const numbers = (body) => (body.replace(/\]\([^)]*\)/g, ']').replace(/\[\[\d+\]\]/g, '').match(/\d+(?:,\d+)*(?:\.\d+)?/g) || []).sort();
const bolds = (body) => [...body.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1]);
const multiset = (list) => list.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());

const pages = fs.readdirSync(ROOT).filter(d => fs.statSync(path.join(ROOT, d)).isDirectory())
  .flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => /^[^.]+\.md$/.test(f)).map(f => `${d}/${f.slice(0, -3)}`));

const have = Object.fromEntries(LANGS.map(l => [l, 0]));
for (const page of pages) {
  const en = split(fs.readFileSync(path.join(ROOT, `${page}.md`), 'utf8'));
  const enParts = parts(en.body);
  const enNums = multiset(numbers(en.body));
  const enBold = bolds(en.body).filter(b => /^[\x20-\x7E→₹]+$/.test(b));   // English words: screen and button names
  for (const lang of LANGS) {
    const file = path.join(ROOT, `${page}.${lang}.md`);
    if (!fs.existsSync(file)) continue;
    have[lang]++;
    const tr = split(fs.readFileSync(file, 'utf8'));
    const where = `${page}.${lang}`;
    ok(`${where}: title, summary and for`, ['title', 'summary', 'for'].every(k => (tr.meta[k] ?? '').length > 0 || (en.meta[k] ?? '') === ''));
    const trParts = parts(tr.body);
    for (const k of Object.keys(enParts)) ok(`${where}: same ${k}`, trParts[k] === enParts[k], `English ${enParts[k]} | ${lang} ${trParts[k]}`);
    const trNums = multiset(numbers(tr.body));
    const lost = [...enNums].filter(([n, c]) => (trNums.get(n) || 0) < c).map(([n]) => n);
    ok(`${where}: every number and amount kept`, lost.length === 0, `missing: ${lost.join(' ')}`);
    const trBoldText = bolds(tr.body).join(' | ');
    const renamed = enBold.filter(b => !trBoldText.includes(b));
    // Bold is also used for emphasis ("Otherwise:"), which is translated: listed to read, not failed.
    if (renamed.length) console.log(`  look  ${where}: English bold not kept: ${renamed.slice(0, 8).join(' | ')}`);
    ok(`${where}: no blank heading or box`, !/^#{2,3}\s*$|^:::(tip|note|warning|faq)\s*$/m.test(tr.body));
  }
}
const all = (s) => fs.readdirSync(ROOT).flatMap(d => fs.statSync(path.join(ROOT, d)).isDirectory() ? fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(s)).map(f => fs.readFileSync(path.join(ROOT, d, f), 'utf8')) : []);
ok('nothing says fabric details print on the bill', !all('.md').some(t => /fabric[^.\n]{0,80}print|print[^.\n]{0,80}fabric/i.test(t)));

console.log(`pages ${pages.length}; translated: ${LANGS.map(l => `${l} ${have[l]}`).join(', ')}`);
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
