import { useEffect, useMemo, useRef, useState } from 'react'
import { BackLink, LinkChip } from '../components/NavLinks.jsx'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import {
  loadReturnInfo, quoteReturn, recordReturn, recordExchange, searchItems, rupees, messageFor, loadWallet, quoteBasket
} from '../lib/api.js'
import { basketTotals, newOnceKey, offerOn } from '../lib/basket.js'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import CustomerSheet from '../components/CustomerSheet.jsx'
import VariantSheet from '../components/VariantSheet.jsx'
import LengthSheet from '../components/LengthSheet.jsx'
import { isMeasured, qtyText, stepOf, perUnitPaise } from '../lib/units.js'
import PaymentPanel from '../components/PaymentPanel.jsx'

/**
 * WF-RETURN-01 and WF-EXCHANGE-01. POS-RET-001..007, POS-EXC-001..005, POS-SALE-010, -011.
 *
 * One screen for both, because an exchange IS a return with a second half. The top is the same:
 * what is coming back, and why. A return then says how the money goes back; an exchange picks what
 * is going out instead, and settles only the difference.
 *
 * EVERYTHING THE SERVER WILL SAY IS SHOWN FIRST. Whether the bill can take a return at all, how
 * many of each line are left, whether it is past the window, whether a manager is needed and how
 * much can go back as money -- all before anyone taps a line. A screen that lets a cashier fill in a
 * whole return and then refuses it teaches them to reach for the cash drawer instead.
 *
 * THE REFUND FIGURE COMES FROM THE SERVER (quote), not from this screen's arithmetic. What each
 * piece is worth depends on its share of the bill's discount, and the cashier is about to say that
 * number out loud to a customer.
 */

/**
 * The difference on an exchange, paid like any bill: in a connected shop the customer's points and
 * store credit are Inventory's, asked for here (as the till does) and held when the exchange is saved.
 * Offline or no answer: one line, and the rest is taken in cash, UPI or card.
 */
