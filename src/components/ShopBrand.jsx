import { useEffect, useState } from 'react'
import '@fontsource/fraunces/600.css'
import './shop-brand.css'

/*
 * THE SHARED SHOP BRAND (28 Dec 2026), the same in POS, CRM and Inventory: CRM's components/ShopBrand.jsx is the source.
 * POS's own parts only: the shop's name and logo come in as props (the till has them from /shop already), the
 * `room` each place gives the name, and `compact` for the phone's 26 px top bar, where the name is printed beside it
 * anyway -- there only a real picture takes a turn.
 */
const TURN = 3000
const CALM = '(prefers-reduced-motion: reduce)'
const INDIAN = /[\u0900-\u0DFF]/
const LETTERS = 'Fraunces, "Nirmala UI", Georgia, serif' // the same list as in shop-brand.css

/**
 * How the shop's name is written when it stands alone: large when short, a step smaller until it fits on one line, and
 * small enough for two lines when it does not. Measured, not guessed from the number of letters. `room` is the widest
 * one line may be, in px.
 */
async function sizeOf(name, room) {
  const indian = INDIAN.test(name), letters = name.replace(/\p{M}/gu, '').length
  const steps = indian ? (letters <= 6 ? [24, 20, 16] : [20, 16]) : letters <= 6 ? [31, 26, 22, 19, 17] : letters <= 13 ? [22, 19, 17] : [17]
  // The lettering has to be here before it can be measured. If it never comes, the device's own is measured.
  try { await document.fonts?.load(`600 31px ${LETTERS}`, name.replace(/\s/g, '')) } catch { /* the device's own then */ }
  const pen = document.createElement('canvas').getContext('2d')
  const fits = (px, text) => { pen.font = `600 ${px}px ${LETTERS}`; return pen.measureText(text).width <= room }
  const one = pen && steps.find(px => fits(px, name))
  if (one) return { name, size: one, one: true }
  const words = name.split(/\s+/), last = steps.at(-1)
  const twoLines = (px) => words.some((_, i) => i > 0 && fits(px, words.slice(0, i).join(' ')) && fits(px, words.slice(i).join(' ')))
  return { name, size: (pen && [last, last - 1, last - 2, last - 3].find(twoLines)) || last, one: false }
}

/**
 * Our logo and the shop's own, taking turns every 3 seconds (the owner, 28 Dec). `children` is ours.
 *
 * A shop with no logo, or one whose picture will not open, has its name set like a shop sign in its place. Ours is alone
 * until the picture has really loaded. A wide logo stands alone; a square or tall one gets the name beside it.
 *
 * A timer turns them, and nothing runs in between: an endless animation kept a till with no graphics chip busy enough to
 * time out a manager's approval (POS's sell test, 28 Dec). It rests while the page is hidden; with less motion asked
 * for, the shop's stands still.
 */
export default function ShopBrand({ children, logoUrl, name: rawName, room = 166, compact = false, className = '' }) {
  const url = typeof logoUrl === 'string' && logoUrl.trim() ? logoUrl.trim() : null
  const name = String(rawName ?? '').trim()
  const [picture, setPicture] = useState(null) // { url, ratio }; ratio 0 when it would not open
  const [sign, setSign] = useState(null) // { name, size, one }
  const [calm, setCalm] = useState(() => !!window.matchMedia?.(CALM).matches)
  const [theirs, setTheirs] = useState(false) // whose turn it is

  useEffect(() => {
    if (!url) return undefined
    let here = true
    const img = new Image()
    // An SVG without a size of its own says 0: taken as square.
    img.onload = () => here && setPicture({ url, ratio: img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1 })
    img.onerror = () => here && setPicture({ url, ratio: 0 })
    img.src = url
    return () => { here = false }
  }, [url])

  useEffect(() => {
    if (!name || compact) return undefined
    let here = true
    sizeOf(name, room).then(s => here && setSign(s))
    return () => { here = false }
  }, [name, room, compact])

  useEffect(() => {
    const ask = window.matchMedia?.(CALM), heard = () => setCalm(ask.matches)
    ask?.addEventListener?.('change', heard)
    return () => ask?.removeEventListener?.('change', heard)
  }, [])

  const looked = !url || picture?.url === url
  const ratio = url && looked ? picture.ratio : 0
  // The top bar: only a real picture takes a turn (the shop's name is already beside it).
  const ready = compact ? ratio > 0 : looked && (ratio > 0 || (!!name && sign?.name === name))
  const kind = ratio >= 2 ? 'wide' : ratio > 0 ? 'beside' : 'sign'

  useEffect(() => {
    if (!ready || calm) return undefined
    let timer = null
    const go = () => { clearInterval(timer); timer = document.hidden ? null : setInterval(() => setTheirs(t => !t), TURN) }
    go()
    document.addEventListener('visibilitychange', go)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', go) }
  }, [ready, calm])

  return (
    <span className={`shop-brand${ready ? ' turns' : ''}${ready && (theirs || calm) ? ' theirs' : ''} ${className}`} data-shop-brand>
      <span className="shop-brand-ours">{children}</span>
      {ready && (
        <span className={`shop-brand-shop ${kind}`}>
          {ratio > 0 && <img src={url} alt={kind === 'wide' || !name ? name || 'Shop logo' : ''} />}
          {!compact && kind !== 'wide' && name && (
            <b className={`${INDIAN.test(name) ? 'indian' : ''}${kind === 'sign' && sign?.one ? ' one' : ''}`} style={kind === 'sign' && sign ? { fontSize: sign.size } : undefined}>{name}</b>
          )}
        </span>
      )}
    </span>
  )
}
