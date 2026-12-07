import { useEffect } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { useQuery } from '../lib/query.js'
import { ScanBarcode, Wallet, ClipboardList, ChevronRight, Search, Users, ShieldAlert } from 'lucide-react'
import { homeSummary, rupees } from '../lib/api.js'
import { isTouchFirst } from '../lib/useMedia.js'
import Kbd from '../components/Kbd.jsx'

/**
 * WF-HOME-01. POS-HOME-001..007.
 *
 * What matters now, and one obvious thing to do. Not a dashboard -- MASTER.md §10 says explicitly
 * not to turn this into a BI surface, and the Class 7 rule means a first-time user should know
 * what to press without being told. So: today's takings, one big "New sale", and only the things
 * that need someone -- a drawer, an order, a payment to check.
 *
 * The server says which sections it can answer and this renders only those, because "0 orders
 * waiting" and "there is no orders feature yet" look identical on a screen and mean opposite
 * things.
 *
 * Laid out like the other screens (8 Dec): the day's figures in a row, what needs someone beside the latest
 * bills, which are a table with columns on a computer and two-line rows on a tablet.
 */
export default function Home() {
  const { device } = useOutletContext() ?? {}
  const wide = device && !isTouchFirst(device)
  const navigate = useNavigate()
  const { data, isLoading, isError } = useQuery({
    queryKey: ['home'],
    queryFn: homeSummary,
    refetchInterval: 60_000
  })

  // F2 is "the next step" everywhere at the till: here it starts a sale, on Sell it takes the payment.
  useEffect(() => {
    const on = (e) => {
      if (e.key !== 'F2' || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      navigate('/sell')
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [navigate])

  const newSale = (extra) => (
    <Link to="/sell" className={`new-sale ${extra}`} aria-keyshortcuts="F2">
      <ScanBarcode size={22} aria-hidden="true" />
      New sale
      <Kbd tone="on-lime">F2</Kbd>
    </Link>
  )

  return (
    <div className="screen">
      <div className="screen-head home-head">
        <div>
          <h1>Good {data?.greeting ?? 'day'}</h1>
          <p className="screen-sub">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        {newSale('')}
      </div>

      <DayFigures data={data} isLoading={isLoading} />

      {isError && <p style={s.warn}>Today's figures aren't available right now. Selling still works.</p>}

      {newSale('home-new')}

      <div className="home-cols">
        <div>
          <NeedsYou data={data} isLoading={isLoading} />

          <nav className="home-tiles" aria-label="Go to">
            <Tile to="/bills" Icon={Search} label="Find a bill" />
            <Tile to="/orders" Icon={ClipboardList} label="Orders" />
            <Tile to="/shift" Icon={Wallet} label="Drawer" />
            <Tile to="/customers" Icon={Users} label="Customers" />
          </nav>
        </div>

        <RecentBills data={data} isLoading={isLoading} wide={wide} />
      </div>
    </div>
  )
}

/** The day in four figures. Returns said on their own, never netted off sales silently. */
function DayFigures({ data, isLoading }) {
  const today = data?.today
  const orders = data?.orders
  const toCheck = data?.paymentsToCheck?.count ?? 0
  const dash = isLoading ? '—' : null
  return (
    <div className="stat-row home-stats">
      <div className="stat strong">
        <span>Sold today</span>
        <b>{dash ?? rupees(today?.salesPaise ?? 0)}</b>
        <span>{dash ?? `${today?.billCount ?? 0} ${today?.billCount === 1 ? 'bill' : 'bills'}`}</span>
      </div>
      <div className="stat">
        <span>Average bill</span>
        <b>{dash ?? rupees(today?.averagePaise ?? 0)}</b>
        <span>{dash ?? (today?.biggestPaise ? `Biggest ${rupees(today.biggestPaise)}` : 'No bills yet today')}</span>
      </div>
      <div className="stat">
        <span>Returns today</span>
        <b style={today?.returnCount > 0 ? { color: 'var(--warn)' } : undefined}>{dash ?? rupees(today?.returnsPaise ?? 0)}</b>
        <span>{dash ?? `${today?.returnCount ?? 0} ${today?.returnCount === 1 ? 'return' : 'returns'}`}</span>
      </div>
      {orders ? (
        <div className="stat">
          <span>Owed on orders</span>
          <b>{rupees(orders.duePaise ?? 0)}</b>
          <span>{orders.dueCount} {orders.dueCount === 1 ? 'order' : 'orders'}</span>
        </div>
      ) : (
        <div className="stat">
          <span>Payments to check</span>
          <b>{dash ?? toCheck}</b>
          <span>{dash ?? (toCheck > 0 ? rupees(data.paymentsToCheck.paise) : 'All confirmed')}</span>
        </div>
      )}
    </div>
  )
}

/** Only what needs someone: the drawer, orders to act on, payments not yet confirmed. */
function NeedsYou({ data, isLoading }) {
  const orders = data?.orders
  const ordersNeedLook = orders && (orders.readyToCollect + orders.overdue + orders.dueCount) > 0
  const toCheck = data?.paymentsToCheck?.count ?? 0
  return (
    <section className="panel" style={{ gap: 0, paddingBottom: 4 }}>
      <h2 style={{ marginBottom: 10 }}>Needs you</h2>
      <ul className="need-list">
        {/* POS-HOME-005, POS-SHIFT-009. Which drawers are open -- loudly, one left open overnight. */}
        {data?.shifts && (
          <li>
            <Link to="/shift" className="need-row">
              <span className="need-icon" style={data.shifts.open.length === 0 || data.shifts.overnight ? s.iconWarn : s.iconGood}>
                <Wallet size={19} aria-hidden="true" />
              </span>
              <span className="need-text">
                {data.shifts.overnight > 0 && (
                  <span className="need-title" style={{ color: 'var(--bad)' }}>
                    {data.shifts.overnight === 1 ? 'A shift has' : `${data.shifts.overnight} shifts have`} been open since yesterday. Close it first.
                  </span>
                )}
                {data.shifts.open.length === 0 ? (
                  <>
                    <span className="need-title">No shift open</span>
                    <span style={s.muted}>Cash taken now won't count in any drawer</span>
                  </>
                ) : (
                  <>
                    {!data.shifts.overnight && <span className="need-title">Drawer open</span>}
                    {data.shifts.open.filter(sh => !sh.openSinceYesterday).map(sh => (
                      <span key={sh.id} style={s.muted}>
                        {sh.counterName} since {new Date(sh.openedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                        {sh.openedBy ? ` · ${sh.openedBy}` : ''}
                      </span>
                    ))}
                  </>
                )}
              </span>
              {data.shifts.open.length === 0
                ? <span style={s.openShift}>Open shift</span>
                : <ChevronRight size={18} style={s.chev} aria-hidden="true" />}
            </Link>
          </li>
        )}

        {/*
          * POS-HOME-004. Three different reasons to look at Orders, said separately, because "5
          * orders need attention" tells a shop owner nothing about what to DO: phone the ready ones,
          * chase the late ones, collect what is owed.
          */}
        {ordersNeedLook && (
          <li>
            <Link to="/orders" className="need-row">
              <span className="need-icon" style={s.iconBrand}><ClipboardList size={19} aria-hidden="true" /></span>
              <span className="need-text">
                <span className="need-title">Orders</span>
                <span style={s.chips}>
                  {orders.readyToCollect > 0 && <span className="chip good">{orders.readyToCollect} ready to collect</span>}
                  {orders.overdue > 0 && <span className="chip bad">{orders.overdue} past their collection date</span>}
                  {orders.dueCount > 0 && (
                    <span className="chip warn">
                      {orders.dueCount} {orders.dueCount === 1 ? 'customer owes' : 'orders owe'} {rupees(orders.duePaise)}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight size={18} style={s.chev} aria-hidden="true" />
            </Link>
          </li>
        )}

        {/* POS-PAY-011. Money the shop may not have yet: a list nobody looks at is a quieter way of losing it. */}
        {toCheck > 0 && (
          <li>
            <Link to="/payment-checks" className="need-row">
              <span className="need-icon" style={s.iconBad}><ShieldAlert size={19} aria-hidden="true" /></span>
              <span className="need-text">
                <span className="need-title">{toCheck} {toCheck === 1 ? 'payment' : 'payments'} to check</span>
                <span style={s.muted}>{rupees(data.paymentsToCheck.paise)} in UPI, card, cheque or transfer not yet confirmed</span>
              </span>
              <ChevronRight size={18} style={s.chev} aria-hidden="true" />
            </Link>
          </li>
        )}
      </ul>
      {!isLoading && !data?.shifts && !ordersNeedLook && toCheck === 0 && (
        <p style={{ ...s.muted, padding: '4px 0 12px' }}>Nothing is waiting for you.</p>
      )}
    </section>
  )
}

/** The latest bills and returns: a table with columns on a computer, two-line rows on a tablet. */
function RecentBills({ data, isLoading, wide }) {
  return (
    <section>
      <div className="panel-title" style={{ padding: '0 2px' }}>
        <span>Recent bills</span>
        <Link to="/bills" style={s.link}>All bills</Link>
      </div>
      {isLoading && <p style={s.muted}>Loading…</p>}
      {!isLoading && (data?.activity?.length ?? 0) === 0 && (
        <p style={s.empty}>Nothing sold yet. Press New sale to start.</p>
      )}
      {(data?.activity?.length ?? 0) > 0 && (
        <div className="ltable" style={{ '--cols': '158px minmax(0, 1fr) minmax(0, 0.8fr) 66px 92px' }}>
          <div className="ltable-head" aria-hidden="true">
            <span>Bill</span><span>Customer</span><span>Paid by</span><span>When</span><span className="num">Amount</span>
          </div>
          <ul>
            {/* Beside the rest on a computer, about as tall as it (17 Nov: ten rows ran off the bottom of a
                laptop). The rest are one press away in All bills. */}
            {data.activity.slice(0, wide ? 7 : 10).map(row => {
              const isReturn = row.kind === 'RETURN'
              return (
                <li key={row.id}>
                  {/* Every row is a destination, not decoration. WF-SALE-02. */}
                  <Link to={isReturn ? `/returns/${row.id}` : `/bills/${row.id}`} className="lrow">
                    <span className="strong nowrap">
                      {row.invoiceNo}
                    </span>
                    <span className="fold clip">
                      {isReturn ? `Return${row.customerName ? ` · ${row.customerName}` : ''}` : (row.customerName || <span className="soft">Walk-in</span>)}
                    </span>
                    <span className="fold soft wide-only">
                      {isReturn ? '—' : (row.methods ?? []).map(pretty).join(' + ') || '—'}
                    </span>
                    <span className="end2 soft">{time(row.at)}</span>
                    <span className="end num strong" style={isReturn ? s.minus : undefined}>
                      {isReturn ? `−${rupees(row.totalPaise)}` : rupees(row.totalPaise)}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

const Tile = ({ to, Icon, label }) => (
  <Link to={to}>
    <span><Icon size={18} aria-hidden="true" /></span>
    {label}
  </Link>
)

const pretty = (m) => ({ CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', POINTS: 'Points', BALANCE: 'Balance', EXCHANGE: 'Exchange credit', VOUCHER: 'Gift voucher' }[m] ?? m)

function time(at) {
  const d = new Date(at)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const s = {
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chev: { flex: 'none', color: 'var(--ink-soft)' },
  iconGood: { background: 'var(--good-tint)', color: 'var(--good)' },
  iconWarn: { background: 'var(--warn-tint)', color: 'var(--warn)' },
  iconBad: { background: 'var(--bad-tint)', color: 'var(--bad)' },
  iconBrand: { background: 'var(--brand-tint)', color: 'var(--brand-deep)' },
  openShift: { flex: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 40, padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', background: 'var(--brand-deep)', color: '#fff' },
  warn: { margin: 0, color: 'var(--warn)', fontSize: 14 },
  link: { fontSize: 13.5, fontWeight: 600, textDecoration: 'none' },
  empty: { margin: 0, padding: 20, textAlign: 'center', color: 'var(--ink-soft)', background: 'var(--panel)', borderRadius: 'var(--radius)', border: '1px dashed var(--line-strong)' },
  minus: { color: 'var(--warn)' },
  muted: { color: 'var(--ink-soft)', fontSize: 13, margin: 0 }
}
