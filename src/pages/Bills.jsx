import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { keepPreviousData } from '@tanstack/react-query'
import { useInfiniteQuery } from '../lib/query.js'
import { loadBills, rupees, messageFor } from '../lib/api.js'
import Select from '../components/Select.jsx'
import { BackButton } from '../components/NavLinks.jsx'
import { readyToSuggest, nothingMatches, SUGGEST_DELAY_MS } from '../lib/suggest.js'

/**
 * WF-SALES-01. POS-SALE-001..006.
 *
 * Finding a sale that has already been made -- which is what a shop does all day. Someone comes
 * back with a creased receipt, or without one and only a phone number, and the person behind the
 * counter has a queue.
 *
 * ONE SEARCH BOX, not three. A shopkeeper should not have to know whether what they are holding is
 * an invoice number or a phone number before they can type it; the server tries both. That is the
 * small version of the universal-search idea, scoped to bills.
 *
 * The filters underneath are for the other job this screen does: the owner reconciling the card
 * machine at closing, who wants card bills for today and nothing else.
 */
export default function Bills() {
  const [q, setQ] = useState('')
  const [method, setMethod] = useState('')
  const [when, setWhen] = useState('')
  // 22 Dec: the bills whose WhatsApp did not go. Only where this till sends from the shop's own number.
  const [notSent, setNotSent] = useState(false)
  const sends = (useOutletContext() ?? {})?.shop?.whatsapp?.configured === true
  /*
   * AS YOU TYPE, by the rule every module shares (lib/suggest.js, 7 Dec): the list follows the box 250 ms after
   * the last key, from 2 letters or 4 digits of a number -- part of an invoice number, of a phone number
   * anywhere in it, or of a name. Less than that, the list stays as it is rather than flickering per key.
   */
  const [searching, setSearching] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setSearching(readyToSuggest(q) ? q.trim() : ''), SUGGEST_DELAY_MS)
    return () => clearTimeout(t)
  }, [q])
  const params = { q: searching, method, ...dateRange(when), ...(notSent && sends ? { whatsapp: 'NOT_SENT' } : {}) }
  // Arrow down from the box walks the bills; Escape comes back to it.
  const box = useRef(null)
  const list = useRef(null)
  function walk(event) {
    const rows = [...(list.current?.querySelectorAll('a[data-bill]') ?? [])]
    if (!rows.length) return
    const at = rows.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') { event.preventDefault(); rows[Math.min(rows.length - 1, at + 1)]?.focus() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); (at <= 0 ? box.current : rows[at - 1])?.focus() }
    else if (event.key === 'Escape' && at >= 0) { event.preventDefault(); box.current?.focus() }
  }

  /*
   * Older bills are ADDED below, not swapped in. The first version replaced the list with the next
   * page, so the bills just read disappeared and the only way back was "Back to newest" -- on a
   * phone, scrolling down a longer list is the friendlier thing. A filter change starts over (it is
   * part of the key).
   */
  const { data, isLoading, isError, error, isFetching, fetchNextPage, hasNextPage } = useInfiniteQuery({
    queryKey: ['bills', params],
    queryFn: ({ pageParam }) => loadBills({ ...params, after: pageParam }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last?.nextCursor ?? undefined,
    // Keeps the list on screen while a new search loads, so it does not blink empty.
    placeholderData: keepPreviousData
  })

  const reset = (fn) => (value) => fn(value)

  const bills = data?.pages.flatMap(p => p?.bills ?? []) ?? []

  return (
    <div className="screen"><BackButton />
      <div className="screen-head"><h1>Bills</h1></div>

      {/* One row on a computer, search over two drop-downs on a phone (17 Nov: three boxes stacked full width). */}
      <div className="filter-row">
        <input
          ref={box}
          value={q}
          onKeyDown={walk}
          onChange={e => reset(setQ)(e.target.value)}
          placeholder="Invoice number, phone or name"
          aria-label="Find a bill"
        />
        <Select value={when} onChange={e => reset(setWhen)(e.target.value)} aria-label="When">
          <option value="">Any date</option>
          <option value="today">Today</option>
          <option value="week">Last 7 days</option>
          <option value="month">Last 30 days</option>
        </Select>
        <Select value={method} onChange={e => reset(setMethod)(e.target.value)} aria-label="Paid by">
          <option value="">Any payment</option>
          <option value="CASH">Cash</option>
          <option value="UPI">UPI</option>
          <option value="BANK_TRANSFER">Bank transfer</option>
          <option value="CHEQUE">Cheque</option>
          <option value="CARD">Card</option>
        </Select>
      </div>
      {sends && (
        <label style={s.notSent}>
          <input type="checkbox" checked={notSent} onChange={e => setNotSent(e.target.checked)} />
          Only bills not sent on WhatsApp
        </label>
      )}

      {isError && <p style={s.bad}>{messageFor(error)}</p>}
      {isLoading && <p style={s.muted}>Looking…</p>}

      {!isLoading && bills.length === 0 && (
        <p style={s.muted}>
          {searching
            ? `${nothingMatches(searching)}. Try fewer letters, or clear the filters.`
            : notSent && sends
            ? 'Every bill with a customer\'s number went on WhatsApp. Nothing to send again.'
            : method || when
            ? 'No bills match that. Try a shorter search, or clear the filters.'
            : 'No bills yet. They appear here as soon as you sell something.'}
        </p>
      )}

      {/* A table on a wide screen, two-line cards below 900 px (7 Dec). Each row is still one link to its bill. */}
      {bills.length > 0 && (
        <div className="ltable" style={{ '--cols': 'minmax(0, 1.1fr) minmax(0, 1.2fr) 70px minmax(0, 1fr) 90px 120px' }}>
          <div className="ltable-head" aria-hidden="true">
            <span>Bill</span><span>Customer</span><span className="num">Items</span><span>Paid by</span><span>When</span><span className="num">Amount</span>
          </div>
          <ul style={s.list} ref={list} onKeyDown={walk}>
            {bills.map(bill => (
              <li key={bill.id}>
                <Link to={`/bills/${bill.id}`} className="lrow" data-bill>
                  {/* One element per fact; below 900 px the cells fold into two lines (index.css .fold/.end). */}
                  <span>
                    <span className="line strong">{bill.invoiceNo}</span>
                    {bill.printCount > 1 && <span className="line soft">{bill.printCount} copies printed</span>}
                  </span>
                  <span className="fold">{bill.customerName || <span className="soft">Walk-in</span>}</span>
                  <span className="wide-only num">{bill.itemCount}</span>
                  <span className="fold soft">{bill.methods.map(pretty).join(' + ') || '—'}</span>
                  <span className="end2 soft" style={{ whiteSpace: 'nowrap' }}>{stamp(bill.createdAt)}</span>
                  <span className="end num strong">{rupees(bill.totalPaise)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasNextPage && (
        <button onClick={() => fetchNextPage()} disabled={isFetching}>
          {isFetching ? 'Loading…' : 'Show older'}
        </button>
      )}
    </div>
  )
}

const pretty = (m) => ({ CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', POINTS: 'Points', BALANCE: 'Balance', EXCHANGE: 'Exchange credit', VOUCHER: 'Gift voucher' }[m] ?? m)

function dateRange(when) {
  if (!when) return {}
  const now = new Date()
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = when === 'today' ? 0 : when === 'week' ? 6 : 29
  const from = new Date(midnight.getTime() - days * 86_400_000)
  return { from: from.toISOString() }
}

function stamp(at) {
  const d = new Date(at)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const s = {
  notSent: { display: 'flex', alignItems: 'center', gap: 8, justifySelf: 'start', fontSize: 14, cursor: 'pointer' },
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  title: { margin: 0, fontSize: 22 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  row: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    // Comfortably tappable on a phone, which is where a shop owner checks a bill from the shop floor.
    minHeight: 60, padding: '8px 0', borderBottom: '1px solid var(--line)',
    textDecoration: 'none', color: 'var(--ink)'
  },
  rowMain: { minWidth: 0 },
  when: { color: 'var(--ink-soft)', fontSize: 12, whiteSpace: 'nowrap' },
  muted: { color: 'var(--ink-soft)', fontSize: 12 },
  bad: { color: 'var(--bad)', margin: 0 }
}
