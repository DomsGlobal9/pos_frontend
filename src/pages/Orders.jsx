import { useState } from 'react'
import { BackLink } from '../components/NavLinks.jsx'
import { MessageCircle } from 'lucide-react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import {
  loadOrders, loadBill, collectOnOrder, writeOffOrder, markOrderReady, handOverOrder,
  rupees, messageFor, tellOrderReady
} from '../lib/api.js'
import { tellUser } from '../components/Ask.jsx'
import { newOnceKey } from '../lib/basket.js'
import { waLink } from '../lib/whatsapp.js'
import PaymentPanel from '../components/PaymentPanel.jsx'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import Receipt from '../components/Receipt.jsx'
import { askYesNo } from '../components/Ask.jsx'

/**
 * WF-ORDERS-01. POS-ORD-006..010.
 *
 * Everything a customer is waiting on. One word for the shop -- Orders -- over what is really two
 * separate facts: where the goods are, and whether money is owed. The tabs are filters over those,
 * so an order that is Ready AND still owes money appears under both. That is the truth; a single
 * status would have to hide one of them.
 */
const TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'WAITING', label: 'Waiting' },
  { key: 'READY', label: 'Ready' },
  { key: 'DUE', label: 'Due' },
  { key: 'COMPLETE', label: 'Complete' }
]

const WHERE = { WAITING: 'Waiting', READY: 'Ready to collect', HANDED_OVER: 'Handed over' }
const ORDERS_SHOWN = 100

