import { useEffect, useRef, useState } from 'react'
import { openTill, loadTillStaff, switchPerson, closeThisTill, messageFor, requestPasswordLink } from '../lib/api.js'
import { tillOpened, personIn, tillClosed } from '../lib/session.js'
import { deviceId } from '../lib/device.js'
import { askYesNo } from './Ask.jsx'
import { AlertCircle, ArrowLeft, ArrowRight, ChevronRight, Delete, Eye, EyeOff, Loader2, Mail, Power, ScanLine, Store } from 'lucide-react'
import PinBox from './PinBox.jsx'
import AuthFrame, { AfProblem, afField, afLabel, afPrimary, afQuiet } from './AuthFrame.jsx'

/**
 * Signing in at the till. Approved layout 27 Sep.
 *
 *   OpenTill     an owner or manager opens the till on this device, once: email/phone + password
 *   WhoAtTill    staff tap their name and type their 4-digit PIN; the PIN goes in by itself at the
 *                fourth digit, and a keyboard works as well as the on-screen pad
 */
export function OpenTill({ onDone }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [shops, setShops] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  // 25 Nov: "Forgot your password?" is its own view: ask for a link by email, then "check your email".
  const [view, setView] = useState('signin')   // signin | forgot | sent
  const [resetEmail, setResetEmail] = useState('')
  const [resetProblem, setResetProblem] = useState(null)
  const [sentTo, setSentTo] = useState('')
  const [wait, setWait] = useState(0)

  // "Send again" waits a minute, as the server does.
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(w => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  function openForgot() {
    setResetEmail(login.includes('@') ? login.trim() : resetEmail)
    setResetProblem(null); setView('forgot')
  }
  function backToSignIn() { setView('signin'); setError(null) }

  async function askLink(e) {
    e?.preventDefault()
    const email = resetEmail.trim()
    if (!email) { setResetProblem('Enter the email you sign in with.'); return }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setResetProblem('That does not look like an email address.'); return }
    setBusy(true); setResetProblem(null)
    try { await requestPasswordLink(email); setSentTo(email); setWait(60); setView('sent') }
    catch (err) { setResetProblem(messageFor(err)) }
    finally { setBusy(false) }
  }

  async function submit(e, shopId) {
    e?.preventDefault()
    if (!login.trim()) { setError('Enter the email or phone you sign in with.'); return }
    if (!password) { setError('Enter your password.'); return }
    setBusy(true); setError(null)
    try {
      const r = await openTill({ login: login.trim(), password, deviceId: deviceId(), ...(shopId ? { shopId } : {}) })
      if (r.chooseShop) { setShops(r.chooseShop); return }
      tillOpened(r)
      onDone?.()
    } catch (err) { setError(messageFor(err)) } finally { setBusy(false) }
  }

  const otherWays = (
    <details style={s.ways}>
      <summary style={s.waysSummary}>Can't use email?</summary>
      <ul style={s.waysList} aria-label="Other ways in">
        <li><strong>Till still open on another device?</strong> Choose your name there and enter your PIN, then <strong>More → Staff</strong>, your name, <strong>Change</strong>, and type a new password.</li>
        <li><strong>Another owner?</strong> They can set a new password for you in <strong>More → Staff</strong>.</li>
        <li><strong>Otherwise</strong>, ask ScaleEzy support, or your Boutique app's administrator, for a new sign-in link.</li>
      </ul>
    </details>
  )
  const resetCaption = 'A new password changes only the password. Your PIN, staff and bills stay as they are.'

  if (view === 'forgot') return (
    <AuthFrame scene="mail" title="Reset your password" subtitle="Enter the email you sign in with. We'll email you a link to choose a new password; your PIN, staff and bills stay as they are." caption={resetCaption}>
      <form onSubmit={askLink} aria-label="Reset your password" noValidate style={s.form}>
        <div>
          <label htmlFor="reset-email" style={afLabel}>Email address</label>
          <input id="reset-email" type="email" value={resetEmail} onChange={e => setResetEmail(e.target.value)} placeholder="you@yourshop.com" style={afField}
            autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" autoFocus />
        </div>
        <AfProblem>{resetProblem}</AfProblem>
        <button type="submit" className="af-go" style={afPrimary(busy)} disabled={busy}>
          {busy ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Mail size={18} aria-hidden="true" />}{busy ? 'Sending…' : 'Email me a link'}
        </button>
        <button type="button" style={afQuiet} onClick={backToSignIn}><ArrowLeft size={16} aria-hidden="true" /> Back to sign in</button>
        {otherWays}
      </form>
    </AuthFrame>
  )

  if (view === 'sent') return (
    <AuthFrame scene="sent" title="Check your email" subtitle="Open the link in the email to choose a new password, then sign in here with it." caption={resetCaption}>
      <div style={s.form} role="region" aria-label="Check your email">
        <p style={s.sentText} role="status">If <strong style={s.email}>{sentTo}</strong> signs in to a POS shop as an owner or manager, a link is on its way. It works once, for 30 minutes.</p>
        <p style={s.small}>Not there in a few minutes? Look in spam or promotions, and check the email above is the one you sign in with.</p>
        <button type="button" style={s.again} disabled={busy || wait > 0} onClick={askLink}>
          {wait > 0 ? `Send again in ${wait}s` : busy ? 'Sending…' : 'Send again'}
        </button>
        <div style={s.row}>
          <button type="button" style={afQuiet} onClick={backToSignIn}><ArrowLeft size={16} aria-hidden="true" /> Back to sign in</button>
          <button type="button" style={afQuiet} onClick={() => { setView('forgot'); setResetProblem(null) }}>Use a different email</button>
        </div>
        {otherWays}
      </div>
    </AuthFrame>
  )

  return (
    <AuthFrame title="Open the till" subtitle="An owner or manager signs in once on this device. It stays open until someone closes it."
      footer={shops ? null : 'Staff do not sign in here. Once the till is open they choose their name.'}>
      {shops ? (
        <div style={s.form}>
          <p style={s.lead}>This login works in more than one shop. Which one is this till for?</p>
          {shops.map(sh => (
            <button type="button" key={sh.id} style={s.shop} disabled={busy} onClick={() => submit(null, sh.id)}>
              <Store size={18} aria-hidden="true" style={{ color: 'var(--brand-deep)', flexShrink: 0 }} /><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{sh.name}</span>
            </button>
          ))}
          <button type="button" style={afQuiet} onClick={() => setShops(null)}><ArrowLeft size={16} aria-hidden="true" /> Back</button>
        </div>
      ) : (
        <form onSubmit={submit} aria-label="Open the till" noValidate style={s.form}>
          <div>
            <label htmlFor="till-login" style={afLabel}>Email or phone</label>
            <input id="till-login" value={login} onChange={e => setLogin(e.target.value)} placeholder="you@yourshop.com" style={afField}
              autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
          </div>
          <div>
            <label htmlFor="till-password" style={afLabel}>Password</label>
            <div style={{ position: 'relative' }}>
              <input id="till-password" type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Your password"
                style={{ ...afField, paddingRight: 54 }} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              <button type="button" style={s.eye} onClick={() => setShow(!show)} aria-label={show ? 'Hide the password' : 'Show the password'}>
                {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <AfProblem>{error}</AfProblem>
          <button type="submit" className="af-go" style={afPrimary(busy)} disabled={busy}>
            {busy && <Loader2 size={18} className="spin" aria-hidden="true" />}{busy ? 'Opening…' : 'Open the till'}{!busy && <ArrowRight size={18} aria-hidden="true" />}
          </button>
          <button type="button" style={afQuiet} onClick={openForgot}>Forgot your password?</button>
        </form>
      )}
    </AuthFrame>
  )
}

export function WhoAtTill({ onDone }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef(null)

  useEffect(() => {
    loadTillStaff().then(setData).catch(err => setError(messageFor(err)))
  }, [])
  useEffect(() => { if (chosen) box.current?.focus() }, [chosen])

  // A scan is not a PIN (useScanGuard, below). A full PIN is sent a moment after its fourth digit, so a scanner's
  // fifth key can still call it off; a person (or a fast keypad) typing four digits never meets the wait.
  const [scanned, setScanned] = useState(false)
  const sending = useRef(null)
  const submitSoon = (v) => { clearTimeout(sending.current); sending.current = setTimeout(() => { sending.current = null; tryPin(v) }, 80) }
  useEffect(() => () => clearTimeout(sending.current), [])
  useScanGuard(sending, () => { clearTimeout(sending.current); sending.current = null; setPin(''); setError(null); setScanned(true) })
  useEffect(() => { if (pin) setScanned(false) }, [pin])
  // A keyboard types the PIN too, wherever the focus is.
  useEffect(() => {
    if (!chosen) return
    const onKey = (e) => {
      if (document.activeElement === box.current) return
      if (/^\d$/.test(e.key)) type(e.key)
      else if (e.key === 'Backspace') setPin(p => p.slice(0, -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function tryPin(value) {
    setBusy(true); setError(null)
    try {
      const r = await switchPerson({ userId: chosen.id, pin: value })
      personIn(r)
      onDone?.()
    } catch (err) {
      setError(messageFor(err)); setPin('')
    } finally { setBusy(false) }
  }
  function type(d) {
    if (busy) return
    const next = (pin + d).slice(0, 4)
    setPin(next)
    if (next.length === 4) submitSoon(next)
  }
  async function close() {
    if (!await askYesNo('Close the till on this device?', { note: 'An owner or manager will need to open it again.', confirmLabel: 'Close the till' })) return
    try { await closeThisTill() } catch { /* closing locally is what matters */ }
    tillClosed()
  }

  /*
   * REDONE 8 Dec (owner: "redesign this ui"). It was a small card with one half-width tile floating in grey -- the
   * one screen every cashier sees many times a day, and the only sign-in screen not in the till's own frame. Now
   * AuthFrame, as Open the till: the counter panel with the receipt printing, and on the right two steps --
   *   1. the people, one full-width row each: their initials, name and role, so the right one is found at a glance;
   *   2. "Hi, <name>": four PIN boxes and a big pad, "Not you?" to go back. The title changes, so the step slides in.
   * The PIN still goes in by itself at the fourth digit, and a keyboard still types it.
   */
  const shopName = data?.shop?.name
  const closeTill = <button type="button" className="who-close" onClick={close}><Power size={15} aria-hidden="true" />Close the till on this device</button>

  if (chosen) return (
    <AuthFrame title={`Hi, ${chosen.name}`} subtitle="Type your PIN: four numbers." caption="Your own PIN, so every bill says who made it." footer={closeTill}>
      <div className="who-me">
        <Initials name={chosen.name} />
        <span className="who-me-text"><strong>{chosen.name}</strong><span>{roleWord(chosen.role)}{shopName ? ` at ${shopName}` : ''}</span></span>
        <button type="button" className="who-back" onClick={() => { setChosen(null); setPin(''); setError(null); setScanned(false) }}><ArrowLeft size={15} aria-hidden="true" />Not you?</button>
      </div>
      <PinBox ref={box} value={pin} aria-label="PIN"
        onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); setPin(v); if (v.length === 4) submitSoon(v) }}
        style={s.pinBox} disabled={busy} />
      <div className={`who-cells${error ? ' is-wrong' : ''}`} aria-hidden="true" key={error ?? 'cells'}>
        {[0, 1, 2, 3].map(i => <span key={i} className={`who-cell${i < pin.length ? ' is-on' : ''}${i === pin.length && !busy ? ' is-next' : ''}`} />)}
      </div>
      {/* One line under the boxes, always there, so "Checking…" or a wrong PIN never pushes the pad down under a thumb. */}
      <PinState error={error} busy={busy} scanned={scanned} />
      <div className="who-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} type="button" className="who-key" onClick={() => type(d)} disabled={busy}>{d}</button>)}
        <span />
        <button type="button" className="who-key" onClick={() => type('0')} disabled={busy}>0</button>
        <button type="button" className="who-key is-soft" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete" disabled={busy || !pin}><Delete size={22} aria-hidden="true" /></button>
      </div>
    </AuthFrame>
  )

  return (
    <AuthFrame title="Who's at the till?" subtitle={shopName ? `${shopName}. Choose your name, then type your PIN.` : 'Choose your name, then type your PIN.'}
      caption="Your own PIN, so every bill says who made it." footer={closeTill}>
      {!data && !error && <p className="who-note"><Loader2 size={16} className="spin" aria-hidden="true" />Finding who works here…</p>}
      {scanned && <p className="who-note is-scan" role="status"><ScanLine size={16} aria-hidden="true" />{SCAN_SAID}</p>}
      {data && data.staff.length === 0 && <p className="who-note">Nobody has a PIN yet. The owner adds staff under More → Staff.</p>}
      {data && data.staff.length > 0 && (
        <ul className="who-list" aria-label="People at this shop">
          {data.staff.map(p => (
            <li key={p.id}>
              <button type="button" className="who-person" onClick={() => { setChosen(p); setPin(''); setError(null); setScanned(false) }}>
                <Initials name={p.name} />
                <span className="who-person-text"><strong>{p.name}</strong><span>{roleWord(p.role)}</span></span>
                <ChevronRight size={18} aria-hidden="true" className="who-go" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <AfProblem>{error}</AfProblem>
    </AuthFrame>
  )
}

/*
 * A SCAN IS NOT A PIN (8 Dec). After the idle sign-out a cashier often scans the next piece before choosing their
 * name, and a scanner is a keyboard: a barcode's digits went into the PIN boxes, four of them made a PIN attempt,
 * and wrong attempts count towards locking the person out. Five keys in a row under 40 ms apart is a scanner: a PIN
 * is four, a barcode is longer (8 Dec, later: three was too few -- a fast keypad, and the checks, type four that quick).
 * From the fifth key the burst is dropped -- the PIN about to go is called off, the rest of the digits, and the Enter at
 * its end, which would press a focused name -- the boxes are emptied, and the cashier is told what to do.
 * 21 Dec: a scanner that paused once was missed, and its four digits went as a wrong PIN. So a fifth digit while a
 * full PIN is waiting to go (80 ms) is a scan too, however the digits before it were spaced; and so is an Enter
 * within 40 ms of the key before it, which would have pressed the focused name.
 */
function useScanGuard(sending, onScan) {
  const said = useRef(onScan)
  said.current = onScan
  useEffect(() => {
    let last = 0, fast = 0, inBurst = false, quiet
    const onKey = (e) => {
      const now = e.timeStamp || performance.now()
      fast = now - last < 40 ? fast + 1 : 0
      last = now
      if (fast >= 4 || (sending.current ? /^\d$/.test(e.key) : e.key === 'Enter' && fast >= 1)) inBurst = true
      if (!inBurst) return
      e.preventDefault()
      e.stopPropagation()
      said.current()
      clearTimeout(quiet)
      quiet = setTimeout(() => { inBurst = false }, 250)
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(quiet) }
  }, [])
}

/** The one line under the PIN boxes: a wrong PIN, a scan, "Checking…", or kept empty so nothing moves. */
function PinState({ error, busy, scanned }) {
  if (error && !busy) return <p className="who-state is-bad" role="alert"><AlertCircle size={16} aria-hidden="true" />{error}</p>
  if (scanned && !busy) return <p className="who-state is-note" role="status"><ScanLine size={16} aria-hidden="true" />{SCAN_SAID_PIN}</p>
  return <p className="who-state" aria-live="polite">{busy ? <><Loader2 size={15} className="spin" aria-hidden="true" />Checking…</> : ' '}</p>
}

// What a scan here is told: on the names, and on the PIN step (one short line, so the pad does not move).
const SCAN_SAID = 'That was a scan. Choose your name and type your PIN first, then scan the piece.'
const SCAN_SAID_PIN = 'That was a scan. Type your PIN first, then scan it.'

/** "Owner", "Manager", "Cashier" -- whatever case the server sends. */
const roleWord = (role) => role ? role.charAt(0).toUpperCase() + role.slice(1).toLowerCase() : ''

/** A person's initials in a round badge: up to two letters, from their first and last names. Decoration only. */
function Initials({ name }) {
  // Words that start with a letter: "Lakshmi (owner)" is LA, not "L(".
  const parts = String(name ?? '').trim().split(/\s+/).filter(w => /^\p{L}/u.test(w))
  const letters = (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?').slice(0, 2)).toUpperCase()
  return <span className="who-initials" aria-hidden="true">{letters}</span>
}

const s = {
  // 25 Nov: opening the till and the forgot-password views, inside AuthFrame.
  form: { display: 'grid', gap: 18, minWidth: 0 },
  eye: { position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 44, minHeight: 44, padding: 0, display: 'grid', placeItems: 'center', background: 'none', border: 'none', boxShadow: 'none', color: 'var(--ink-soft)' },
  lead: { margin: 0, color: 'var(--ink-soft)', fontSize: 14.5, lineHeight: 1.6 },
  shop: { ...afField, height: 'auto', minHeight: 52, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', fontWeight: 600 },
  sentText: { margin: 0, fontSize: 15, lineHeight: 1.6 },
  email: { overflowWrap: 'anywhere' },
  small: { margin: 0, color: 'var(--ink-soft)', fontSize: 13.5, lineHeight: 1.55 },
  again: { width: '100%', height: 52, borderRadius: 999, fontSize: 15.5, fontWeight: 700 },
  row: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 12px' },
  ways: { borderTop: '1px solid var(--line)', paddingTop: 12, fontSize: 14, color: 'var(--ink-soft)' },
  waysSummary: { cursor: 'pointer', fontWeight: 600, minHeight: 40, display: 'flex', alignItems: 'center' },
  waysList: { margin: '8px 0 0', padding: '12px 14px 12px 30px', display: 'grid', gap: 8, fontSize: 13.5, lineHeight: 1.55, color: 'var(--ink)', background: 'var(--brand-tint)', border: '1px solid var(--brand-tint-strong)', borderRadius: 12 },
  pinBox: { position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' },
}
