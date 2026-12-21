import { useState } from 'react'
import { Monitor } from 'lucide-react'
import { useOutbox } from '../lib/outbox.js'
import { staffToken, personOut } from '../lib/session.js'

/*
 * THE POS DOES NOT RUN ON PHONES (7 Dec 2026, owner: "it shouldnt work, did u seen anywhere billing from mobile";
 * chose blocking the whole POS on phones). Billing is done at the counter, on a computer or a tablet.
 *
 * A phone is a touch screen whose short side is under 600px (every phone, no tablet: a 7-inch tablet is 600+), or
 * one nearly twice as long as it is wide, which catches a phone in "desktop site" mode.
 * The SCREEN is measured, not the window, so a computer with a narrow window, or a tablet in split screen, is never
 * taken for a phone. Open on a phone: a customer's receipt link, and the first page with its sign-in and PIN screens
 * (17 Dec, owner) -- nothing past them -- and the links to choose a password (21 Dec, owner), which stop once it is
 * chosen. The guide and setup are inside the gate.
 *
 * Bills made offline on a phone before this rule are never stranded: while any are still on the phone, the till
 * stays open with a notice so they are sent (or settled on the Sync screen); then the phone is turned away.
 */
export function isPhone() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  // The browser saying it is a phone is enough, whatever size its screen claims to be (17 Dec: a large phone, or one
  // with small "display size" set, can report 600px or more). iPads and Android tablets do not say Mobile.
  if (navigator.userAgentData?.mobile === true || /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(navigator.userAgent)) return true
  const is = (q) => window.matchMedia(q).matches
  // Touch: a finger is the main pointer, or there is touch and no mouse or trackpad at all.
  const touch = is('(pointer: coarse)') || (navigator.maxTouchPoints > 0 && !is('(any-pointer: fine)'))
  if (!touch) return false
  const w = window.screen?.width || Infinity
  const h = window.screen?.height || Infinity
  // The short side -- or the SHAPE (17 Dec: the owner billed on a phone). A phone asking for the "desktop site" can
  // report a wide screen, but it stays long and thin (about 2 : 1); tablets are 4:3 to 16:10.
  return Math.min(w, h) < 600 || Math.max(w, h) / Math.min(w, h) >= 1.9
}

export default function PhoneGate({ children }) {
  // Read once: a phone does not become a tablet, and rotating it must not flip the answer.
  const [phone] = useState(isPhone)
  const { items } = useOutbox()
  if (!phone) return children
  if (items.length > 0) {
    return (
      <>
        <div style={s.notice} role="status">
          This POS no longer runs on phones. {items.length === 1 ? '1 bill made here is' : `${items.length} bills made here are`} still
          on this phone: keep it open until {items.length === 1 ? 'it is' : 'they are'} sent (More, then Sync), then bill on the counter computer or tablet.
        </div>
        {children}
      </>
    )
  }
  return (
    <main style={s.page}>
      <div style={s.card}>
        <span style={s.icon} aria-hidden="true"><Monitor size={30} /></span>
        <h1 style={s.title}>Open the POS on the counter computer or tablet</h1>
        <p style={s.text}>Billing is done at the counter. This POS does not run on phones.</p>
        <p style={s.small}>A customer's bill link still opens on any phone.</p>
        {staffToken() && <button type="button" onClick={() => personOut()}>Sign out</button>}
      </div>
    </main>
  )
}

const s = {
  page: { minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, background: 'var(--bg)' },
  card: { maxWidth: 420, display: 'grid', justifyItems: 'center', gap: 12, textAlign: 'center' },
  icon: { width: 64, height: 64, borderRadius: 20, display: 'grid', placeItems: 'center', background: 'var(--brand-tint)', color: 'var(--brand-deep)' },
  title: { margin: 0, fontSize: 22, lineHeight: 1.25, color: 'var(--ink)', textWrap: 'balance' },
  text: { margin: 0, fontSize: 16, lineHeight: 1.5, color: 'var(--ink)' },
  small: { margin: 0, fontSize: 14, color: 'var(--ink-soft)' },
  notice: { padding: '10px 16px', background: 'var(--warn-tint)', color: 'var(--ink)', fontSize: 14, lineHeight: 1.45, borderBottom: '1px solid var(--line)' }
}