export function Orders() {
  const { shop: till } = useOutletContext() ?? {}
  const [tab, setTab] = useState('ALL')
  const [q, setQ] = useState('')

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['orders', tab, q.trim()],
    queryFn: () => loadOrders(tab, q.trim()),
    placeholderData: keepPreviousData
  })

  const orders = data ?? []

  return (
    <div className="screen">
      <div className="screen-head"><h1>Orders</h1></div>
      {/* 21 Dec (#41): a customer's online order is not on this list, and the counter should not look for it here. */}
      {/* Only for a shop that has such an app: a shop on its own has no online orders and no Inventory (21 Dec, standalone run). */}
      {(till?.inventoryConnected || till?.boutiqueRun) && (
        <p style={{ color: 'var(--ink-soft)', fontSize: 13, margin: '0 0 8px' }}>
          Orders kept or taken at this till are listed here. Online orders are not: {till.boutiqueRun ? 'they are in the Boutique app' : 'they are in Inventory'}.
        </p>
      )}

      <div className="chip-strip" role="tablist">
        {TABS.map(t => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            style={{ ...s.tab, ...(tab === t.key ? s.tabOn : null) }}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <input
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Customer, phone or invoice number"
        aria-label="Find an order"
      />

      {isError && <p style={s.bad}>{messageFor(error)}</p>}
      {isLoading && <p style={s.muted}>Loading…</p>}
      {!isLoading && orders.length === 0 && (
        <p style={s.muted}>
          {q.trim() ? 'No orders match that.' : EMPTY[tab]}
        </p>
      )}
      {/* The server sends at most 100 (orders.service LIMIT). Said, not hidden: on the Due list the
          newest credit sales are the ones past the cut, and a shop chasing money must find them. */}
      {orders.length >= ORDERS_SHOWN && (
        <p style={s.muted} role="note">
          Showing the first {ORDERS_SHOWN}. Search by name, number or bill to find the rest.
        </p>
      )}

      {orders.length > 0 && (
        <div className="ltable" style={{ '--cols': 'minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 0.9fr) minmax(220px, auto)' }}>
          <div className="ltable-head" aria-hidden="true">
            <span>Customer</span><span>Bill</span><span>Collect</span><span>Money and goods</span>
          </div>
          <ul>
            {orders.map(order => (
              <li key={order.id}>
                <Link to={`/orders/${order.id}`} className="lrow">
                  <span>
                    <b className="line">{order.customerName || 'No name'}</b>
                    <span className="line soft">
                      {order.itemCount} {order.itemCount === 1 ? 'piece' : 'pieces'}
                      {order.note ? ` · ${order.note}` : ''}
                    </span>
                  </span>
                  <span className="fold soft" style={{ whiteSpace: 'nowrap' }}>{order.invoiceNo}</span>
                  <span className="fold">
                    {order.promisedAt && order.fulfilment !== 'HANDED_OVER' && (
                        <span style={order.overdue ? s.late : s.muted}>
                          {order.overdue ? 'Late · ' : 'Collect '}{when(order.promisedAt)}
                        </span>
                      )}
                  </span>
                  {/* Two facts, two tags: money, and where the goods are. A date goes red once it has passed. */}
                  <span style={s.right} className="end tall">
                    <span style={s.tags}>
                      {order.owedPaise > 0
                        ? <span className="chip warn">{rupees(order.owedPaise)} due</span>
                        : order.writtenOffPaise > 0
                          ? <span className="chip warn">{rupees(order.writtenOffPaise)} written off</span>
                          : <span className="chip good">Paid</span>}
                      <span className={`chip${order.fulfilment === 'READY' ? ' brand' : ''}`}>{WHERE[order.fulfilment]}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const EMPTY = {
  ALL: 'No orders yet. From the sell screen, More → Keep for customer.',
  WAITING: 'Nothing waiting.',
  READY: 'Nothing ready to collect.',
  DUE: 'Nobody owes anything.',
  COMPLETE: 'No completed orders yet.'
}

/**
 * WF-ORDER-02. POS-ORD-011..014, POS-PAY-014.
 *
 * One order, and the three things a shop does with it: take more money, say it is ready, hand it
 * over. The bill itself sits underneath, rendered by the same component as every other bill, so
 * what the shop sees here is exactly what the customer's copy says.
 */
export function OrderDetail() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const [collecting, setCollecting] = useState(null)
  // A UPI or card reference already on another bill: a manager may allow it (PLAN-payments Step 1).
  const [approval, setApproval] = useState(null)
  const [busy, setBusy] = useState(false)
  // Giving up on what went home unpaid: a reason, and a manager's PIN for a cashier.
  const [writingOff, setWritingOff] = useState(null)
  const { shop } = useOutletContext() ?? {}

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['bill', id],
    queryFn: () => loadBill(id)
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['bill', id] })
    queryClient.invalidateQueries({ queryKey: ['orders'] })
    queryClient.invalidateQueries({ queryKey: ['home'] })
  }

  async function collect(payments, yes) {
    try {
      // The counter, so a cash balance counts in the drawer it went into. POS-SHIFT-005.
      await collectOnOrder(id, { onceKey: collecting.onceKey, payments, counterId: shop?.counters?.[0]?.id, ...(yes ? { approval: yes } : {}) })
      toast.success('Payment taken.')
      setApproval(null)
      setCollecting(null)
      refresh()
    } catch (err) {
      const details = err?.response?.data?.details ?? err?.response?.data?.error?.details
      if (details?.code === 'APPROVAL_REQUIRED' && !yes) { setApproval({ need: details, retry: (y) => collect(payments, y), error: '' }); return }
      if (yes) { setApproval(a => (a ? { ...a, error: messageFor(err) } : a)); return }
      // Stays open with what was typed. A payment that failed must never look like one that worked.
      toast.error(messageFor(err))
    }
  }

  async function writeOff(yes) {
    try {
      await writeOffOrder(id, { onceKey: writingOff.onceKey, reason: writingOff.reason, ...(yes ? { approval: yes } : {}) })
      toast.success('Written off.')
      setApproval(null)
      setWritingOff(null)
      refresh()
    } catch (err) {
      const details = err?.response?.data?.details ?? err?.response?.data?.error?.details
      // The manager is not asked again for the reason the cashier just gave (live, 8 Oct).
      if (details?.code === 'APPROVAL_REQUIRED' && !yes) { setApproval({ need: { ...details, invoiceNo: data.invoiceNo }, retry: writeOff, reason: writingOff.reason, error: '' }); return }
      if (yes) { setApproval(a => (a ? { ...a, error: messageFor(err) } : a)); return }
      toast.error(messageFor(err))
    }
  }

  // 20 Dec: sent from the shop's own WhatsApp when it is linked; a failure is one line and the cashier can still use their own phone.
  const shopCanSend = shop?.whatsappReady === true && !!data?.customer?.phone
  const [telling, setTelling] = useState(false)
  async function tell() {
    if (telling) return
    setTelling(true)
    try {
      const { to } = await tellOrderReady(id, newOnceKey())
      toast.success(`Sent to ${to} on WhatsApp.`)
    } catch (err) { tellUser(messageFor(err)) } finally { setTelling(false) }
  }

  async function ready() {
    setBusy(true)
    try {
      await markOrderReady(id)
      toast.success('Marked ready.')
      refresh()
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  /**
   * POS-ORD-013. With money owed, the server refuses and says how much -- and that refusal is the
   * warning. The person at the till then decides, in so many words, whether to hand it over
   * anyway. That decision is recorded with their name.
   */
  // Goods out with money owed is credit: a cashier needs a manager for it, as at the counter.
  async function handOverOwing(manager) {
    try {
      await handOverOrder(id, true, manager)
      toast.success('Handed over with money still owed.')
      setApproval(null)
      refresh()
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'APPROVAL_REQUIRED' && !manager) { setApproval({ need: details, retry: handOverOwing, error: '' }); return }
      if (manager) { setApproval(a => (a ? { ...a, error: messageFor(err) } : a)); return }
      toast.error(messageFor(err))
    }
  }

  async function handOver() {
    setBusy(true)
    try {
      await handOverOrder(id)
      toast.success('Handed over.')
      refresh()
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'HANDOVER_WITH_DUE') {
        const yes = await askYesNo('Hand it over anyway?', {
          note: `${rupees(details.owedPaise)} is still owed on this order. The amount and your name will be recorded.`,
          confirmLabel: 'Hand over'
        })
        if (yes) await handOverOwing()
      } else {
        toast.error(messageFor(err))
      }
    } finally {
      setBusy(false)
    }
  }

  if (isLoading) return <p style={s.state}>Loading…</p>
  if (isError) {
    return (
      <div style={s.state}>
        <p style={s.bad}>{messageFor(error)}</p>
        <Link to="/orders" style={s.muted}>Back to orders</Link>
      </div>
    )
  }

  const kept = data.kind === 'KEPT'
  const done = data.fulfilment === 'HANDED_OVER'
  const writtenOffPaise = (data.payments ?? []).filter(p => p.status === 'WRITTEN_OFF').reduce((n, p) => n + p.amountPaise, 0)

  return (
    <div>
      {/* The order's own card leads the bill's screen (7 Dec): where it stands and what to do next, then the bill. */}
      <Receipt sale={data} crumb={<BackLink to="/orders">All orders</BackLink>} lead={
      <div style={s.lead}>

        <div style={s.headline}>
          <div>
            <b style={{ fontSize: 18 }}>{data.customer?.name || 'Customer'}</b>
            <div style={s.muted}>{WHERE[data.fulfilment]}{data.promisedAt && !done ? ` · collect ${when(data.promisedAt)}` : ''}</div>
            {data.note && <div style={s.note}>{data.note}</div>}
          </div>
          <div style={{ textAlign: 'right' }}>
            {data.owedPaise > 0
              ? <><div style={s.muted}>Still owed</div><div style={s.owedBig}>{rupees(data.owedPaise)}</div></>
              : writtenOffPaise > 0
                ? <><div style={s.muted}>Written off</div><div style={s.owedBig}>{rupees(writtenOffPaise)}</div></>
                : <div style={s.paid}>Paid in full</div>}
          </div>
        </div>

        {kept && !done && (
          <div style={s.actions} className="action-row">
            {data.owedPaise > 0 && (
              // One key per opening of the panel, so a double press records the money once.
              <button style={s.primary} onClick={() => setCollecting({ onceKey: newOnceKey() })}>
                Take payment
              </button>
            )}
            {data.fulfilment === 'WAITING' && (
              <button onClick={ready} disabled={busy}>Mark ready</button>
            )}
            <button onClick={handOver} disabled={busy}>Hand over</button>
          </div>
        )}

        {done && (data.owedPaise > 0 || writtenOffPaise > 0) && (
          <div style={s.actions} className="action-row">
            <button style={s.primary} onClick={() => setCollecting({ onceKey: newOnceKey() })}>
              {data.owedPaise > 0 ? 'Take payment' : 'They paid after all'}
            </button>
            {!writingOff && data.owedPaise > 0 && (
              <button onClick={() => setWritingOff({ onceKey: newOnceKey(), reason: '' })}>Write off</button>
            )}
          </div>
        )}
        {writingOff && (
          <form style={s.writeOff} onSubmit={e => { e.preventDefault(); writeOff() }}>
            <b>Write off {rupees(data.owedPaise)}?</b>
            <span style={s.muted}>
              For money that will never come. The bill and its GST stay as they are; the order leaves Due
              and the bill says it was written off. It cannot be returned afterwards.
            </span>
            <label style={s.muted}>
              Why
              <input value={writingOff.reason} onChange={e => setWritingOff(w => ({ ...w, reason: e.target.value }))}
                maxLength={200} placeholder="Moved away, not reachable for months" aria-label="Why it is written off" />
            </label>
            <div style={s.actions}>
              <button type="submit" style={s.danger} disabled={writingOff.reason.trim().length < 3}>Write off {rupees(data.owedPaise)}</button>
              <button type="button" onClick={() => setWritingOff(null)}>Cancel</button>
            </div>
          </form>
        )}

        {data.handoverDuePaise > 0 && (
          <p style={s.muted}>
            {data.owedPaise > 0
              ? `Handed over with ${rupees(data.handoverDuePaise)} still owed.`
              : writtenOffPaise > 0
                ? `Handed over with ${rupees(data.handoverDuePaise)} owed; ${rupees(writtenOffPaise)} written off.`
                : `Handed over with ${rupees(data.handoverDuePaise)} owed, since paid.`}
          </p>
        )}

        {/*
          * Telling the customer, from the shop's own WhatsApp: that the order is ready to collect, or
          * what is still owed. The words are ready; the cashier presses send on their phone.
          */}
        {(() => {
          const shopName = shop?.shop?.shopName ?? 'the shop'
          const link = data.receiptUrl ? ` ${data.receiptUrl}` : ''
          const ready = kept && data.fulfilment === 'READY' && waLink(data.customer?.phone,
            `Hello${data.customer?.name ? ` ${data.customer.name.split(' ')[0]}` : ''}, your order ${data.invoiceNo} at ${shopName} is ready to collect.` +
            (data.owedPaise > 0 ? ` ${rupees(data.owedPaise)} is still to pay.` : '') + link)
          const due = data.owedPaise > 0 && waLink(data.customer?.phone,
            `Hello${data.customer?.name ? ` ${data.customer.name.split(' ')[0]}` : ''}, a gentle reminder from ${shopName}: ${rupees(data.owedPaise)} is still due on bill ${data.invoiceNo}. Thank you.` + link)
          if (!ready && !due) return null
          return (
            <div style={s.actions}>
              {/* From the shop's own number when it is linked (20 Dec), kept with the bill's sends; the cashier's phone otherwise. */}
              {ready && (shopCanSend
                ? <button type="button" disabled={telling} onClick={() => tell()} aria-label="Tell them it is ready on WhatsApp"><MessageCircle size={16} aria-hidden="true" />{telling ? 'Sending…' : 'Tell them it\u2019s ready'}</button>
                : <a href={ready} target="_blank" rel="noreferrer" className="btn-like" aria-label="Tell them it is ready on WhatsApp"><MessageCircle size={16} aria-hidden="true" />Tell them it&apos;s ready</a>)}
              {due && !ready && (shopCanSend
                ? <button type="button" disabled={telling} onClick={() => tell()} aria-label="Remind them on WhatsApp what is due"><MessageCircle size={16} aria-hidden="true" />{telling ? 'Sending…' : `Remind about ${rupees(data.owedPaise)}`}</button>
                : <a href={due} target="_blank" rel="noreferrer" className="btn-like" aria-label="Remind them on WhatsApp what is due"><MessageCircle size={16} aria-hidden="true" />Remind about {rupees(data.owedPaise)}</a>)}
            </div>
          )
        })()}
      </div>
      } />

      {collecting && (
        <PaymentPanel
          mode="COLLECT"
          // The shop's own ways to pay and UPI QR, as at the counter (live 12 Oct: a balance had no QR, and Card showed even if off).
          enabledMethods={shop?.shop?.enabledPaymentMethods}
          upi={{ upiId: shop?.shop?.upiId, name: shop?.shop?.shopName, note: `Balance on ${data.invoiceNo}` }}
          upiQr={!!(shop?.inventoryConnected && shop?.shop?.upiQrEnabled)}
          totalPaise={data.owedPaise + writtenOffPaise}
          // A connected shop's credit is Inventory's, and is spent on a new bill, not on a balance (the server
          // refuses it here): no button that could only fail, and never the till's stale copy (3 Dec).
          creditPaise={shop?.inventoryConnected ? 0 : (data.customer?.storeCreditPaise ?? 0)}
          onCancel={() => setCollecting(null)}
          onConfirm={(payments) => collect(payments)}
        />
      )}
      {approval && (
        <ApprovalSheet
          need={approval.need}
          initialReason={approval.reason ?? ''}
          error={approval.error}
          busy={false}
          onCancel={() => setApproval(null)}
          onApprove={(yes) => approval.retry(yes)}
        />
      )}
    </div>
  )
}

function when(at) {
  return new Date(at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 860, alignContent: 'start' },
  state: { padding: 16, display: 'grid', gap: 10, justifyItems: 'start' },
  title: { margin: 0, fontSize: 22 },
  tab: { minHeight: 40, padding: '0 14px', fontWeight: 400, whiteSpace: 'nowrap' },
  tabOn: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  row: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 64,
    padding: '10px 0', borderBottom: '1px solid var(--line)', textDecoration: 'none', color: 'var(--ink)'
  },
  main: { minWidth: 0 },
  right: { textAlign: 'right', whiteSpace: 'nowrap', display: 'grid', gap: 6, justifyItems: 'end' },
  tags: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' },
  owed: { color: 'var(--warn)', fontWeight: 700 },
  late: { color: 'var(--bad)', fontSize: 12, fontWeight: 600 },
  panel: { padding: '12px 16px 0', display: 'grid', gap: 12, maxWidth: 760 },
  lead: { display: 'grid', gap: 12 },
  headline: { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' },
  note: { marginTop: 6, fontSize: 14 },
  owedBig: { fontSize: 24, fontWeight: 700, color: 'var(--warn)' },
  paid: { color: 'var(--good)', fontWeight: 600 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  writeOff: { display: 'grid', gap: 8, padding: 12, border: '1px solid var(--line)', borderRadius: 12 },
  danger: { background: 'var(--bad, #b42318)', color: '#fff', borderColor: 'var(--bad, #b42318)' },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  muted: { color: 'var(--ink-soft)', fontSize: 12, textDecoration: 'none' },
  bad: { color: 'var(--bad)', margin: 0 }
}