function ExchangePayment({ shop, owner, difference, onCancel, onConfirm }) {
  const connected = !!(shop?.inventoryConnected && owner?.id)
  const online = navigator.onLine
  const { data: wallet, isError } = useQuery({
    queryKey: ['wallet', owner?.id, difference],
    queryFn: () => loadWallet(owner.id, difference),
    enabled: connected && online,
    retry: false,
    staleTime: 0
  })
  const w = wallet?.ok ? wallet.wallet : null
  const walletNote = !connected ? null
    : !online ? 'Points and store credit can\'t be used offline. Take the payment another way.'
    : isError ? 'Points and store credit can\'t be used right now. Take the rest another way.'
    : wallet && !wallet.ok ? wallet.reason
    : w?.points?.reason ?? w?.reason ?? null
  return (
    <PaymentPanel
      totalPaise={difference}
      heading="Difference to pay"
      confirmLabel="Complete exchange"
      enabledMethods={shop?.shop?.enabledPaymentMethods}
      // The shop's UPI QR for the difference, as at the counter (live 12 Oct: there was none).
      upi={{ upiId: shop?.shop?.upiId, name: shop?.shop?.shopName, note: 'Exchange difference' }}
      creditPaise={connected ? (w?.credit?.usablePaise ?? 0) : (owner?.storeCreditPaise ?? 0)}
      points={w?.points && w.points.usablePaise > 0 ? { ...w.points, customerName: w.customerName } : null}
      walletNote={walletNote}
      upiQr={!!(shop?.inventoryConnected && shop?.shop?.upiQrEnabled)}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

const REASONS = ['Wrong size', 'Damaged', 'Colour not as expected', 'Changed mind']
const MONEY = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', STORE_CREDIT: 'Store credit', VOUCHER: 'Back onto the gift voucher' }

export default function ReturnFlow({ mode = 'RETURN' }) {
  const exchange = mode === 'EXCHANGE'
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { shop } = useOutletContext() ?? {}

  // One key for this screen. A double press, or a retry after a timeout, records one credit note.
  const [onceKey] = useState(newOnceKey)

  const [pick, setPick] = useState({})
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState(null)
  const [reference, setReference] = useState('')
  const [customer, setCustomer] = useState(null)
  const [askCustomer, setAskCustomer] = useState(false)
  const [approval, setApproval] = useState(null)
  const [approvalError, setApprovalError] = useState('')
  const [busy, setBusy] = useState(false)

  // Exchange: what is going out instead.
  const [newLines, setNewLines] = useState([])
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [picking, setPicking] = useState(null)
  // Cloth for the new bill of an exchange: how much? (16 Nov)
  const [measuring, setMeasuring] = useState(null)
  const [paying, setPaying] = useState(false)
  // The scan box on "Coming back". A hook, so it lives up here with the others, above the early returns.
  const scanBox = useRef(null)

  /*
   * (A hook, so up here above the early returns.) THE REPLACEMENT, FOUND AS YOU TYPE (25 Nov, owner: no buttons to press, everything fast). Two letters and the
   * list fills; a scan (which ends with Enter) or Enter on an exact code still adds it straight away.
   */
  const lookedFor = useRef(0)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults([]); return undefined }
    const mine = ++lookedFor.current
    const t = setTimeout(async () => {
      try {
        const found = await searchItems(q)
        if (mine === lookedFor.current) setResults(found.items)
      } catch { /* the Enter path says why */ }
    }, 180)
    return () => clearTimeout(t)
  }, [query])


  const { data: info, isLoading, isError, error } = useQuery({
    queryKey: ['return-info', id],
    queryFn: () => loadReturnInfo(id)
  })

  /*
   * THE NEW GOODS' OFFERS, asked of Inventory as at the counter (12 Oct: an exchange charged the tag,
   * so the customer paid Rs 1,300 more than buying the same saree). Latest answer wins; no answer is
   * the tag price, never a refusal. Only the quote's id goes with the exchange -- the server re-reads it.
   */
  const [newQuote, setNewQuote] = useState(null)
  const newQuoteSeq = useRef(0)
  const exchangeCustomerId = info?.customer?.id ?? customer?.id
  useEffect(() => {
    if (!shop?.inventoryConnected || newLines.length === 0) { setNewQuote(null); return }
    const seq = ++newQuoteSeq.current
    const timer = setTimeout(async () => {
      try {
        const r = await quoteBasket({ lines: newLines.map(l => ({ itemId: l.id, qty: l.qty })), ...(exchangeCustomerId ? { customerId: exchangeCustomerId } : {}) })
        if (seq !== newQuoteSeq.current) return
        setNewQuote(r.ok ? {
          id: r.quote.quoteId,
          byCode: Object.fromEntries(r.quote.lines.filter(l => !l.unpriced).map(l => [l.itemCode, { qty: l.qty, discountPaise: l.discountPaise ?? 0 }]))
        } : null)
      } catch {
        if (seq === newQuoteSeq.current) setNewQuote(null)
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [newLines, exchangeCustomerId, shop?.inventoryConnected])

  const selection = useMemo(
    () => Object.entries(pick).filter(([, qty]) => qty > 0).map(([saleLineId, qty]) => ({ saleLineId, qty })),
    [pick]
  )

  const { data: quote, isFetching: quoting, error: quoteError } = useQuery({
    queryKey: ['return-quote', id, selection],
    queryFn: () => quoteReturn(id, selection),
    enabled: selection.length > 0 && !!info && !info.blocked,
    placeholderData: keepPreviousData
  })

  if (isLoading) return <p style={s.state}>Opening the bill…</p>
  if (isError) {
    return (
      <div style={s.state}>
        <p style={s.bad}>{messageFor(error)}</p>
        <Link to={`/bills/${id}`} style={s.muted}>Back to the bill</Link>
      </div>
    )
  }

  const back = <BackLink to={`/bills/${id}`}>Bill {info.invoiceNo}</BackLink>

  if (info.blocked) {
    return (
      <div style={s.page}>
        {back}
        <h1 style={s.title}>{exchange ? 'Exchange' : 'Return'}</h1>
        <p style={s.blocked}>{info.blocked.message}</p>
        {info.blocked.code === 'PAYMENT_BEING_CHECKED' && <LinkChip to="/payment-checks" style={{ justifySelf: 'start' }}>Open Payment checks</LinkChip>}
        {info.blocked.code === 'MONEY_OWED' && <LinkChip to={`/orders/${id}`} style={{ justifySelf: 'start' }}>Open the order</LinkChip>}
      </div>
    )
  }

  // A bill paid partly in points: the points share goes back AS POINTS (Inventory does that), so only
  // the money share is refunded here (contract §10.5). On any other bill the two are the same.
  const credit = selection.length > 0 && quote ? (quote.moneyBackPaise ?? quote.totalPaise) : 0
  const pointsBack = selection.length > 0 && quote ? (quote.pointsBack ?? 0) : 0
  const newTotal = basketTotals(newLines, 0, newQuote?.byCode).totalPaise
  // Positive: the customer pays. Negative: the shop gives back. Only meaningful in an exchange.
  const difference = exchange ? newTotal - credit : -credit
  const giveBack = Math.max(0, -difference)
  const owner = info.customer ?? customer

  // --- what would stop the button, said before it is pressed -----------------------------------
  // What of this goes back onto the gift voucher(s) that paid the bill, whatever way is chosen (19 Oct).
  const plainOntoVoucher = Math.min(Math.max(0, giveBack), info.voucherRefundablePaise ?? 0)
  // What was paid with store credit goes back as store credit by itself (3 Dec), in Inventory's proportion --
  // the server works it out (quote.creditBackPaise) and does the same when the return is saved.
  // On an exchange the share is worked on what is LEFT after the new goods, as Inventory does (3 Dec).
  const shareOf = (x) => {
    const b = quote?.creditBasis
    if (!b || b.creditPaise <= 0 || b.wholePaise <= 0 || x <= 0) return 0
    const upTo = (v) => Math.floor((b.creditPaise * Math.max(0, Math.min(b.wholePaise, v))) / b.wholePaise)
    return Math.min(x, Math.max(0, upTo(b.beforePaise + x) - upTo(b.beforePaise)))
  }
  // An exchange of a voucher-paid bill (3 Dec, as agreed with Inventory): the credit share first, then ALL the
  // rest back onto the voucher by itself -- nothing to choose. Inventory cannot record part voucher, part money
  // on an exchange yet, so a rest bigger than the voucher paid is said here, before the button (the server
  // refuses it with the same words).
  const voucherExchange = exchange && giveBack > 0 && (info.voucherRefundablePaise ?? 0) > 0
  const exchangeCredit = voucherExchange && owner ? Math.min(giveBack, shareOf(giveBack)) : 0
  const exchangeSplit = voucherExchange && giveBack - exchangeCredit > info.voucherRefundablePaise
  const ontoVoucher = voucherExchange ? (exchangeSplit ? 0 : giveBack - exchangeCredit) : plainOntoVoucher
  const ontoCredit = voucherExchange ? (exchangeSplit ? 0 : exchangeCredit)
    : method && method !== 'STORE_CREDIT' && method !== 'VOUCHER' && owner
      ? Math.min(Math.max(0, giveBack - ontoVoucher), exchange ? shareOf(giveBack) : (quote?.creditBackPaise ?? 0)) : 0
  const problem = (() => {
    if (selection.length === 0) return 'Choose what is coming back.'
    if (reason.trim().length < 3) return 'Say why it is coming back.'
    if (exchange && newLines.length === 0) return 'Choose what they are taking instead.'
    if (voucherExchange) {
      return exchangeSplit
        ? `${rupees(giveBack - exchangeCredit)} would go back part onto the gift voucher and part as money, and an exchange cannot do that yet. Take this as a return, then ring up the new goods as a new bill.`
        : null
    }
    if (giveBack > 0) {
      if (!method) return exchange ? `Choose how to give back ${rupees(giveBack)}.` : 'Choose how the money goes back.'
      if ((method === 'UPI' || method === 'CARD') && !reference.trim()) return `Add the ${MONEY[method]} refund reference.`
      if (method === 'STORE_CREDIT' && !owner) return 'Add the customer, so the credit has somewhere to go.'
      // Voucher money goes back onto the voucher first, by itself (19 Oct); the chosen way covers the rest.
      if (method === 'VOUCHER' && giveBack > ontoVoucher) {
        return `${rupees(ontoVoucher)} goes back onto the gift voucher by itself. Choose how the other ${rupees(giveBack - ontoVoucher)} goes back.`
      }
      if (method !== 'STORE_CREDIT' && method !== 'VOUCHER' && giveBack - ontoVoucher - ontoCredit > info.moneyRefundablePaise) {
        return info.moneyRefundablePaise === 0
          ? 'Nothing on this bill was paid in money. Give it as store credit.'
          : `Only ${rupees(info.moneyRefundablePaise)} of this bill was paid in money. Give it as store credit.`
      }
    }
    return null
  })()

  function setQty(saleLineId, qty, max) {
    setPick(current => ({ ...current, [saleLineId]: Math.max(0, Math.min(max, qty)) }))
  }

  function takeEverything() {
    // Cut cloth the owner does not take back is left out (16 Nov).
    setPick(Object.fromEntries(info.lines.filter(l => l.remainingQty > 0 && l.unit?.returnable !== false).map(l => [l.saleLineId, l.remainingQty])))
  }

  /*
   * A SCAN OF THE PIECE COMING BACK. A cashier at a counter scans the tag the customer hands over;
   * making them read the bill and tap the right line is the gap a scanner exists to close. Matched
   * against THIS bill's lines by barcode or code, so scanning something not on the bill says so,
   * rather than finding it in the shop and taking back a thing that was never sold here.
   */
  function scanBack(event) {
    event.preventDefault()
    const q = (scanBox.current?.value ?? '').trim().toLowerCase()
    if (!q) return
    const same = l => (l.barcode ?? '').toLowerCase() === q || (l.itemCode ?? '').toLowerCase() === q
    const line = info.lines.find(l => same(l) && l.remainingQty > 0)
    if (line?.unit?.returnable === false) {
      toast.error(`Cut cloth cannot be returned: ${line.description}.`)
    } else if (!line) {
      toast.error(info.lines.some(same) ? 'That one has already come back.' : 'That is not on this bill.')
    } else {
      const now = pick[line.saleLineId] ?? 0
      if (now >= line.remainingQty) toast.error(`All ${qtyText(line.remainingQty, line.unit)} of ${line.description} already chosen.`)
      else setQty(line.saleLineId, now + stepOf(line.unit), line.remainingQty)
    }
    // As on the sell screen: the next scan replaces this one rather than landing on the end of it.
    scanBox.current?.select()
  }

  function payload(extra = {}) {
    const refund = giveBack > 0 && method && !voucherExchange
      ? { method, ...(reference.trim() ? { reference: reference.trim() } : {}) }
      : undefined
    const base = {
      onceKey,
      lines: selection,
      reason: reason.trim(),
      ...(!info.customer && customer ? { customerId: customer.id } : {}),
      ...(refund ? { refund } : {})
    }
    // The counter, so a cash refund comes out of the drawer it is paid from. POS-SHIFT-005.
    if (!exchange) return { ...base, counterId: shop?.counters?.[0]?.id, ...extra }
    return {
      ...base,
      newSale: {
        counterId: shop?.counters?.[0]?.id,
        lines: newLines.map(l => ({ itemId: l.id, qty: l.qty })),
        ...(newQuote?.id ? { quoteId: newQuote.id } : {}),
        payments: extra.payments ?? []
      },
      ...(extra.approval ? { approval: extra.approval } : {})
    }
  }

  /**
   * Send it. A manager being needed is not an error: the server says so with the details, and the
   * approval sheet opens over this screen with everything the cashier chose still in place.
   */
  async function send(body) {
    setBusy(true)
    try {
      const result = exchange ? await recordExchange(id, body) : await recordReturn(id, body)
      toast.success(exchange ? 'Exchange recorded.' : 'Return recorded.')
      queryClient.invalidateQueries({ queryKey: ['bill', id] })
      queryClient.invalidateQueries({ queryKey: ['return-info', id] })
      queryClient.invalidateQueries({ queryKey: ['home'] })
      queryClient.invalidateQueries({ queryKey: ['bills'] })
      navigate(`/returns/${result.creditNote.id}`, { replace: true })
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'APPROVAL_REQUIRED' && !body.approval) {
        setApprovalError('')
        setApproval({ need: details, body })
      } else if (approval) {
        setApprovalError(messageFor(err))
      } else {
        toast.error(messageFor(err))
      }
    } finally {
      setBusy(false)
    }
  }

  function submit() {
    if (problem || busy) return
    if (exchange && difference > 0) { setPaying(true); return }
    send(payload())
  }

  // --- exchange: finding the replacement ---------------------------------------------------------
  async function find(event) {
    event.preventDefault()
    const q = query.trim()
    if (!q) return
    lookedFor.current++
    try {
      const found = await searchItems(q)
      if (found.items.length === 0) toast.error(`Nothing found for "${q}"`)
      if (found.exact && found.items.length === 1) addItem(found.items[0])
      else setResults(found.items)
    } catch (err) {
      toast.error(messageFor(err))
    }
  }

  function choose(item) {
    if (item.priceFromPaise && item.variantGroup) { setPicking({ group: item.variantGroup, name: item.name }); return }
    addItem(item)
  }

  // `qty`: one piece, or for cloth the length chosen in cm; cloth picked without one asks first (16 Nov).
  function addItem(item, qty) {
    if (isMeasured(item.unit) && qty === undefined) { setPicking(null); setMeasuring(item); return }
    const add = qty ?? 1
    setNewLines(current => {
      const at = current.findIndex(l => l.id === item.id)
      if (at >= 0) return current.map((l, i) => (i === at ? { ...l, qty: l.qty + add } : l))
      return [...current, {
        // The code too: the quote's offers are matched by it (offerOn).
        id: item.id, code: item.code, name: item.name, colour: item.colour, size: item.size,
        pricePaise: item.pricePaise, taxRate: item.taxRate, qty: add, unit: item.unit ?? null
      }]
    })
    setResults([])
    setQuery('')
    setPicking(null)
  }

  const changeNew = (itemId, qty) => setNewLines(current =>
    qty <= 0 ? current.filter(l => l.id !== itemId) : current.map(l => (l.id === itemId ? { ...l, qty } : l)))

  const refundChoice = giveBack > 0 && (
    <section style={s.section}>
      <h2 style={s.heading}>{exchange ? `Give back ${rupees(giveBack)} as` : 'Money goes back as'}</h2>
      {pointsBack > 0 && (
        <p style={s.muted}>
          Paid partly in points: {pointsBack} points ({rupees(quote.pointsBackPaise)}) go back to the customer as points.
          Only {rupees(giveBack)} is refunded here.
        </p>
      )}
      {!voucherExchange && (
        <div style={s.choices} role="group" aria-label="Refund method">
          {info.refundMethods.map(m => (
            <button key={m} type="button" aria-pressed={method === m}
              style={{ ...s.choice, ...(method === m ? s.choiceOn : null) }}
              onClick={() => { setMethod(m); setReference('') }}>
              {MONEY[m]}
            </button>
          ))}
        </div>
      )}
      {!voucherExchange && (method === 'UPI' || method === 'CARD') && (
        <input value={reference} onChange={e => setReference(e.target.value)}
          placeholder={`${MONEY[method]} refund reference`} aria-label="Refund reference" />
      )}
      {!voucherExchange && method === 'STORE_CREDIT' && (
        owner
          ? <p style={s.muted}>Goes to {owner.name || owner.phoneMasked || owner.phoneDisplay}{owner.storeCreditPaise != null ? `, who has ${rupees(owner.storeCreditPaise)} now` : ''}.</p>
          : <button type="button" onClick={() => setAskCustomer(true)}>+ Add customer for the credit</button>
      )}
      {ontoVoucher > 0 && (
        <p style={s.muted} role="status">
          {rupees(ontoVoucher)} goes back onto the gift voucher that paid this bill (even if it has expired since), never as cash.
          {giveBack > ontoVoucher && method && method !== 'VOUCHER' ? ` The other ${rupees(giveBack - ontoVoucher)}: ${MONEY[method].toLowerCase()}.` : ''}
        </p>
      )}
      {ontoCredit > 0 ? (
        <p style={s.muted} role="status">
          {rupees(ontoCredit)} goes back as store credit by itself, because it was paid with credit.
          {giveBack - ontoVoucher - ontoCredit > 0 ? ` The other ${rupees(giveBack - ontoVoucher - ontoCredit)}: ${MONEY[method].toLowerCase()}.` : ''}
        </p>
      ) : method && method !== 'STORE_CREDIT' && method !== 'VOUCHER' && info.moneyRefundablePaise < info.totalPaise && (
        <p style={s.muted}>Up to {rupees(info.moneyRefundablePaise)} of this bill can go back as money.</p>
      )}
    </section>
  )

  return (
    <div style={s.page}>
      {back}
      <h1 style={s.title}>{exchange ? 'Exchange' : 'Return'}</h1>

      {/* POS-RET-004, -005. The window, and whether a manager will be needed, before anything else. */}
      <p style={info.window.outside ? s.warn : s.muted}>
        Sold {info.window.daysSince === 0 ? 'within the last 24 hours' : `${info.window.daysSince} ${info.window.daysSince === 1 ? 'day' : 'days'} ago`}
        {info.window.outside
          ? ` — past the ${info.window.days}-day return window.`
          : info.window.days === null ? ' · this shop takes returns any time.' : ` · returns within ${info.window.days} days.`}
        {info.approvalNeeded && ' A manager will need to approve it.'}
        {/* A cashier with a refund limit (3 Dec): said against what this return comes to, as it changes. */}
        {!info.approvalNeeded && info.approvalAbovePaise != null && (credit > info.approvalAbovePaise
          ? ` Over ${rupees(info.approvalAbovePaise)}: a manager will need to approve it.`
          : ` You can refund up to ${rupees(info.approvalAbovePaise)} on your own.`)}
      </p>

      <section style={s.section}>
        <div style={s.headRow}>
          <h2 style={s.heading}>Coming back</h2>
          <button type="button" onClick={takeEverything} style={s.small}>All of it</button>
        </div>
        <form onSubmit={scanBack} style={s.searchRow}>
          <input ref={scanBox} placeholder="Scan or type the code of the piece coming back" aria-label="Scan the piece coming back" />
          <button type="submit">Add</button>
        </form>
        <ul style={s.list} className="card-list">
          {info.lines.map(line => {
            const qty = pick[line.saleLineId] ?? 0
            const none = line.remainingQty === 0
            // Cut cloth the owner does not take back (Inventory's tick on the product, 16 Nov).
            const kept = line.unit?.returnable === false
            return (
              <li key={line.saleLineId} style={s.line}>
                <div style={s.lineText}>
                  <div style={none ? s.gone : undefined}>{line.description}</div>
                  <div style={s.muted}>
                    {none
                      ? 'Already returned'
                      : line.returnedQty > 0
                        ? `${qtyText(line.remainingQty, line.unit)} of ${qtyText(line.qty, line.unit)} can still come back`
                        : `${qtyText(line.qty, line.unit)} bought`}
                  </div>
                </div>
                {!none && kept && (
                  <span style={s.muted}>Cut cloth: not returnable. The owner can allow it on the product in {shop?.boutiqueRun ? 'the Boutique app' : 'Inventory'}.</span>
                )}
                {!none && !kept && (
                  <div style={s.stepper}>
                    <button type="button" aria-label={`One fewer ${line.description}`}
                      onClick={() => setQty(line.saleLineId, qty - stepOf(line.unit), line.remainingQty)} disabled={qty === 0}>−</button>
                    <b style={s.qty} aria-label="Quantity coming back">{qtyText(qty, line.unit)}</b>
                    <button type="button" aria-label={`One more ${line.description}`}
                      onClick={() => setQty(line.saleLineId, qty + stepOf(line.unit), line.remainingQty)} disabled={qty >= line.remainingQty}>+</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {selection.length > 0 && (
          <div style={s.total}>
            <span>Worth</span>
            <b>{quoteError ? '—' : quote ? rupees(quote.totalPaise) : '…'}{quoting && quote ? ' …' : ''}</b>
          </div>
        )}
        {quoteError && <p style={s.bad}>{messageFor(quoteError)}</p>}
        {quote?.roundOffPaise ? <p style={s.muted}>Includes the bill's round-off of {rupees(quote.roundOffPaise)}.</p> : null}
      </section>

      <section style={s.section}>
        <h2 style={s.heading}>Why</h2>
        <div style={s.choices}>
          {REASONS.map(r => (
            <button key={r} type="button" aria-pressed={reason === r}
              style={{ ...s.choice, ...(reason === r ? s.choiceOn : null) }}
              onClick={() => setReason(r)}>{r}</button>
          ))}
        </div>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Or type the reason" aria-label="Reason" maxLength={200} />
      </section>

      {exchange && (
        <section style={s.section}>
          <h2 style={s.heading}>Taking instead</h2>
          <form onSubmit={find} style={s.searchRow}>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Type or scan: the list fills as you type" aria-label="Find the replacement" autoComplete="off" />
          </form>
          {results.length > 0 && (
            <ul style={s.list} className="card-list">
              {results.map(item => (
                <li key={item.id}>
                  <button type="button" style={s.result} onClick={() => choose(item)}>
                    <span>
                      {item.name}
                      <span style={s.muted}>
                        {' '}{item.priceFromPaise ? `${item.variantCount} colours and sizes` : [item.colour, item.size].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <b>{item.priceFromPaise ? `from ${rupees(item.priceFromPaise)}` : rupees(item.pricePaise)}</b>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ul style={s.list} className="card-list">
            {newLines.map(l => (
              <li key={l.id} style={s.line}>
                <div style={s.lineText}>
                  <div>{[l.name, l.colour, l.size].filter(Boolean).join(', ')}</div>
                  <div style={s.muted}>
                    {isMeasured(l.unit) ? `${rupees(perUnitPaise(l.pricePaise, l.unit))} / ${l.unit.short}` : `${rupees(l.pricePaise)} each`}
                    {offerOn(l, newQuote?.byCode) > 0 && <span style={{ color: 'var(--good)', marginLeft: 8 }}>offer −{rupees(offerOn(l, newQuote?.byCode))}</span>}
                  </div>
                </div>
                <div style={s.stepper}>
                  <button type="button" aria-label={`One fewer ${l.name}`} onClick={() => changeNew(l.id, l.qty - stepOf(l.unit))}>−</button>
                  <b style={s.qty}>{qtyText(l.qty, l.unit)}</b>
                  <button type="button" aria-label={`One more ${l.name}`} onClick={() => changeNew(l.id, l.qty + stepOf(l.unit))}>+</button>
                </div>
              </li>
            ))}
          </ul>
          {newLines.length > 0 && (
            <div style={s.total}><span>New items</span><b>{rupees(newTotal)}</b></div>
          )}
        </section>
      )}

      {refundChoice}

      {/* The one figure the cashier says out loud. */}
      {selection.length > 0 && quote && (!exchange || newLines.length > 0) && (
        <div style={s.bottomLine}>
          {exchange
            ? difference > 0 ? <>Customer pays <b>{rupees(difference)}</b></>
              : difference < 0 ? <>Give back <b>{rupees(-difference)}</b></>
              : <>Even — nothing to pay or give back</>
            : <>Refund <b>{rupees(credit)}</b></>}
        </div>
      )}

      <div style={s.actions}>
        {problem && <p style={s.problem}>{problem}</p>}
        <button style={s.primary} disabled={!!problem || busy || quoting} onClick={submit}>
          {busy ? 'Saving…'
            : exchange ? (difference > 0 ? `Take ${rupees(difference)}` : 'Record exchange')
            : 'Record return'}
        </button>
      </div>

      {paying && (
        <ExchangePayment
          shop={shop}
          owner={owner}
          difference={difference}
          onCancel={() => setPaying(false)}
          onConfirm={async (payments) => { await send(payload({ payments })) }}
        />
      )}

      {approval && (
        <ApprovalSheet
          need={approval.need}
          error={approvalError}
          busy={busy}
          onCancel={() => setApproval(null)}
          onApprove={(yes) => send({ ...approval.body, approval: yes })}
        />
      )}

      {askCustomer && (
        <CustomerSheet
          onPick={(c) => { setCustomer(c); setAskCustomer(false) }}
          onSkip={() => setAskCustomer(false)}
          onClose={() => setAskCustomer(false)}
        />
      )}

      {picking && (
        <VariantSheet group={picking.group} name={picking.name} onPick={(v) => addItem(v)} onClose={() => setPicking(null)} />
      )}
      {measuring && (
        <LengthSheet item={measuring} onAdd={(qty) => { const m = measuring; setMeasuring(null); addItem(m, qty) }} onClose={() => setMeasuring(null)} />
      )}
    </div>
  )
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start', paddingBottom: 96 },
  state: { padding: 16, display: 'grid', gap: 10, justifyItems: 'start' },
  title: { margin: 0, fontSize: 22 },
  heading: { margin: 0, fontSize: 13, color: 'var(--ink-soft)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' },
  headRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  section: { display: 'grid', gap: 8 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  line: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
    minHeight: 56, padding: '6px 0', borderBottom: '1px solid var(--line)'
  },
  lineText: { minWidth: 0 },
  gone: { color: 'var(--ink-soft)', textDecoration: 'line-through' },
  stepper: { display: 'flex', alignItems: 'center', gap: 6 },
  // nowrap: a length ("1.00 m") broke over two lines in the stepper on a phone (17 Nov).
  qty: { minWidth: 24, textAlign: 'center', whiteSpace: 'nowrap' },
  small: { minHeight: 36, padding: '0 12px', fontWeight: 400 },
  total: { display: 'flex', justifyContent: 'space-between', fontSize: 15 },
  choices: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  choice: { minHeight: 40, padding: '0 12px', fontWeight: 400 },
  choiceOn: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  searchRow: { display: 'flex', gap: 8 },
  result: {
    width: '100%', display: 'flex', justifyContent: 'space-between', gap: 12, textAlign: 'left',
    fontWeight: 400, minHeight: 48
  },
  bottomLine: { fontSize: 18, padding: '10px 0', borderTop: '1px solid var(--line)' },
  actions: {
    position: 'sticky', bottom: 0, background: 'var(--bg)', padding: '10px 0',
    display: 'grid', gap: 6
  },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)', minHeight: 48 },
  problem: { margin: 0, color: 'var(--ink-soft)', fontSize: 13 },
  blocked: { margin: 0, padding: 12, border: '1px solid var(--line)', borderRadius: 10, color: 'var(--warn)' },
  warn: { margin: 0, color: 'var(--warn)', fontWeight: 600 },
  muted: { margin: 0, color: 'var(--ink-soft)', fontSize: 12, textDecoration: 'none' },
  bad: { color: 'var(--bad)', margin: 0 }
}
