import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { loadDay, closeTheDay, rupees, messageFor } from '../lib/api.js'
import { Difference } from './Shift.jsx'
import { askYesNo, askText } from '../components/Ask.jsx'
import DateField from '../components/DateField.jsx'
import { BackButton } from '../components/NavLinks.jsx'

/**
 * WF-DAY-01. POS-DAY-001..005.
 *
 * One page an owner reads at night. What was sold and how it was paid; what went back; what the
 * drawers should hold and what they were counted at; and anything still unsettled.
 *
 * A CLOSED DAY IS FROZEN. Its figures are the ones read at the moment it was closed. Anything that
 * lands on the day afterwards shows on its own "since closing" line rather than quietly changing
 * the closed numbers.
 */
const METHOD = { CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', EXCHANGE: 'Exchange credit', STORE_CREDIT: 'Store credit', POINTS: 'Points', VOUCHER: 'Gift voucher' }

const today = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export default function DayClose() {
  const { shop } = useOutletContext() ?? {}
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['day', date],
    queryFn: () => loadDay(date),
    enabled: !!date
  })

  async function close(acceptOpenShifts = false, again = null) {
    setBusy(true)
    try {
      await closeTheDay(date, { ...(acceptOpenShifts ? { acceptOpenShifts: true } : {}), ...(again ? { again: true, note: again } : {}) })
      toast.success(again ? 'Day closed again, with the late bills in it.' : 'Day closed.')
      queryClient.invalidateQueries({ queryKey: ['day', date] })
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'OPEN_SHIFTS' && !acceptOpenShifts) {
        // The warning is the refusal. Closing anyway is a decision someone makes, in so many words.
        const yes = await askYesNo('Close the day anyway?', {
          note: `${messageFor(err)} The open shifts will be noted on it.`,
          confirmLabel: 'Close the day'
        })
        if (yes) await close(true, again)
      } else {
        toast.error(messageFor(err))
      }
    } finally {
      setBusy(false)
    }
  }

  /*
   * CLOSE AGAIN: bills after the day was closed (a late customer). The day is closed afresh with them
   * in it; the earlier close is kept and listed, never overwritten. It asks why, because it rewrites
   * a closed day -- and an accountant will want the reason.
   */
  async function closeAgain() {
    const reason = await askText('Why close the day again?', '', {
      note: 'The earlier close is kept. This one takes in everything since.',
      placeholder: 'Late customer after closing',
      confirmLabel: 'Close again'
    })
    if (reason === null) return
    await close(false, reason.trim())
  }

  // Frozen figures when closed, live ones otherwise.
  const f = data?.closed?.figures ?? data?.live

  return (
    <div className="screen"><BackButton />
      <div className="screen-head">
        <h1>Close the day</h1>
        <label style={s.label}>
          Day
          <DateField value={date} max={today()} onChange={e => setDate(e.target.value)} aria-label="Day" />
        </label>
      </div>

      {isLoading && <p style={s.muted}>Adding it up…</p>}
      {isError && <p style={s.bad}>{messageFor(error)}</p>}

      {data && f && (
        <>
          {data.closed ? (
            <p style={s.closed}>
              Closed{data.closed.closedBy ? ` by ${data.closed.closedBy}` : ''} at{' '}
              {new Date(data.closed.closedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.
              {' '}These figures are as they were then.
              {data.closed.openShiftsAtClose > 0 && ` ${data.closed.openShiftsAtClose} shift${data.closed.openShiftsAtClose === 1 ? ' was' : 's were'} still open.`}
              {data.closed.note && <><br />Note: {data.closed.note}</>}
            </p>
          ) : null}

          {data.closed?.since && (
            <p style={s.warn}>
              Since closing: {data.closed.since.bills} more bill{data.closed.since.bills === 1 ? '' : 's'},{' '}
              {rupees(data.closed.since.netPaise)}
              {data.closed.since.returnsPaise ? `, ${rupees(data.closed.since.returnsPaise)} returned` : ''}.
              {data.mayClose && (
                <>{' '}<button onClick={closeAgain} disabled={busy}>{busy ? 'Closing…' : 'Close again'}</button></>
              )}
            </p>
          )}

          {data.closed?.earlier?.length > 0 && (
            <div style={s.muted} aria-label="Earlier closes of this day">
              {data.closed.earlier.map(e => (
                <div key={e.revision}>
                  Closed before at {new Date(e.closedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                  {e.closedBy ? ` by ${e.closedBy}` : ''}: {e.bills} bill{e.bills === 1 ? '' : 's'}, {rupees(e.netPaise)}
                  {e.note ? ` — "${e.note}"` : ''}
                </div>
              ))}
            </div>
          )}

          {/* Closed already, and a till is still holding sales: they arrive after the close. POS-DAY-004. */}
          {data.closed && data.isToday && data.live?.pendingSync > 0 && (
            <section style={s.attention}>
              <Link to="/sync" style={s.warnLink}>
                {data.live.pendingSync} sale{data.live.pendingSync === 1 ? ' is' : 's are'} still waiting to send from a till. They will show under "since closing" once sent →
              </Link>
            </section>
          )}

          {/* The day in four numbers, before the detail (7 Dec). */}
          <div className="stat-row">
            <div className="stat strong"><span>Net sales</span><b>{rupees(f.bills.netPaise)}</b></div>
            <div className="stat"><span>Bills</span><b>{f.bills.count}</b></div>
            <div className="stat"><span>Returns ({f.returns.count})</span><b>{rupees(f.returns.totalPaise)}</b></div>
            <div className="stat"><span>Should be in the drawers</span><b>{rupees(f.cash.positionPaise)}</b></div>
          </div>

          {/* Things that need someone, before the figures. */}
          {!data.closed && (data.openShifts.length > 0 || f.paymentsToCheck > 0 || f.pendingSync > 0) && (
            <section style={s.attention}>
              {data.openShifts.map(sh => (
                <div key={sh.id}>
                  <Link to="/shift" style={s.warnLink}>
                    {sh.counterName} is still open{sh.openedBy ? `, opened by ${sh.openedBy}` : ''}{sh.openSinceYesterday ? ' — since yesterday' : ''} →
                  </Link>
                </div>
              ))}
              {f.paymentsToCheck > 0 && (
                <div><Link to="/payment-checks" style={s.warnLink}>{f.paymentsToCheck} payment{f.paymentsToCheck === 1 ? '' : 's'} still to check →</Link></div>
              )}
              {f.pendingSync > 0 && (
                <div>
                  <Link to="/sync" style={s.warnLink}>
                    {f.pendingSync} sale{f.pendingSync === 1 ? ' is' : 's are'} still waiting to send from a till. They are not in these figures yet →
                  </Link>
                </div>
              )}
            </section>
          )}

          <div className="cols even">
          <section style={s.block}>
            <h2 style={s.heading}>Sales</h2>
            <Line label={`Bills (${f.bills.count})`} value={f.bills.grossPaise} />
            {/* Split as Reports splits it (15 Oct). A day closed before then has no split: one line. */}
            {f.bills.offersPaise === undefined
              ? <Line label="Discounts" value={-f.bills.discountPaise} />
              : (
                <>
                  {f.bills.offersPaise > 0 && <Line label="Offers" value={-f.bills.offersPaise} />}
                  <Line label="Discounts given" value={-(f.bills.discountPaise - f.bills.offersPaise)} />
                </>
              )}
            {/* A shop that charges no GST has no such line (21 Dec). */}
            {(shop?.shop?.gstin || f.bills.taxPaise !== 0) && <Line label="Includes GST" value={f.bills.taxPaise} muted />}
            <Line label="Net sales" value={f.bills.netPaise} strong />
            <Line label={`Returns (${f.returns.count})`} value={-f.returns.totalPaise} />
          </section>

          <section style={s.block}>
            <h2 style={s.heading}>Paid in</h2>
            {Object.keys(f.paidIn).length === 0 && <p style={s.muted}>Nothing.</p>}
            {Object.entries(f.paidIn).map(([m, v]) => <Line key={m} label={METHOD[m] ?? m} value={v} />)}
            {Object.keys(f.paidOut).length > 0 && <h2 style={{ ...s.heading, marginTop: 10 }}>Given back</h2>}
            {Object.entries(f.paidOut).map(([m, v]) => <Line key={m} label={METHOD[m] ?? m} value={-v} />)}
          </section>

          {/* Gift vouchers (16 Oct): money in that the shop owes in goods -- not sales, not profit. */}
          {f.vouchers && (f.vouchers.soldCount > 0 || f.vouchers.usedPaise > 0 || (f.vouchers.owed?.owedPaise ?? 0) > 0) && (
            <section style={s.block}>
              <h2 style={s.heading}>Gift vouchers</h2>
              {f.vouchers.soldCount > 0 && <Line label={`Sold (${f.vouchers.soldCount})`} value={f.vouchers.soldPaise} />}
              {Object.entries(f.vouchers.soldByMethod).map(([m, v]) => <Line key={m} label={`  paid by ${(METHOD[m] ?? m).toLowerCase()}`} value={v} muted />)}
              {f.vouchers.usedPaise > 0 && <Line label="Used on bills today" value={f.vouchers.usedPaise} />}
              {/* 25 Nov: what is still owed on every voucher, from Inventory -- before, only its Day Book showed it. */}
              {f.vouchers.owed && f.vouchers.owed.owedPaise > 0 && (
                <>
                  <Line label={`Still owed on vouchers, all days (${f.vouchers.owed.openVouchers})`} value={f.vouchers.owed.owedPaise} strong />
                  {f.vouchers.owed.expiringIn30Days > 0 && <p style={s.muted}>{f.vouchers.owed.expiringIn30Days === 1 ? '1 voucher runs out' : `${f.vouchers.owed.expiringIn30Days} vouchers run out`} within 30 days.</p>}
                </>
              )}
              <p style={s.muted}>Not sales: the shop owes these in goods. GST is on the goods when a voucher is used.</p>
            </section>
          )}

          <section style={s.block}>
            <h2 style={s.heading}>Cash</h2>
            <Line label="Floats counted in" value={f.cash.openingPaise} />
            <Line label="Cash sales" value={f.cash.salesPaise} />
            <Line label="Cash refunds" value={-f.cash.refundsPaise} />
            <Line label="Cash in" value={f.cash.inPaise} />
            <Line label="Cash out" value={-f.cash.outPaise} />
            {(f.cash.voucherCashPaise ?? 0) > 0 && <Line label="Cash for gift vouchers" value={f.cash.voucherCashPaise} />}
            <Line label="Should be in the drawers" value={f.cash.positionPaise} strong />
            {f.cash.unattributedPaise !== 0 && (
              <p style={s.warn}>{rupees(f.cash.unattributedPaise)} of that was taken with no shift open, so no drawer counts it.</p>
            )}
            {f.cash.countedPaise !== null ? (
              <>
                {/* Each shift is counted against its OWN figures, which can start on an earlier day (live 12 Oct:
                    a shift open since 8 Oct, counted ₹91,995, sat under "should be ₹17,634" marked Exact). */}
                <Line label={`Counted at ${f.cash.shiftsClosed === 1 ? 'the shift' : `${f.cash.shiftsClosed} shifts`} closed today`} value={f.cash.countedPaise} />
                <div style={s.line}><span>Against what {f.cash.shiftsClosed === 1 ? 'that shift' : 'those shifts'} expected</span><Difference paise={f.cash.variancePaise} /></div>
                {f.cash.countedPaise !== f.cash.positionPaise && (
                  <p style={s.muted}>A shift is counted for the whole shift, which can start before today or still be open, so it need not match the line above.</p>
                )}
              </>
            ) : <p style={s.muted}>No shift has been counted for this day yet.</p>}
          </section>
          </div>

          {!data.closed && (
            data.mayClose
              ? <button style={{ ...s.primary, justifySelf: 'end', minWidth: 240 }} disabled={busy} onClick={() => close(false)}>{busy ? 'Closing…' : 'Close the day'}</button>
              : <p style={s.muted}>Only a manager or the owner can close the day.</p>
          )}
        </>
      )}
    </div>
  )
}

const Line = ({ label, value, strong, muted }) => (
  <div style={{ ...s.line, ...(strong ? s.strong : null), ...(muted ? s.soft : null) }}>
    <span>{label}</span><span>{value < 0 ? `−${rupees(-value)}` : rupees(value)}</span>
  </div>
)

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  title: { margin: 0, fontSize: 22 },
  label: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)', width: 220, maxWidth: '100%' },
  heading: { margin: '0 0 6px', fontSize: 16, color: 'var(--ink)', fontWeight: 700, letterSpacing: '-0.01em' },
  block: { display: 'grid', gap: 6, alignContent: 'start', padding: '16px 18px', border: '1px solid var(--line)', borderRadius: 14, background: 'var(--panel)', boxShadow: 'var(--shadow)', fontSize: 14.5, minWidth: 0 },
  line: { display: 'flex', justifyContent: 'space-between', gap: 12 },
  strong: { fontWeight: 700, borderTop: '1px solid var(--line)', paddingTop: 6, marginTop: 2 },
  soft: { color: 'var(--ink-soft)', fontSize: 13 },
  attention: { display: 'grid', gap: 8, padding: '14px 16px', borderRadius: 14, background: 'var(--warn-tint)' },
  warnLink: { color: 'var(--warn)', fontWeight: 600, textDecoration: 'none' },
  closed: { margin: 0, padding: '14px 16px', borderRadius: 14, background: 'var(--brand-tint)', color: 'var(--brand-deep)' },
  warn: { margin: 0, color: 'var(--warn)', fontSize: 14 },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)', minHeight: 48 },
  muted: { color: 'var(--ink-soft)', fontSize: 13, margin: 0 },
  bad: { color: 'var(--bad)', margin: 0 }
}
