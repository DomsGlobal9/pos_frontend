import { useEffect, useRef, useState } from 'react'
import { useOutletContext, Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { loadShift, openShift, moveCash, closeShift, rupees, messageFor } from '../lib/api.js'
import { newOnceKey } from '../lib/basket.js'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import { useOutbox } from '../lib/outbox.js'
import useEscape from '../lib/useEscape.js'
import { BackButton } from '../components/NavLinks.jsx'

/**
 * WF-SHIFT-01 and WF-CASH-01. POS-SHIFT-001..009.
 *
 * One drawer, from counting the float in to counting the takings out.
 *
 * THE CLOSE IS A BLIND COUNT. The person closing types what they counted BEFORE the till says what
 * it expected. If it does not match, they can count again or say what happened -- but they are not
 * told the figure to aim for, because then the count is a copy. Every mismatched count is kept in
 * the audit trail, so a drawer that took five tries is visible to the owner.
 *
 * A cashier does not see the expected figure while the shift is open, for the same reason. A
 * manager does. Once a shift is closed, its difference is shown to everyone -- that is the point.
 */
/**
 * 20 Dec: "Close shift" appears right where "Open shift" was, so a double tap on Open opened the shift and
 * then pressed Close on the new screen. It is switched off for the first second after it appears.
 */
function CloseButton({ onClick }) {
  const [ready, setReady] = useState(false)
  useEffect(() => { const t = setTimeout(() => setReady(true), 1000); return () => clearTimeout(t) }, [])
  return <button style={{ ...s.primary, ...(ready ? null : { opacity: 0.5 }) }} disabled={!ready} onClick={onClick}>Close shift</button>
}

export default function Shift() {
  const { shop } = useOutletContext() ?? {}
  const counter = shop?.counters?.[0]
  const queryClient = useQueryClient()
  const [cash, setCash] = useState(null)       // 'IN' | 'OUT'
  const [closing, setClosing] = useState(false)

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['shift', counter?.id],
    queryFn: () => loadShift(counter.id),
    enabled: !!counter
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['shift'] })
    queryClient.invalidateQueries({ queryKey: ['home'] })
  }

  if (!counter) return <p style={s.state}>Loading the till…</p>
  if (isLoading) return <p style={s.state}>Loading the drawer…</p>
  if (isError) return <p style={{ ...s.state, ...s.bad }}>{messageFor(error)}</p>

  const shift = data.open

  return (
    <div className="screen"><BackButton />
      <div className="screen-head"><h1>Shift · {data.counter.name}</h1></div>

      {/* Today's drawer on the left, the shifts before it on the right; one column on a tablet (7 Dec). */}
      <div className="cols">
        <div>
          {!shift && <OpenForm key={data.suggestedOpeningPaise ?? 'none'} counterId={counter.id} suggested={data.suggestedOpeningPaise} onOpened={refresh} />}

          {shift && (
            <>
              {shift.openSinceYesterday && (
                <p style={s.warnBox}>
                  This shift has been open since {when(shift.openedAt)}. Count the drawer and close it, then open
                  today's.
                </p>
              )}

              <section className="panel">
                <h2>Open now</h2>
                <div>Open since <b>{when(shift.openedAt)}</b>{shift.openedBy ? ` · ${shift.openedBy}` : ''}</div>
                <div style={s.muted}>Float counted in: {rupees(shift.openingCashPaise)}</div>
                <div style={s.actions}>
                  <button onClick={() => setCash('IN')}>Cash in</button>
                  <button onClick={() => setCash('OUT')}>Cash out</button>
                  {shift.mayClose && <CloseButton onClick={() => setClosing(true)} />}
                </div>
              </section>

              {/* A manager sees the till's answer. A cashier does not, until their count is in. */}
              {shift.figures && (
                <section className="panel" style={{ gap: 6 }}>
                  <h2>The drawer</h2>
                  <Line label="Float" value={shift.figures.openingPaise} />
                  <Line label="Cash sales" value={shift.figures.cashSalesPaise} />
                  <Line label="Cash refunds" value={-shift.figures.cashRefundsPaise} />
                  <Line label="Cash in" value={shift.figures.cashInPaise} />
                  <Line label="Cash out" value={-shift.figures.cashOutPaise} />
                  {(shift.figures.voucherCashPaise ?? 0) > 0 && <Line label="Cash for gift vouchers" value={shift.figures.voucherCashPaise} />}
                  <div style={{ ...s.line, ...s.total }}>
                    <span>Should be in the drawer</span><b>{rupees(shift.figures.expectedPaise)}</b>
                  </div>
                </section>
              )}

              {shift.movements.length > 0 && (
                <section className="panel">
                  <h2>Cash in and out</h2>
                  <ul style={s.list}>
                    {shift.movements.map(m => (
                      <li key={m.id} style={s.row}>
                        <span>
                          {m.reason}
                          <span style={s.muted}> · {time(m.createdAt)}{m.by ? ` · ${m.by}` : ''}</span>
                        </span>
                        <b>{m.direction === 'IN' ? '+' : '−'}{rupees(m.amountPaise)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <div>
          <section className="panel">
            <h2>Recent shifts</h2>
            {data.recent.length === 0 && <p style={{ ...s.muted, fontSize: 14 }}>None closed here yet.</p>}
            {data.recent.length > 0 && (
              <ul style={s.list}>
                {data.recent.map(r => (
                  <li key={r.id} style={s.row}>
                    <span>
                      {when(r.closedAt)}
                      <span style={s.muted} className="line">
                        counted {rupees(r.countedCashPaise)}{r.closedBy ? ` · ${r.closedBy}` : ''}
                        {r.closingNote ? ` · "${r.closingNote}"` : ''}
                      </span>
                    </span>
                    <Difference paise={r.differencePaise} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {cash && shift && (
        <CashSheet
          direction={cash}
          counterId={counter.id}
          onDone={() => { setCash(null); refresh() }}
          onCancel={() => setCash(null)}
        />
      )}

      {closing && shift && (
        <CloseSheet
          shiftId={shift.id}
          onDone={() => {
            // It is closed: never show it open again while the fresh figures load (a second Close would be refused).
            queryClient.setQueryData(['shift', counter.id], d => d && { ...d, open: null })
            setClosing(false)
            refresh()
          }}
          onCancel={() => setClosing(false)}
        />
      )}
    </div>
  )
}

/** POS-SHIFT-001. The float, prefilled with what the last shift on this counter was counted at. */
function OpenForm({ counterId, suggested, onOpened }) {
  const offered = suggested != null ? String(suggested / 100) : ''
  const [amount, setAmount] = useState(offered)
  // While the offered figure is untouched, the first thing typed replaces it, as if it were selected:
  // typed after it, 22599 + 5000 became 225995000 (found live 7 Oct). Backspace edits it as usual.
  const [untouched, setUntouched] = useState(offered !== '')
  function type(value) {
    setAmount(untouched && value.length > offered.length && value.startsWith(offered) ? value.slice(offered.length) : value)
    setUntouched(false)
  }
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const paise = toPaise(amount)
    if (paise === null || busy) return
    setBusy(true)
    try {
      await openShift({ counterId, openingCashPaise: paise })
      toast.success('Shift open.')
      onOpened()
    } catch (err) {
      toast.error(messageFor(err))
      onOpened()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form style={s.card} onSubmit={submit}>
      <p style={{ margin: 0 }}>No shift is open. Count the cash in the drawer and open one.</p>
      <label style={s.label}>
        Cash in the drawer now
        <input inputMode="decimal" value={amount} onChange={e => type(e.target.value)} onFocus={e => e.target.select()} aria-label="Opening cash" autoFocus />
      </label>
      {suggested != null && <p style={s.muted}>The last shift here was counted at {rupees(suggested)}.</p>}
      <button type="submit" style={s.primary} disabled={toPaise(amount) === null || busy}>
        {busy ? 'Opening…' : 'Open shift'}
      </button>
    </form>
  )
}

const REASONS = {
  IN: ['Change float top-up', 'Owner added cash'],
  OUT: ['Courier', 'Tea and snacks', 'Bank deposit', 'Supplier paid']
}

/**
 * WF-CASH-01. POS-SHIFT-003, -004. Amount, reason -- the person is whoever is signed in.
 * A cashier's cash OUT opens the manager sheet, in place, exactly like a big discount.
 */
function CashSheet({ direction, counterId, onDone, onCancel }) {
  useEscape(onCancel)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [need, setNeed] = useState(null)
  const [approvalError, setApprovalError] = useState('')
  // One key per opening of the sheet: a double press records the cash once.
  const [onceKey] = useState(newOnceKey)
  const box = useRef(null)
  useEffect(() => { box.current?.focus() }, [])

  const paise = toPaise(amount)
  const ready = paise !== null && paise > 0 && reason.trim().length >= 3

  async function send(approval) {
    setBusy(true)
    try {
      await moveCash({ counterId, direction, amountPaise: paise, reason: reason.trim(), onceKey, ...(approval ? { approval } : {}) })
      toast.success(direction === 'IN' ? `${rupees(paise)} in, recorded.` : `${rupees(paise)} out, recorded.`)
      onDone()
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'APPROVAL_REQUIRED' && !approval) { setApprovalError(''); setNeed(details) }
      else if (approval) setApprovalError(messageFor(err))
      else toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={s.backdrop} role="dialog" aria-label={direction === 'IN' ? 'Cash in' : 'Cash out'}>
      <form style={s.sheet} onSubmit={e => { e.preventDefault(); if (ready && !busy) send() }}>
        <b style={{ fontSize: 17 }}>{direction === 'IN' ? 'Cash into the drawer' : 'Cash out of the drawer'}</b>
        <label style={s.label}>
          Amount
          <input ref={box} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount" />
        </label>
        <div style={s.chips}>
          {REASONS[direction].map(r => (
            <button type="button" key={r} aria-pressed={reason === r}
              style={{ ...s.chip, ...(reason === r ? s.chipOn : null) }} onClick={() => setReason(r)}>{r}</button>
          ))}
        </div>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="What for" aria-label="What for" maxLength={200} />
        {direction === 'OUT' && paise > 0 && (
          <p style={s.muted}>The drawer should then hold {rupees(paise)} less.</p>
        )}
        <div style={s.sheetActions}>
          <button type="button" onClick={onCancel}>Back</button>
          <button type="submit" style={s.primary} disabled={!ready || busy}>{busy ? 'Saving…' : 'Record'}</button>
        </div>
      </form>

      {need && (
        <ApprovalSheet need={need} error={approvalError} busy={busy}
          onCancel={() => setNeed(null)} onApprove={(yes) => send(yes)} />
      )}
    </div>
  )
}

/**
 * POS-SHIFT-006..008. Count first. The expected figure appears only after the shift is closed.
 * A mismatch opens a note box and leaves the amount editable -- counting again is allowed and
 * normal; the attempt is on the audit trail either way.
 */
function CloseSheet({ shiftId, onDone, onCancel }) {
  // Once closed, Esc is Done: Back would show the shift open again.
  useEscape(() => (result ? onDone() : onCancel()))
  const [amount, setAmount] = useState('')
  // Count note by note (10 Oct): adding 500s, 200s and coins in the head is where a false "short" comes from.
  const [notes, setNotes] = useState(null)
  function countNote(key, value) {
    const next = { ...notes, [key]: value }
    setNotes(next)
    const rupeesIn = NOTES.reduce((sum, n) => sum + n * (parseInt(next[n], 10) || 0), 0) + (Number(next.coins) || 0)
    setAmount(String(Math.round(rupeesIn * 100) / 100))
  }
  const [note, setNote] = useState('')
  const [askNote, setAskNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const box = useRef(null)
  // Cash sales kept on this till are not in the figure the till expects until they are sent.
  const { items: waiting } = useOutbox()
  useEffect(() => { box.current?.focus() }, [])

  const paise = toPaise(amount)

  async function submit(event) {
    event.preventDefault()
    if (paise === null || busy) return
    setBusy(true)
    try {
      const closed = await closeShift(shiftId, { countedCashPaise: paise, ...(note.trim() ? { note: note.trim() } : {}) })
      setResult(closed)
    } catch (err) {
      if (err?.response?.data?.details?.code === 'COUNT_MISMATCH') setAskNote(true)
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    return (
      <div style={s.backdrop} role="dialog" aria-label="Shift closed">
        <div style={s.sheet}>
          <b style={{ fontSize: 17 }}>Shift closed</b>
          <div style={s.line}><span>Counted</span><b>{rupees(result.countedCashPaise)}</b></div>
          <div style={s.line}><span>The till expected</span><b>{rupees(result.expectedPaise)}</b></div>
          <div style={{ ...s.line, ...s.total }}><span>Difference</span><Difference paise={result.differencePaise} /></div>
          <button style={s.primary} onClick={onDone}>Done</button>
        </div>
      </div>
    )
  }

  return (
    <div style={s.backdrop} role="dialog" aria-label="Close shift">
      <form style={s.sheet} onSubmit={submit}>
        <b style={{ fontSize: 17 }}>Count the drawer</b>
        <p style={{ ...s.muted, margin: 0 }}>Count every note and coin, then type the total, or count note by note below. The till tells you what it expected after.</p>
        {waiting.length > 0 && (
          <p style={{ margin: 0, padding: '8px 10px', borderRadius: 10, background: 'var(--warn-tint)', color: 'var(--warn)', fontSize: 14 }}>
            {waiting.length === 1 ? '1 sale on this till has' : `${waiting.length} sales on this till have`} not been sent yet, so the
            till will expect less cash than is in the drawer. <Link to="/sync" style={{ color: 'inherit', fontWeight: 700 }}>Send them first</Link>.
          </p>
        )}
        <label style={s.label}>
          Counted
          <input ref={box} inputMode="decimal" value={amount} onChange={e => { setNotes(null); setAmount(e.target.value) }} aria-label="Counted cash" />
        </label>
        {notes ? (
          <div style={s.notes}>
            {NOTES.map(n => (
              <label key={n} style={s.noteRow}>
                <span style={s.noteName}>₹{n} ×</span>
                <input inputMode="numeric" value={notes[n] ?? ''} onChange={e => countNote(n, e.target.value.replace(/\D/g, ''))}
                  onFocus={e => e.target.select()} aria-label={`How many ₹${n} notes`} placeholder="0" />
              </label>
            ))}
            <label style={s.noteRow}>
              <span style={s.noteName}>Coins ₹</span>
              <input inputMode="decimal" value={notes.coins ?? ''} onChange={e => countNote('coins', e.target.value)}
                onFocus={e => e.target.select()} aria-label="Coins, in rupees" placeholder="0" />
            </label>
          </div>
        ) : (
          <button type="button" className="btn-quiet" style={{ justifySelf: 'start' }} onClick={() => setNotes({})}>Count note by note</button>
        )}
        {askNote && (
          <label style={s.label}>
            It doesn't match. Count again, or say what happened
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Gave too much change, float was short…" aria-label="What happened" maxLength={280} />
          </label>
        )}
        <div style={s.sheetActions}>
          <button type="button" onClick={onCancel}>Back</button>
          <button type="submit" style={s.primary} disabled={paise === null || busy}>{busy ? 'Closing…' : 'Close shift'}</button>
        </div>
      </form>
    </div>
  )
}

const NOTES = [500, 200, 100, 50, 20, 10]

export function Difference({ paise }) {
  if (paise === null || paise === undefined) return <span style={s.muted}>—</span>
  if (paise === 0) return <b>Exact</b>
  return <b style={{ color: 'var(--warn)' }}>{rupees(Math.abs(paise))} {paise < 0 ? 'short' : 'over'}</b>
}

const Line = ({ label, value }) => (
  <div style={s.line}><span>{label}</span><span>{value < 0 ? `−${rupees(-value)}` : rupees(value)}</span></div>
)

function toPaise(text) {
  const t = String(text ?? '').replace(/[₹,\s]/g, '')   // "1,299" and "₹ 500" too (3 Dec)
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

const time = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
function when(at) {
  const d = new Date(at)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? time(at)
    : `${d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time(at)}`
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  state: { padding: 16 },
  title: { margin: 0, fontSize: 22 },
  heading: { margin: '0 0 6px', fontSize: 16, color: 'var(--ink)', fontWeight: 700 },
  card: { display: 'grid', gap: 10, padding: 16, border: '1px solid var(--line)', borderRadius: 14, background: 'var(--panel)', boxShadow: 'var(--shadow)' },
  warnBox: { margin: 0, padding: 12, border: '1px solid var(--line)', borderRadius: 10, color: 'var(--bad)', fontWeight: 600 },
  figures: { display: 'grid', gap: 4, padding: 16, border: '1px solid var(--line)', borderRadius: 14, background: 'var(--panel)', boxShadow: 'var(--shadow)' },
  line: { display: 'flex', justifyContent: 'space-between', gap: 12 },
  total: { borderTop: '1px solid var(--line-strong)', paddingTop: 10, marginTop: 6, fontSize: 18, fontWeight: 700 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)', fontSize: 14.5 },
  label: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)' },
  chips: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  chip: { minHeight: 40, padding: '0 12px', fontWeight: 400 },
  chipOn: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  backdrop: {
    position: 'fixed', inset: 0, background: 'rgba(16,24,14,0.45)', display: 'flex',
    alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 5
  },
  sheet: {
    background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 20, boxShadow: 'var(--shadow-lift)', padding: 22,
    width: 420, maxWidth: '100%', display: 'grid', gap: 12
  },
  notes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 },
  noteRow: { display: 'flex', alignItems: 'center', gap: 8 },
  noteName: { minWidth: 58, fontSize: 14, color: 'var(--ink-soft)', whiteSpace: 'nowrap' },
  sheetActions: { display: 'flex', gap: 8, justifyContent: 'flex-end' },
  muted: { color: 'var(--ink-soft)', fontSize: 12, margin: 0 },
  bad: { color: 'var(--bad)' }
}
