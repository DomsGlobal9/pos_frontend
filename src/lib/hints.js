import { useCallback, useEffect, useState } from 'react'

/**
 * THE TILL'S HINTS IN THE CHOSEN LANGUAGE (16 Dec, owner: "yes translate the till hints too"). Only the short
 * explaining sentences: headings, buttons and screen names stay English, and so does the printed bill. The language
 * is the Help Center's choice (scaleezy_help_lang), followed as it changes; a sentence with no translation is shown
 * in English. A language is fetched only when chosen.
 */
const KEY = 'scaleezy_help_lang'
const LOAD = { hi: () => import('./hints/hi.js'), te: () => import('./hints/te.js'), ta: () => import('./hints/ta.js'), kn: () => import('./hints/kn.js') }
const loaded = {}
const chosen = () => { try { const v = localStorage.getItem(KEY); return LOAD[v] ? v : 'en' } catch { return 'en' } }

export function useHint() {
  const [lang, setLang] = useState(chosen)
  const [words, setWords] = useState(() => loaded[chosen()] ?? null)
  useEffect(() => {
    const again = () => setLang(chosen())
    window.addEventListener('storage', again)
    window.addEventListener('scaleezy:help-lang', again)
    return () => { window.removeEventListener('storage', again); window.removeEventListener('scaleezy:help-lang', again) }
  }, [])
  useEffect(() => {
    let alive = true
    if (lang === 'en') { setWords(null); return undefined }
    LOAD[lang]().then(m => { loaded[lang] = m.default; if (alive) setWords(m.default) }).catch(() => { /* offline: English */ })
    return () => { alive = false }
  }, [lang])
  const say = useCallback((text, vars) => {
    const said = (lang !== 'en' && words?.[text]) || text
    return vars ? said.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : said
  }, [lang, words])
  // The language actually on screen (English until a language's words arrive), and whether it changed here.
  say.lang = lang !== 'en' && words ? lang : 'en'
  return say
}
