import { useLayoutEffect, useRef, useState } from 'react'

/**
 * THE LANGUAGE OF THE TILL'S HINTS (16 Dec, owner: "add language buttons on the More screen"). The same choice as the
 * Help Center (scaleezy_help_lang), so either changes both. Only the explaining sentences change; names stay English.
 * One bead glides to the language picked, as in Help. Its own small file: the Help pages are a separate download.
 */
const KEY = 'scaleezy_help_lang'
const NAMES = [['en', 'English'], ['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['ta', 'தமிழ்'], ['kn', 'ಕನ್ನಡ']]
const chosen = () => { try { const v = localStorage.getItem(KEY); return NAMES.some(([c]) => c === v) ? v : 'en' } catch { return 'en' } }

export default function LangButtons() {
  const row = useRef(null)
  const moved = useRef(false)
  const [lang, setLang] = useState(chosen)
  const [bead, setBead] = useState(null)
  useLayoutEffect(() => {
    const place = () => {
      const on = row.current?.querySelector(`[data-lang="${lang}"]`)
      if (on) setBead({ x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [lang])
  const pick = (code) => {
    if (code === lang) return
    moved.current = true
    setLang(code)
    try { localStorage.setItem(KEY, code) } catch { /* storage unavailable: this visit only */ }
    window.dispatchEvent(new CustomEvent('scaleezy:help-lang', { detail: code }))
  }
  return (
    <div className="lang-row" ref={row} role="radiogroup" aria-label="Language of the hints">
      {bead && <span aria-hidden="true" className={`lang-bead${moved.current ? ' glide' : ''}`} style={{ width: bead.w, height: bead.h, transform: `translate(${bead.x}px, ${bead.y}px)` }} />}
      {NAMES.map(([code, name]) => (
        <button key={code} type="button" role="radio" aria-checked={lang === code} lang={code} data-lang={code} className={`lang-btn${lang === code ? ' on' : ''}`} onClick={() => pick(code)}>{name}</button>
      ))}
    </div>
  )
}
