import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react'
import { useOutletContext, useLocation, useNavigate, Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { searchItems, loadScanIndex, completeSale, parkBill, quoteBasket, loadWallet, messageFor, rupees, loadTillStaff } from '../lib/api.js'
import { isTouchFirst } from '../lib/useMedia.js'
import { askYesNo } from '../components/Ask.jsx'
import { basketTotals, estimatedTaxablePaise, lineTotal, unitPrice, offerOn, saveDraft, loadDraft, clearDraft, newOnceKey } from '../lib/basket.js'
import { addToOutbox, isNetworkFailure, outboxItems } from '../lib/outbox.js'
import { checkIn } from '../lib/device.js'
import PaymentPanel from '../components/PaymentPanel.jsx'
import Receipt from '../components/Receipt.jsx'
import VariantSheet from '../components/VariantSheet.jsx'
import LengthSheet from '../components/LengthSheet.jsx'
import { isMeasured, qtyText, stepOf, perUnitPaise } from '../lib/units.js'
import useEscape from '../lib/useEscape.js'
import ShiftBar from '../components/ShiftBar.jsx'
import { Search, ScanBarcode, UserPlus, User, X, Camera } from 'lucide-react'
import Select from '../components/Select.jsx'
// Loaded only when the camera is opened: the barcode reader is large, and the sell screen's own
// load is on the path of every sale.
const CameraScan = lazy(() => import('../components/CameraScan.jsx'))
import CustomerSheet from '../components/CustomerSheet.jsx'
import { LARGE_B2C_PAISE } from '../lib/gst.js'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import KeepSheet from '../components/KeepSheet.jsx'
import HeldSheet from '../components/HeldSheet.jsx'
import { askText } from '../components/Ask.jsx'
import Estimate from '../components/Estimate.jsx'
import VoucherSale from '../components/VoucherSale.jsx'

/**
 * The sell screen.
 *
 * WF-SELL-01. POS-SELL-001..003, -005, -008..012, -014, -022..025.
 *
 * One screen, no navigation during a sale. Nothing here takes the cashier off this screen to
 * finish a bill.
 *
 * LAYOUT BY DEVICE. Desktop keeps the basket beside a permanent totals panel, because a counter has
 * the width and the cashier wants the running total in view at all times. Phone and tablet put the
 * basket in one column with the total and the primary action pinned to the bottom, where a thumb
 * reaches -- MASTER.md UX commandments 2 and 3.
 *
 * KEYBOARD FIRST, because a barcode scanner IS a keyboard: it types the code and presses Enter.
 * That single fact drives everything about the input -- the search box holds focus at all times and
 * takes it back after every add, every dialog and every error. A scan that lands nowhere is a scan
 * the cashier does not notice losing.
 */
export default function Till() {
  // Read once, lazily. Passing loadDraft itself rather than calling it keeps localStorage out of
  // every render.
  const [draft] = useState(loadDraft)
  const queryClient = useQueryClient()
  const [lines, setLines] = useState(draft.lines)
  const [onceKey, setOnceKey] = useState(draft.onceKey)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [busy, setBusy] = useState(false)
  const [paying, setPaying] = useState(false)
  const [receipt, setReceipt] = useState(null)
  // A sale kept on this till because the line was down when Complete was pressed. POS-OFF-002.
  const [savedOffline, setSavedOffline] = useState(null)
  // The colour/size picker, when a search result turns out to have siblings. WF-PRODUCT-01.
  const [picking, setPicking] = useState(null)
  // Cloth being added: how much? (16 Nov, sold by the metre.)
  const [measuring, setMeasuring] = useState(null)
  /*
   * The customer on this bill, or null. POS-CUST-001.
   *
   * Null is a perfectly good final answer -- someone paying cash who will not give a number is a
   * normal Saturday -- so nothing below may treat it as a missing value to be chased.
   */
  const [customer, setCustomer] = useState(draft.customer ?? null)
  // Who served the customer, for incentives -- not the cashier. Optional; nobody is the default.
  const [salesperson, setSalesperson] = useState(draft.salesperson ?? null)
  const { data: tillStaff } = useQuery({ queryKey: ['till-staff'], queryFn: loadTillStaff, staleTime: 10 * 60_000, retry: false })
  const [askingCustomer, setAskingCustomer] = useState(false)

  /*
   * Money off the whole bill, in paise. POS-SELL-015.
   *
   * Within the shop's limit a cashier gives it on their own. Over it, the server answers
   * APPROVAL_REQUIRED and the approval sheet opens on top of everything -- basket, payment and
   * customer all stay where they are.
   */
  const [billDiscountPaise, setBillDiscountPaise] = useState(draft.billDiscountPaise ?? 0)

  // The in-place approval. Holds the payments the cashier already entered, so approving does not
  // mean entering them again.
  const [approval, setApproval] = useState(null)

  /*
   * Keeping the goods for a customer. POS-ORD-001.
   *
   *   null                       an ordinary sale
   *   { step: 'details' }        asking when they will collect and what needs doing
   *   { step: 'payment', ... }   taking the advance
   *
   * Read by takePayment on every attempt -- including a retry after a manager approves -- so a kept
   * order stays a kept order all the way through, however many sheets it passes over.
   */
  const [keeping, setKeeping] = useState(null)
  // Pressed Keep with no customer yet: pick one first, then carry on to the details.
  const [keepAfterCustomer, setKeepAfterCustomer] = useState(false)
  const [showHeld, setShowHeld] = useState(false)
  const [showMore, setShowMore] = useState(false)
  // Inventory's quote for this basket (§9): the offers per code, the coupon's fate, or why there is none.
  const [quote, setQuote] = useState(null)
  const [couponCode, setCouponCode] = useState(draft.couponCode ?? '')
  const quoteSeq = useRef(0)
  // The customer's points and store credit, from Inventory, read when the payment screen opens (§10).
  const [wallet, setWallet] = useState(null)
  const [showEstimate, setShowEstimate] = useState(false)
  const [sellingVoucher, setSellingVoucher] = useState(false)
  const searchBox = useRef(null)

  // The shell already loads these and shows connection state in the header; asking again here
  // would be a second round trip for the same answer on the screen that can least afford one.
  const { device, shop } = useOutletContext() ?? {}
  const stacked = isTouchFirst(device)

  const offers = quote?.byCode ?? null
  const totals = basketTotals(lines, billDiscountPaise, offers)
  /*
   * RULE 46: a tax invoice of Rs 50,000 or more (before GST) to a customer without a GSTIN names them
   * and gives their address. Asked for here, before payment; never a reason to stop the sale.
   */
  const shopTaxInvoices = !!shop?.shop?.gstin && !['COMPOSITION', 'UNREGISTERED'].includes(shop?.shop?.gstRegistration)
  const needsBuyer = shopTaxInvoices && !customer?.gstin
    && estimatedTaxablePaise(lines, offers, totals.totalPaise) >= LARGE_B2C_PAISE
    && !(customer?.name && customer?.address)

  /*
   * THE OFFERS, asked of Inventory as the basket changes. Contract §9.
   *
   * Debounced, and the latest answer wins: a scan a second after the last must not be undone by a
   * slow reply to the earlier basket. Only an ID ever comes back here to be sent with the sale --
   * the server fetched the figures, holds them, and re-reads them at Complete, so nothing on this
   * screen can price a line. A parked bill re-quotes on recall for free: its lines change.
   *
   * No answer, any refusal, or no link: the till sells at its own prices and says so in one line.
   * An offer-less bill is never refused.
   */
  useEffect(() => {
    if (!shop?.inventoryConnected || lines.length === 0) { setQuote(null); return }
    const seq = ++quoteSeq.current
    const timer = setTimeout(async () => {
      try {
        const r = await quoteBasket({
          lines: lines.map(l => ({ itemId: l.id, qty: l.qty })),
          ...(customer ? { customerId: customer.id } : {}),
          ...(couponCode ? { couponCode } : {})
        })
        if (seq !== quoteSeq.current) return
        if (!r.ok) { setQuote({ failed: true, reason: r.reason }); return }
        const byCode = Object.fromEntries(
          r.quote.lines.filter(l => !l.unpriced).map(l => [l.itemCode, { qty: l.qty, discountPaise: l.discountPaise ?? 0, offers: l.offers ?? [] }])
        )
        setQuote({ id: r.quote.quoteId, byCode, coupon: r.quote.coupon ?? null, notes: r.quote.notes ?? [] })
      } catch (err) {
        if (seq === quoteSeq.current) setQuote({ failed: true, reason: messageFor(err) })
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [lines, customer, couponCode, shop?.inventoryConnected])

  /*
   * POINTS AND STORE CREDIT, read from Inventory the moment money is about to be taken (§10).
   *
   * Points are money: a figure that cannot be checked is not offered at all. Offline, or no answer,
   * the panel says so in one line and the sale goes on in cash, UPI or card. In a connected shop the
   * store credit offered is Inventory's too -- the till's own figure is only a cache of it.
   */
  const askingMoney = paying || keeping?.step === 'payment'
  useEffect(() => {
    if (!askingMoney || !customer || !shop?.inventoryConnected) { setWallet(null); return }
    if (!navigator.onLine) { setWallet({ ok: false, reason: 'Points and store credit can\'t be used offline. Take the payment another way.' }); return }
    let alive = true
    setWallet(null)
    loadWallet(customer.id, totals.totalPaise)
      .then(r => { if (alive) setWallet(r) })
      .catch(() => { if (alive) setWallet({ ok: false, reason: 'Points and store credit can\'t be used right now. Take the rest another way.' }) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askingMoney, customer?.id, shop?.inventoryConnected])
  // Their groups in Inventory, asked once when they are added (16 Oct) -- not only at payment, where
  // the wallet is asked. A shop not connected, offline, or Inventory slow: simply no badge.
  const [groups, setGroups] = useState([])
  useEffect(() => {
    setGroups([])
    if (!customer || !shop?.inventoryConnected || !navigator.onLine) return
    let alive = true
    loadWallet(customer.id, 0).then(r => { if (alive && r?.ok) setGroups(r.wallet.groups ?? []) }).catch(() => {})
    return () => { alive = false }
  }, [customer?.id, shop?.inventoryConnected])
  const fromInventory = !!(shop?.inventoryConnected && customer)
  const w = wallet?.ok ? wallet.wallet : null
  const walletProps = {
    creditPaise: fromInventory ? (w?.credit?.usablePaise ?? 0) : (customer?.storeCreditPaise ?? 0),
    // With the name: Inventory finds the customer by phone, so the cashier confirms it is the right person.
    points: w?.points && w.points.usablePaise > 0 ? { ...w.points, customerName: w.customerName } : null,
    walletNote: wallet && !wallet.ok ? wallet.reason
      : w?.points?.reason ?? w?.reason ?? null
  }

  // Brought back from the Sync screen ("Open in till"): the basket as it was, with its own key.
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const payload = location.state?.restore
    if (payload) {
      restore(payload)
      navigate('/sell', { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])

  // Saved together. A reload mid-sale keeps the same key, so resubmitting the same basket
  // replays instead of charging twice.
  useEffect(() => { saveDraft(lines, onceKey, { customer, salesperson, billDiscountPaise, couponCode }) }, [lines, onceKey, customer, salesperson, billDiscountPaise, couponCode])

  // The box takes focus back whenever nothing is in the way. A scanner fires into whatever has
  // focus, so anything else means a scanned saree lands in the void.
  /*
   * setTimeout, not requestAnimationFrame. rAF is tied to the compositor, so it does not fire while
   * the browser is not painting -- another window in front, the tab in the background, the screen
   * asleep. The focus never came back in those states and every scan went into the void, silently
   * (found 5 Oct, when it made the fix below look broken on the live till). Getting focus back is a
   * DOM job, not a drawing job: a zero timeout runs after React has committed, which is all this
   * needs, and it runs whether or not anything is on screen.
   */
  const after = (fn) => setTimeout(fn, 0)
  const refocus = () => after(() => searchBox.current?.focus())
  /*
   * Focus the box with its text SELECTED. After a code that found nothing, the text stays so a person
   * can correct a typo -- but a scanner does not correct, it types the next code. Left unselected, that
   * next scan landed on the end of the old text ("NOPE-999BLO-101"), found nothing either, and so did
   * every scan after it until someone cleared the box by hand (found on the live till, 1 Oct).
   * Selected, the next scan or keystroke replaces it; a click or an arrow key still edits it.
   */
  const refocusSelected = () => after(() => { searchBox.current?.focus(); searchBox.current?.select() })
  useEffect(() => { if (!paying && !receipt) refocus() }, [paying, receipt, lines.length])

  /**
   * A tapped search result. POS-SELL-006.
   *
   * If the item has siblings -- the same saree in three colours -- the cashier has not chosen yet,
   * so the picker opens. A SCANNED barcode never comes through here; it is one specific piece and
   * goes straight into the basket, because adding a tap to every scan would blow the 150 ms budget.
   */
  function chooseItem(item) {
    if (item.priceFromPaise && item.variantGroup) {
      setPicking({ group: item.variantGroup, name: item.name })
      return
    }
    addItem(item)
  }

  /*
   * `qty` is how much to add: one piece, or for cloth the length chosen in centimetres (16 Nov). Cloth
   * picked without a length asks for one first.
   */
  function addItem(item, searched, qty) {
    if (isMeasured(item.unit) && qty === undefined) {
      setMeasuring({ item, searched })
      return
    }
    const add = qty ?? 1
    // A new "typing episode" starts with every add: a lookup started before it is about old text.
    episode.current++
    setLines(current => {
      const at = current.findIndex(l => l.id === item.id)
      if (at >= 0) {
        const next = [...current]
        next[at] = { ...next[at], qty: next[at].qty + add }
        return next
      }
      return [...current, {
        id: item.id, code: item.code, name: item.name, colour: item.colour, size: item.size,
        pricePaise: item.pricePaise, taxRate: item.taxRate, qty: add, availableQty: item.availableQty,
        unit: item.unit ?? null
      }]
    })
    /*
     * Clear the box only if it still holds the code that was looked up. On a slow line a scanner can
     * already be typing the NEXT code when this lookup comes back; clearing then wiped its first
     * digits, and the rest became a code nobody has -- a lost scan at a busy counter (QA-SELL-01).
     */
    setQuery(current => (searched === undefined || current.trim() === searched ? '' : current))
    setResults([])
    refocus()
  }

  // POS-SELL-004. Only offered where there is a camera to open.
  const [scanning, setScanning] = useState(false)
  const canCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

  /*
   * SEARCH AS YOU TYPE, AND ADD BY ITSELF (7 Oct, asked for at the counter: "typing a code did nothing
   * until Enter"). A pause of a third of a second after typing looks the text up: names show their
   * matches straight away, and a code that is exactly one item goes into the basket on its own.
   *
   * Not when that code is also the start of longer ones -- "COT-01" while "COT-010" exists -- because
   * the cashier may only have paused halfway through the longer code. Those show as a result, and Enter
   * or a tap adds them. A scanner never waits for the pause: it ends with Enter, which runs at once.
   *
   * Never twice: if Enter is pressed while the pause's own lookup is still out, Enter waits for that
   * one rather than asking again, and does nothing more if it already added the item. Two scans of the
   * same code still add two -- each Enter is its own lookup.
   */
  const episode = useRef(0)
  const pending = useRef(null)

  /*
   * THE SCAN LIST (25 Nov, owner: "within milliseconds, like DMart's scanner"). Every item's code and barcode,
   * loaded once when the till opens and again the moment items change (the live 'items' message invalidates
   * ['items', ...]). A scan that matches exactly one item goes into the bill straight from here -- no round trip,
   * so a scanner can fire codes back to back and none waits for, or joins, another's lookup. Anything else (a
   * name, half a code, a code two items share) still asks the server.
   */
  const { data: scanList } = useQuery({ queryKey: ['items', 'scan-index'], queryFn: loadScanIndex, staleTime: 5 * 60_000, retry: 1 })
  const scanMap = useMemo(() => {
    const m = new Map()
    const put = (k, it) => { if (!k) return; const key = String(k).trim().toLowerCase(); m.set(key, [...(m.get(key) ?? []), it]) }
    for (const it of scanList?.items ?? []) { put(it.barcode, it); if ((it.code ?? '').toLowerCase() !== (it.barcode ?? '').toLowerCase()) put(it.code, it) }
    return m
  }, [scanList])
  const queryNow = useRef('')
  queryNow.current = query
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { if (!q) setResults([]); return }
    if (paying || receipt || keeping) return
    const ep = episode.current
    const timer = setTimeout(async () => {
      const entry = { q, episode: ep, added: false, promise: searchItems(q) }
      pending.current = entry
      try {
        const found = await entry.promise
        if (episode.current !== ep || queryNow.current.trim() !== q) return
        if (found.exact && found.items.length === 1 && !found.prefixOfOthers) {
          entry.added = true
          addItem(found.items[0], q)
        } else {
          setResults(found.items)
        }
      } catch { /* still typing; Enter says what went wrong */ } finally {
        if (pending.current === entry) pending.current = null
      }
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, paying, receipt, keeping])

  /*
   * Answers what happened, for the camera (25 Nov: it keeps scanning while items go straight in):
   * 'added' (with the item), 'measuring' or 'choose' (a choice is needed on screen), 'none' or 'error'.
   */
  async function find(event, typed, { quiet = false } = {}) {
    event?.preventDefault?.()
    const q = (typed ?? query).trim()
    if (!q) return { status: 'none' }
    // A scan of a known code: straight in, from the till's own list (milliseconds, no lookup to wait on or join).
    const local = scanMap.get(q.toLowerCase())
    if (local?.length === 1) {
      const item = local[0]
      addItem(item, q)
      return { status: isMeasured(item.unit) ? 'measuring' : 'added', item }
    }
    // The pause's lookup for this same text is already out: wait for it, and stop if it added the item.
    const joined = pending.current && pending.current.q === q && pending.current.episode === episode.current ? pending.current : null
    setBusy(true)
    try {
      const found = joined ? await joined.promise : await searchItems(q)
      if (joined?.added) return { status: 'added', item: found?.items?.[0] }
      if (found.exact && found.items.length === 1) {
        // Straight into the basket. Asking the cashier to click the only result is a click a sale,
        // all day.
        const item = found.items[0]
        addItem(item, q)
        return { status: isMeasured(item.unit) ? 'measuring' : 'added', item }
      } else if (found.items.length === 0) {
        // The box keeps what was typed: a scan that read badly is usually retyped, not re-scanned.
        if (!quiet) toast.error(`Nothing found for "${q}"`)
        setResults([])
        refocusSelected()
        return { status: 'none' }
      } else {
        setResults(found.items)
        return { status: 'choose' }
      }
    } catch (error) {
      // Same as nothing-found: the typed code stays, so the next scan must replace it, not append.
      if (!quiet) toast.error(messageFor(error))
      refocusSelected()
      return { status: 'error', message: messageFor(error) }
    } finally {
      setBusy(false)
    }
  }

  /**
   * Sell one line at a different price. POS-SELL-017.
   *
   * The screen lets anyone TRY; the server decides who may. A cashier who changes a price gets the
   * approval sheet when they take payment, exactly as for a big discount -- so there is one rule,
   * enforced in one place, and a cashier cannot get round it by using an older till.
   */
  async function overridePrice(id) {
    const line = lines.find(l => l.id === id)
    if (!line) return
    // Cloth is priced per metre on screen and per centimetre underneath (16 Nov): asked and shown per metre.
    const per = isMeasured(line.unit) ? line.unit.factor : 1
    const typed = await askText(`Sell ${line.name} at a different price${per > 1 ? ` per ${line.unit.short}` : ''}?`, String(unitPrice(line) * per / 100), {
      note: `The tag says ${rupees(line.pricePaise * per)}${per > 1 ? ` / ${line.unit.short}` : ''}.`,
      inputMode: 'decimal',
      confirmLabel: 'Use this price'
    })
    if (typed === null) { refocus(); return }
    // Per base unit, in whole paise: Rs 455/m is 455 paise a cm. A per-metre price is kept to whole rupees.
    const value = Math.round(Number(String(typed).replace(/[₹,\s]/g, '')) * 100 / per)   // "1,299", "₹ 500" too (3 Dec)
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('That is not a price.')
      refocus()
      return
    }
    setLines(current => current.map(l => (
      l.id === id
        ? { ...l, overridePricePaise: value === l.pricePaise ? undefined : value }
        : l
    )))
    refocus()
  }

  async function askCoupon() {
    const typed = await askText('Coupon code', couponCode, {
      note: 'From the customer. Inventory says whether it applies to this bill.',
      placeholder: 'DIWALI10',
      confirmLabel: 'Apply'
    })
    if (typed === null) { refocus(); return }
    setCouponCode(typed.trim().toUpperCase())
    refocus()
  }

  async function askDiscount() {
    // A percent is of what is left after the offers, as Inventory counts it (owner's decision, 14 Oct).
    const afterOffers = totals.subtotalPaise - totals.offersPaise
    const typed = await askText('Money off the whole bill', billDiscountPaise ? String(billDiscountPaise / 100) : '', {
      note: `In rupees. End with % for a percentage — 10% of ${rupees(afterOffers)}${totals.offersPaise > 0 ? ' (after offers)' : ''} is ${rupees(Math.round(afterOffers / 10))}.`,
      placeholder: '0',
      inputMode: 'decimal',
      confirmLabel: 'Take it off'
    })
    if (typed === null) { refocus(); return }
    const text = typed.replace(/[₹,\s]/g, '')   // "1,000", "₹ 500", "10 %" too (3 Dec)
    if (!text) { setBillDiscountPaise(0); refocus(); return }
    const isPercent = text.endsWith('%')
    const number = Number(text.replace('%', ''))
    if (!Number.isFinite(number) || number < 0) {
      toast.error('That is not an amount.')
      refocus()
      return
    }
    const paise = isPercent
      ? Math.round(afterOffers * number / 100)
      : Math.round(number * 100)
    setBillDiscountPaise(Math.min(paise, afterOffers))
    refocus()
  }

  /*
   * KEYS FOR A COUNTER WITH A KEYBOARD (15 Oct). Function keys, because a barcode scanner types into
   * the search box and letters there are a search. Never while a popup is open: a key must not act
   * behind a question or the payment box. F5, F6, F7, F11 and F12 stay the browser's.
   */
  const keys = useRef(null)
  keys.current = (e) => {
    if (document.querySelector('[role="dialog"], .ask-panel')) return
    const has = lines.length > 0 && !busy
    const act = {
      F2: has && (() => setPaying(true)),
      F3: () => refocusSelected(),
      F4: !customer && (() => setAskingCustomer(true)),
      F8: has && (() => askDiscount()),
      F9: has && (() => parkCurrent())
    }[e.key]
    if (act === undefined) return
    e.preventDefault()
    if (act) act()
  }
  useEffect(() => {
    const on = (e) => keys.current?.(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const setQty = (id, qty) =>
    setLines(current => qty <= 0
      ? current.filter(l => l.id !== id)
      : current.map(l => (l.id === id ? { ...l, qty } : l)))

  function startAgain() {
    setLines([])
    setCustomer(null)
    setSalesperson(null)
    setBillDiscountPaise(0)
    setCouponCode('')
    setQuote(null)
    setApproval(null)
    setKeeping(null)
    setKeepAfterCustomer(false)
    // A NEW key for the next basket. Reusing it would make the next sale look like a replay of the
    // last one and hand the cashier back the wrong bill.
    setOnceKey(newOnceKey())
    clearDraft()
    setReceipt(null)
    setPaying(false)
    // The next customer starts with an empty box, whatever was left in it.
    setQuery('')
    setResults([])
    refocus()
  }

  async function takePayment(payments, managerApproval) {
    const counterId = shop?.counters?.[0]?.id
    if (!counterId) {
      toast.error('This till has no counter set up yet.')
      return
    }
    const body = {
      onceKey,
      counterId,
      lines: lines.map(l => ({
        itemId: l.id,
        qty: l.qty,
        ...(l.overridePricePaise ? { overridePricePaise: l.overridePricePaise } : {})
      })),
      ...(customer ? { customerId: customer.id } : {}),
      ...(salesperson ? { salespersonId: salesperson.id } : {}),
      ...(billDiscountPaise ? { billDiscountPaise } : {}),
      // The quote's id, never its figures. The server re-reads what it held (§9).
      ...(quote?.id ? { quoteId: quote.id } : {}),
      ...(couponCode ? { couponCode } : {}),
      ...(managerApproval ? { approval: managerApproval } : {}),
      ...(keeping?.step === 'payment' && keeping.payLater
        ? { payLater: true }
        : keeping?.step === 'payment'
        ? {
            kind: 'KEPT',
            ...(keeping.promisedAt ? { promisedAt: keeping.promisedAt } : {}),
            ...(keeping.note ? { note: keeping.note } : {})
          }
        : {}),
      payments
    }
    try {
      const result = await completeSale(body)
      // Plain lines, not errors: offers that could not be checked after all, mostly.
      ;(result.notes ?? []).forEach(n => toast(n, { duration: 6000 }))
      setApproval(null)
      setKeeping(null)
      // Cleared HERE, on save -- not in startAgain. A cashier who walks away after handing
      // over the bill, or whose browser reloads before they press Next sale, must not come back
      // to a basket that has already been paid for.
      clearDraft()
      // Bills, Home, Orders, the customer's card and pieces-left all changed: read them fresh next
      // time they are opened, not from the 30-second cache.
      queryClient.invalidateQueries()
      setReceipt(result.sale)
      setPaying(false)
      if (result.replayed) toast('That bill was already saved. Showing it again.')
    } catch (error) {
      const details = error?.response?.data?.details

      /*
       * The line is down -- no reply at all, or a gateway that could not reach the server. POS-OFF-002.
       *
       * The customer has paid and is standing there. Keep the sale on this till, exactly as it was
       * sent and with the same once-key, and send it when the line is back: the server numbers it
       * then. If this attempt did arrive and only the reply was lost, sending it again gets that
       * same bill back -- never a second one.
       *
       * Not when a manager's PIN is in the request: a PIN is never written to this device's storage.
       */
      if (isNetworkFailure(error) && !managerApproval) {
        keepOnDevice(body, payments)
        return
      }

      /*
       * Somebody needs to say yes. Open the approval sheet ON TOP of the payment sheet, holding the
       * payments already entered -- the cashier should never have to type them twice, and should
       * never be signed out for a manager to approve.
       */
      if (details?.code === 'APPROVAL_REQUIRED') {
        setApproval({ need: details, payments, error: null, busy: false })
        return
      }

      // An approval that was tried and refused: wrong PIN, not allowed, too many tries. Stay on the
      // approval sheet and say why, in the server's own words.
      if (managerApproval && approval) {
        setApproval(a => ({ ...a, error: messageFor(error), busy: false }))
        return
      }

      // Stays on the payment screen with the basket intact. A failed save must never look like a
      // completed sale, and must never cost the cashier the basket.
      toast.error(messageFor(error))
    }
  }

  /** POS-OFF-002. Put the sale in this till's outbox and clear the counter for the next customer. */
  function keepOnDevice(body, payments) {
    addToOutbox({
      onceKey,
      body: { ...body, madeOfflineAt: new Date().toISOString() },
      restore: {
        lines,
        ...(customer ? { customer } : {}),
        ...(billDiscountPaise ? { billDiscountPaise } : {}),
        onceKey
      },
      summary: {
        totalPaise: totals.totalPaise,
        // A length of cloth counts as one item, not 225 (16 Nov).
        pieces: lines.reduce((n, l) => n + (isMeasured(l.unit) ? 1 : l.qty), 0),
        first: lines[0]?.name ?? 'Sale',
        more: Math.max(0, lines.length - 1),
        customerName: customer?.name ?? null,
        paidBy: [...new Set(payments.map(p => p.method))],
        kept: keeping?.step === 'payment'
      }
    })
    clearDraft()
    setApproval(null)
    setKeeping(null)
    setPaying(false)
    setSavedOffline({ totalPaise: totals.totalPaise, waiting: outboxItems().length })
    checkIn()
  }

  async function approve(managerApproval) {
    setApproval(a => ({ ...a, busy: true, error: null }))
    await takePayment(approval.payments, managerApproval)
  }

  /** POS-ORD-001. A kept order needs to know who it is for, so ask first if nobody is on the bill. */
  function startKeeping() {
    setShowMore(false)
    if (!customer) {
      setKeepAfterCustomer(true)
      setAskingCustomer(true)
      return
    }
    setKeeping({ step: 'details' })
  }

  /*
   * A CREDIT SALE (udhaar): the goods go home now and the rest is owed. Owed money belongs to a
   * person, so the customer comes first; then straight to what they pay now -- nothing is fine.
   */
  function startCredit() {
    setShowMore(false)
    if (!customer) {
      setKeepAfterCustomer('CREDIT')
      setAskingCustomer(true)
      return
    }
    setKeeping({ step: 'payment', payLater: true })
  }

  /**
   * POS-SELL-019. Put this basket down and start a fresh one.
   *
   * The parked basket keeps ITS once-key; the till gets a NEW one for whatever comes next. If
   * Complete was pressed and timed out before the cashier panicked and parked, recalling it with
   * the same key means a second press replays the sale that may exist rather than making another.
   */
  async function parkCurrent() {
    setShowMore(false)
    const counterId = shop?.counters?.[0]?.id
    if (!counterId) {
      toast.error('This till has no counter set up yet.')
      return
    }
    try {
      const held = await parkBill({
        counterId,
        payload: {
          lines,
          ...(customer ? { customer } : {}),
          ...(salesperson ? { salesperson } : {}),
          ...(billDiscountPaise ? { billDiscountPaise } : {}),
          onceKey
        }
      })
      toast.success(`Parked as "${held.label}".`)
      queryClient.invalidateQueries({ queryKey: ['held-bills'] })
      startAgain()
    } catch (error) {
      toast.error(messageFor(error))
      refocus()
    }
  }

  /** POS-SELL-020. The basket comes back exactly as it was put down -- key and all. */
  function restore(payload) {
    setLines(Array.isArray(payload?.lines) ? payload.lines : [])
    setCustomer(payload?.customer ?? null)
    setSalesperson(payload?.salesperson ?? null)
    setBillDiscountPaise(payload?.billDiscountPaise ?? 0)
    setOnceKey(payload?.onceKey || newOnceKey())
    setShowHeld(false)
    toast.success('Bill brought back.')
    refocus()
  }

  if (receipt) return <Receipt sale={receipt} onDone={startAgain} />
  if (savedOffline) {
    return (
      <SavedOnDevice
        totalPaise={savedOffline.totalPaise}
        waiting={savedOffline.waiting}
        onDone={() => { setSavedOffline(null); startAgain() }}
      />
    )
  }

  return (
    <div style={s.page}>
      <main style={{ ...s.body, ...(stacked ? s.bodyStacked : s.bodySplit) }}>
        <section style={s.left}>
          <ShiftBar counter={shop?.counters?.[0]} />
          <form onSubmit={find} style={s.searchWrap}>
            <Search size={20} style={s.searchIcon} aria-hidden="true" />
            <input
              ref={searchBox}
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Scan a barcode, or type a code or name"
              aria-label="Find an item"
              className="wide-input"
              style={{ ...s.search, ...(canCamera ? { paddingRight: 60 } : null) }}
            />
            {canCamera && (
              <button type="button" style={s.cameraBtn} onClick={() => setScanning(true)} aria-label="Scan with camera">
                <Camera size={20} />
              </button>
            )}
          </form>
          {scanning && (
            <Suspense fallback={null}>
              <CameraScan
                onClose={() => { setScanning(false); refocus() }}
                // Undo in the camera: one fewer of what it last added (the line goes when it reaches none).
                onUndo={(id) => setLines(cur => cur.flatMap(l => (l.id !== id ? [l] : l.qty > 1 ? [{ ...l, qty: l.qty - 1 }] : [])))}
                onCode={async (code) => {
                  // The camera stays open while items go straight in (25 Nov); a choice on screen closes it.
                  const r = await find(null, code, { quiet: true })
                  if (r.status === 'added') return { added: true, name: r.item?.name, id: r.item?.id }
                  if (r.status === 'none') return { added: false, message: `Nothing found for ${code}` }
                  if (r.status === 'error') return { added: false, message: r.message }
                  setScanning(false)
                  return { close: true }
                }}
              />
            </Suspense>
          )}

          {results.length > 0 && (
            <ul style={s.results} className="card-list" aria-label="Matches">
              {results.map(item => (
                <li key={item.id}>
                  <button style={s.result} onClick={() => chooseItem(item)}>
                    {item.imageUrl
                      ? <img src={item.imageUrl} alt="" style={s.thumb} />
                      : <span style={{ ...s.thumb, ...s.noImage }} aria-hidden="true" />}
                    <span style={s.resultText}>
                      <span>{item.name}</span>
                      <span style={s.muted}>
                        {item.priceFromPaise
                          ? `${item.variantCount} colours and sizes`
                          : [item.colour, item.size, item.code].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span style={s.resultRight}>
                      {/* A row standing for several colours shows the cheapest as a "from" price;
                          a specific piece shows its own. */}
                      <b>{item.priceFromPaise ? `from ${rupees(perUnitPaise(item.priceFromPaise, item.unit))}` : rupees(perUnitPaise(item.pricePaise, item.unit))}{isMeasured(item.unit) ? ` / ${item.unit.short}` : ''}</b>
                      {!item.priceFromPaise && <Left qty={item.availableQty} unit={item.unit} />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {lines.length === 0 && results.length === 0 && (
            <div style={s.empty}>
              <span style={s.emptyIcon}><ScanBarcode size={30} aria-hidden="true" /></span>
              <b style={{ fontSize: 16 }}>Scan an item to start.</b>
              <span style={s.muted}>Or type a name or code in the box above.</span>
            </div>
          )}

          {/*
            * On a phone or tablet the basket is a list of cards, one per line -- a five-column table
            * squeezed into 390px scrolls sideways and hides the line total. At the counter it stays a
            * table, where the columns are what a cashier scans down.
            */}
          {lines.length > 0 && stacked && (
            <ul style={s.lineList} className="card-list">
              {lines.map(line => (
                <li key={line.id} style={s.lineRow}>
                  <div style={s.lineTop}>
                    <div style={{ minWidth: 0 }}>
                      <div style={s.lineName}>{line.name}</div>
                      <div style={s.muted}>
                        {[line.colour, line.size].filter(Boolean).join(', ')}
                        {line.colour || line.size ? ' · ' : ''}{line.code}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <b style={s.lineTotal}>{rupees(lineTotal(line, offers))}</b>
                      {offerOn(line, offers) > 0 && <div style={s.offer}>offer −{rupees(offerOn(line, offers))}</div>}
                    </div>
                  </div>
                  <div style={s.lineBottom}>
                    <div style={s.qty}>
                      <button style={s.qtyBtn} onClick={() => setQty(line.id, line.qty - stepOf(line.unit))} aria-label="One less">−</button>
                      <span style={s.qtyNum}>{qtyText(line.qty, line.unit)}</span>
                      <button style={s.qtyBtn} onClick={() => setQty(line.id, line.qty + stepOf(line.unit))} aria-label="One more">+</button>
                    </div>
                    <button style={s.priceBtn} onClick={() => overridePrice(line.id)} aria-label={`Change the price of ${line.name}`}>
                      {isMeasured(line.unit) ? `${rupees(perUnitPaise(unitPrice(line), line.unit))} / ${line.unit.short}` : `${rupees(unitPrice(line))} each`}
                    </button>
                    {line.overridePricePaise && <span style={s.wasPrice}>was {rupees(perUnitPaise(line.pricePaise, line.unit))}</span>}
                    <button style={{ ...s.remove, marginLeft: 'auto' }} onClick={() => setQty(line.id, 0)} aria-label={`Remove ${line.name}`}>×</button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {lines.length > 0 && !stacked && (
            <div style={s.basket}>
            <table style={s.table}>
              <thead>
                <tr>
                  <th style={s.th}>Item</th>
                  <th style={{ ...s.th, width: 130 }}>Qty</th>
                  <th style={{ ...s.thRight, width: 110 }}>Price</th>
                  <th style={{ ...s.thRight, width: 110 }}>Total</th>
                  <th style={{ ...s.th, width: 44 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map(line => (
                  <tr key={line.id}>
                    <td style={s.td}>
                      {line.name}
                      <div style={s.muted}>
                        {[line.colour, line.size].filter(Boolean).join(', ')}
                        {line.colour || line.size ? ' · ' : ''}{line.code}
                      </div>
                    </td>
                    <td style={s.td}>
                      <div style={s.qty}>
                        <button style={s.qtyBtn} onClick={() => setQty(line.id, line.qty - stepOf(line.unit))} aria-label="One less">−</button>
                        <span style={s.qtyNum}>{qtyText(line.qty, line.unit)}</span>
                        <button style={s.qtyBtn} onClick={() => setQty(line.id, line.qty + stepOf(line.unit))} aria-label="One more">+</button>
                      </div>
                    </td>
                    <td style={s.tdRight}>
                      <button
                        style={s.priceBtn}
                        onClick={() => overridePrice(line.id)}
                        aria-label={`Change the price of ${line.name}`}
                      >
                        {rupees(perUnitPaise(unitPrice(line), line.unit))}{isMeasured(line.unit) ? ` / ${line.unit.short}` : ''}
                      </button>
                      {line.overridePricePaise && (
                        <div style={s.wasPrice}>was {rupees(perUnitPaise(line.pricePaise, line.unit))}</div>
                      )}
                    </td>
                    <td style={s.tdRight}>
                      <b>{rupees(lineTotal(line, offers))}</b>
                      {offerOn(line, offers) > 0 && <div style={s.offer}>offer −{rupees(offerOn(line, offers))}</div>}
                    </td>
                    <td style={s.td}>
                      <button style={s.remove} onClick={() => setQty(line.id, 0)} aria-label={`Remove ${line.name}`}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>

        <aside style={{ ...s.right, ...(stacked ? s.rightStacked : s.rightSplit) }} className={stacked ? 'till-checkout' : undefined}>
          {/* On a phone (17 Nov) the panel is a grid: who on top, the total beside the buttons below.
              'contents' lets this wrapper's parts take their own places in that grid. */}
          <div style={stacked ? { display: 'contents' } : undefined}>
            <div style={stacked ? s.whoRow : undefined} className={stacked ? 'till-who' : undefined}>
            {/* Above the total, because it is the thing a cashier checks last before taking
                money -- and because leaving it blank has to stay effortless. */}
            <div style={stacked ? { ...s.customer, marginBottom: 0 } : s.customer}>
              {customer ? (<>
                <span style={s.customerChip}>
                  <User size={16} aria-hidden="true" />
                  <span style={s.customerName}>{customer.name || customer.phoneDisplay}</span>
                  {/* Their groups in Inventory -- VIP, Wholesale -- so the cashier knows who is at the counter (16 Oct). */}
                  {groups.slice(0, 3).map(g => <span key={g} className="chip good" style={s.groupBadge}>{g}</span>)}
                  <button style={s.customerClear} onClick={() => setCustomer(null)} aria-label="Remove customer"><X size={15} /></button>
                </span>
              {/* Who is at the counter (15 Oct): what they owe first, because it changes what the
                  cashier does next; otherwise how good a customer they are. */}
              {customer.owedPaise > 0
                ? (
                  <div style={{ ...s.customerFacts, color: 'var(--bad)' }} role="status">
                    Owes {rupees(customer.owedPaise)}
                    {customer.creditLimitPaise != null && ` · ${rupees(Math.max(0, customer.creditLimitPaise - customer.owedPaise))} credit left`}
                  </div>
                )
                : customer.visitCount > 0 && (
                  <div style={s.customerFacts}>
                    {customer.visitCount} {customer.visitCount === 1 ? 'visit' : 'visits'} · {rupees(customer.lifetimeSpentPaise)} spent
                    {customer.creditLimitPaise != null && ` · ${rupees(customer.creditLimitPaise)} credit allowed`}
                  </div>
                )}
              </>) : (
                <button style={s.customerAdd} onClick={() => setAskingCustomer(true)}>
                  <UserPlus size={16} aria-hidden="true" /> Add customer
                </button>
              )}
            </div>
            {tillStaff?.staff?.length > 0 && (
              <label style={stacked ? { ...s.servedBy, margin: 0 } : s.servedBy}>
                {/* On a phone the words go (the drop-down keeps its name for screen readers), so it fits beside Add customer. */}
                {!stacked && 'Served by'}
                <Select
                  value={salesperson?.id ?? ''}
                  onChange={e => {
                    const p = tillStaff.staff.find(x => x.id === e.target.value)
                    setSalesperson(p ? { id: p.id, name: p.name } : null)
                  }}
                  aria-label="Served by"
                  // Never narrower than its words (seen 9 Oct: "Nobody choser" on a phone); it drops below instead.
                  style={stacked ? { flex: '0 1 auto', minHeight: 40, maxWidth: 190 } : { flex: '1 0 auto' }}
                >
                  <option value="">{stacked ? 'Who served?' : 'Nobody chosen'}</option>
                  {tillStaff.staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </label>
            )}
            </div>
            {needsBuyer && (
              <div style={stacked ? { ...s.muted, gridColumn: '1 / -1' } : s.muted} role="note">
                Rs 50,000 or more: GST rules ask for the customer's name and address on this bill.{' '}
                <button type="button" className="btn-quiet" style={{ marginLeft: 4 }} onClick={() => setAskingCustomer(true)}>
                  {customer ? 'Add them' : 'Add customer'}
                </button>
              </div>
            )}
            <div style={stacked ? { minWidth: 0, alignSelf: 'end' } : undefined} className={stacked ? 'till-total' : undefined}>
            <div style={s.totalLabel}>Total</div>
            <div style={stacked ? { ...s.totalValue, fontSize: 34 } : s.totalValue}>{rupees(totals.totalPaise)}</div>
            {totals.offersPaise > 0 && (
              <div style={s.offer}>Offers −{rupees(totals.offersPaise)}</div>
            )}
            {quote?.coupon && (
              <div style={quote.coupon.accepted ? s.offer : s.muted}>
                {quote.coupon.accepted ? `Code ${quote.coupon.code} applied` : (quote.coupon.reason ?? `Code ${quote.coupon.code} not accepted`)}
              </div>
            )}
            {quote?.failed && <div style={s.muted}>Offers could not be checked</div>}
            {quote?.notes?.[0] && <div style={s.muted}>{quote.notes[0]}</div>}
            {totals.discountPaise > 0 && (
              <div style={s.muted}>Discount −{rupees(totals.discountPaise)}</div>
            )}
            {totals.roundOffPaise !== 0 && (
              <div style={s.muted}>Rounding {rupees(totals.roundOffPaise)}</div>
            )}
            <div style={{ ...s.muted, marginTop: 8 }}>
              {lines.length} {lines.length === 1 ? 'line' : 'lines'}
              {' · '}
              {(() => {
                const n = lines.reduce((sum, l) => sum + (isMeasured(l.unit) ? 1 : l.qty), 0)
                return `${n} ${n === 1 ? 'item' : 'items'}`
              })()}
            </div>
            </div>
          </div>

          <div style={stacked ? { display: 'grid', gap: 8, alignSelf: 'end' } : { display: 'grid', gap: 8 }} className={stacked ? 'till-actions' : undefined}>
            {/*
              * ONE primary action, and everything else behind More. On a phone this panel is a
              * single bar under the basket, and five secondary buttons round "Take payment" is the
              * opposite of MASTER's one-obvious-action rule.
              */}
            <button onClick={() => setShowMore(true)}>More</button>
            <button
              style={s.complete}
              disabled={lines.length === 0 || busy}
              onClick={() => setPaying(true)}
              aria-keyshortcuts="F2"
              title="F2"
            >
              Take payment
            </button>
          </div>
        </aside>
      </main>

      {paying && (
        <PaymentPanel
          totalPaise={totals.totalPaise}
          enabledMethods={shop?.shop?.enabledPaymentMethods}
          {...walletProps}
          upiQr={!!(shop?.inventoryConnected && shop?.shop?.upiQrEnabled)}
          upi={{ upiId: shop?.shop?.upiId, name: shop?.shop?.shopName, note: 'Bill at the counter' }}
          vouchers={!!shop?.inventoryConnected && navigator.onLine}
          onCancel={() => { setPaying(false); refocus() }}
          onConfirm={takePayment}
        />
      )}

      {showMore && (
        /*
         * MORE FOR THIS BILL (redone 9 Oct, seen on a laptop): it was nine identical buttons rising from
         * the bottom, cut off below the screen, far from the More button, saying nothing about what each
         * did -- and Clear bill emptied an ₹81,500 bill at one touch. Now: a titled menu beside the
         * button on a computer (a scrolling sheet on a phone), each choice with a line saying what it
         * does, grouped, and Clear bill apart and asking first.
         */
        <div style={{ ...s.moreBackdrop, ...(stacked ? s.moreBackdropPhone : s.moreBackdropDesk) }} role="dialog" aria-label="More actions" onClick={() => { setShowMore(false); refocus() }}>
          <div style={{ ...s.moreSheet, ...(stacked ? s.moreSheetPhone : s.moreSheetDesk) }} onClick={e => e.stopPropagation()}>
            <OnEscape run={() => { setShowMore(false); refocus() }} />
            <div style={s.moreHead}>
              <b>More for this bill</b>
              <button type="button" style={s.moreClose} aria-label="Close" onClick={() => { setShowMore(false); refocus() }}>×</button>
            </div>
            {lines.length > 0 && (
              <>
                <div style={s.moreGroup}>Price</div>
                <MoreItem label={totals.discountPaise > 0 ? 'Change discount' : 'Discount'} hint="Take an amount or a percent off the whole bill."
                  onClick={() => { setShowMore(false); askDiscount() }} />
                {shop?.inventoryConnected && (
                  <MoreItem label={couponCode ? `Coupon ${couponCode}` : 'Coupon code'} hint="The customer has a code from an offer."
                    onClick={() => { setShowMore(false); askCoupon() }} />
                )}
                <div style={s.moreGroup}>Goes home later, or paid later</div>
                <MoreItem label="Keep for customer" hint="Kept in the shop — tailor, fall and pico — with an advance." onClick={startKeeping} />
                <MoreItem label="Sell on credit" hint="Goes home now, the rest is paid later (udhaar)." onClick={startCredit} />
              </>
            )}
            <div style={s.moreGroup}>Show or put aside</div>
            {lines.length > 0 && (
              <MoreItem label="Estimate" hint="A quotation to show or send — not a bill." onClick={() => { setShowMore(false); setShowEstimate(true) }} />
            )}
            {lines.length > 0 && <MoreItem label="Park this bill" hint="Put it aside and bill the next customer." onClick={parkCurrent} />}
            <MoreItem label="Parked bills" hint="Bring back a bill that was put aside." onClick={() => { setShowMore(false); setShowHeld(true) }} />
            {/* Only where the shop sells them (19 Oct): Inventory's switch, or not said yet (an older Inventory). */}
            {shop?.inventoryConnected && shop?.shop?.giftVouchers?.enabled !== false && (
              <>
                <div style={s.moreGroup}>Gift vouchers</div>
                <MoreItem label="Sell a gift voucher" hint="A code for an amount, spent later at any till of the shop." onClick={() => { setShowMore(false); setSellingVoucher(true) }} />
              </>
            )}
            {lines.length > 0 && (
              <div style={s.moreDanger}>
                <MoreItem danger label="Clear bill" hint="Take everything off. Nothing is sold."
                  onClick={async () => {
                    setShowMore(false)
                    if (await askYesNo('Clear this bill?', { note: `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}, ${rupees(totals.totalPaise)}, come off. Nothing was sold.`, confirmLabel: 'Clear bill', danger: true })) startAgain()
                    else refocus()
                  }} />
              </div>
            )}
            {/* The keys, where someone looking for a quicker way will look. Not on a phone. */}
            {!stacked && (
              <p style={s.keysHint}>Keys: F2 pay · F3 search · F4 customer · F8 discount · F9 park</p>
            )}
          </div>
        </div>
      )}

      {sellingVoucher && (
        <VoucherSale shop={shop?.shop} counterId={shop?.counters?.[0]?.id} onClose={() => { setSellingVoucher(false); refocus() }} />
      )}

      {showEstimate && (
        <Estimate shop={shop?.shop} lines={lines} totals={totals} offers={offers} customer={customer}
          onClose={() => { setShowEstimate(false); refocus() }} />
      )}

      {keeping?.step === 'details' && (
        <KeepSheet
          customer={customer}
          onNext={(details) => setKeeping({ step: 'payment', ...details })}
          onCancel={() => { setKeeping(null); refocus() }}
        />
      )}

      {keeping?.step === 'payment' && (
        <PaymentPanel
          mode={keeping.payLater ? 'CREDIT' : 'ADVANCE'}
          totalPaise={totals.totalPaise}
          enabledMethods={shop?.shop?.enabledPaymentMethods}
          {...walletProps}
          upiQr={!!(shop?.inventoryConnected && shop?.shop?.upiQrEnabled)}
          upi={{ upiId: shop?.shop?.upiId, name: shop?.shop?.shopName, note: 'Bill at the counter' }}
          onCancel={() => { setKeeping(null); refocus() }}
          onConfirm={takePayment}
        />
      )}

      {showHeld && (
        <HeldSheet
          basketIsEmpty={lines.length === 0}
          onRecalled={restore}
          onClose={() => { setShowHeld(false); refocus() }}
        />
      )}

      {approval && (
        <ApprovalSheet
          need={approval.need}
          error={approval.error}
          busy={approval.busy}
          onApprove={approve}
          onCancel={() => setApproval(null)}
        />
      )}

      {askingCustomer && (
        <CustomerSheet
          needAddress={needsBuyer}
          onPick={(c) => {
            setCustomer(c)
            setAskingCustomer(false)
            if (keepAfterCustomer) {
              setKeeping(keepAfterCustomer === 'CREDIT' ? { step: 'payment', payLater: true } : { step: 'details' })
              setKeepAfterCustomer(false)
            } else {
              refocus()
            }
          }}
          onSkip={() => { setAskingCustomer(false); setKeepAfterCustomer(false); refocus() }}
          onClose={() => { setAskingCustomer(false); setKeepAfterCustomer(false); refocus() }}
        />
      )}

      {measuring && (
        <LengthSheet
          item={measuring.item}
          onAdd={(qty) => { const m = measuring; setMeasuring(null); addItem(m.item, m.searched, qty) }}
          onClose={() => { setMeasuring(null); refocus() }}
        />
      )}

      {picking && (
        <VariantSheet
          group={picking.group}
          name={picking.name}
          onPick={(variant) => { setPicking(null); addItem(variant) }}
          onClose={() => { setPicking(null); refocus() }}
        />
      )}
    </div>
  )
}

/** How many are left, when that is known. Null is not zero, and must not be shown as zero. */
function Left({ qty, unit }) {
  if (qty === null || qty === undefined) return null
  if (qty <= 0) return <span style={{ ...s.muted, color: 'var(--bad)' }}>none left</span>
  // Cloth: what is left in metres (16 Nov), never "last one" for one centimetre.
  if (isMeasured(unit)) return <span style={s.muted}>{qtyText(qty, unit)} left</span>
  if (qty === 1) return <span style={{ ...s.muted, color: 'var(--warn)' }}>last one</span>
  return <span style={s.muted}>{qty} left</span>
}

const s = {
  offer: { color: 'var(--good)', fontSize: 12, fontWeight: 600 },
  page: { height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 },
  body: { flex: 1, display: 'grid', minHeight: 0 },
  // Counter: basket and totals side by side, total always in view.
  bodySplit: { gridTemplateColumns: 'minmax(0, 1fr) 340px' },
  // Phone and tablet: one column, totals pinned under it.
  bodyStacked: { gridTemplateRows: 'minmax(0, 1fr) auto' },
  left: { padding: 20, overflow: 'auto', minWidth: 0, display: 'grid', gap: 14, alignContent: 'start' },
  right: { background: 'var(--panel)', padding: 20, display: 'flex' },
  whoRow: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  rightSplit: {
    borderLeft: '1px solid var(--line)',
    flexDirection: 'column', justifyContent: 'space-between',
    boxShadow: '-8px 0 24px -20px rgba(20, 30, 16, 0.25)'
  },
  rightStacked: {
    borderTop: '1px solid var(--line)',
    // Who on the top row; the total beside More and Take payment under it (17 Nov).
    display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: 12, rowGap: 10, alignItems: 'end',
    padding: '12px 16px',
    paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
    boxShadow: '0 -8px 24px -18px rgba(20, 30, 16, 0.3)'
  },
  searchWrap: { position: 'relative' },
  cameraBtn: {
    position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', minHeight: 42, minWidth: 42, padding: 0,
    display: 'grid', placeItems: 'center', borderRadius: 12, border: 'none', boxShadow: 'none', background: 'var(--brand-tint)', color: 'var(--brand-deep)'
  },
  searchIcon: { position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-soft)', pointerEvents: 'none' },
  search: { minHeight: 56, paddingLeft: 48, fontSize: 17, borderRadius: 16, boxShadow: 'var(--shadow)' },
  empty: {
    display: 'grid', justifyItems: 'center', gap: 6, textAlign: 'center', padding: '48px 16px',
    color: 'var(--ink)', background: 'var(--panel)', borderRadius: 'var(--radius)', border: '1px dashed var(--line-strong)'
  },
  emptyIcon: { display: 'grid', placeItems: 'center', width: 60, height: 60, borderRadius: 18, background: 'var(--brand-tint)', color: 'var(--brand-deep)', marginBottom: 6 },
  results: { listStyle: 'none', margin: 0, padding: 0, display: 'grid' },
  result: {
    width: '100%', display: 'flex', alignItems: 'center', border: 'none', boxShadow: 'none', borderRadius: 0,
    borderBottom: '1px solid var(--line)', background: 'transparent',
    textAlign: 'left', fontWeight: 400, gap: 14, minHeight: 68, padding: '8px 0'
  },
  resultText: { display: 'grid', flex: 1, minWidth: 0, gap: 2, fontWeight: 600 },
  resultRight: { display: 'grid', justifyItems: 'end', gap: 2 },
  thumb: { width: 48, height: 48, borderRadius: 12, flex: '0 0 auto', objectFit: 'cover' },
  noImage: { background: 'var(--bg)', border: '1px solid var(--line)' },
  lineList: { listStyle: 'none', margin: 0, padding: 0, display: 'grid' },
  lineRow: { display: 'grid', gap: 10, padding: '12px 0', borderBottom: '1px solid var(--line)' },
  lineTop: { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' },
  lineName: { fontWeight: 700, fontSize: 15 },
  lineTotal: { fontSize: 16, whiteSpace: 'nowrap' },
  lineBottom: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  basket: { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', padding: '4px 12px', overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse' },
  th: { textAlign: 'left', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-soft)', padding: '10px 8px', borderBottom: '1px solid var(--line)' },
  thRight: { textAlign: 'right', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-soft)', padding: '10px 8px', borderBottom: '1px solid var(--line)' },
  td: { padding: '10px 8px', borderBottom: '1px solid var(--line)', verticalAlign: 'middle', fontWeight: 600 },
  tdRight: { padding: '10px 8px', borderBottom: '1px solid var(--line)', textAlign: 'right', verticalAlign: 'middle' },
  muted: { color: 'var(--ink-soft)', fontSize: 12.5, fontWeight: 400 },
  qty: { display: 'inline-flex', alignItems: 'center', gap: 2, background: 'var(--panel-soft)', border: '1px solid var(--line)', borderRadius: 12, padding: 2 },
  qtyBtn: { minHeight: 34, minWidth: 34, padding: 0, fontSize: 18, lineHeight: 1, border: 'none', boxShadow: 'none', background: 'transparent', borderRadius: 10 },
  qtyNum: { minWidth: 28, textAlign: 'center', fontWeight: 700, whiteSpace: 'nowrap' },
  remove: { minHeight: 34, minWidth: 34, padding: 0, fontSize: 18, lineHeight: 1, border: 'none', boxShadow: 'none', background: 'none', color: 'var(--ink-soft)' },
  moreBackdrop: {
    position: 'fixed', inset: 0, background: 'rgba(16, 24, 14, 0.4)',
    display: 'flex', alignItems: 'flex-end', justifyContent: 'center'
  },
  moreSheet: {
    background: 'var(--panel)', boxShadow: 'var(--shadow-lift)',
    padding: 14, width: 400, maxWidth: '100%', display: 'grid', gap: 4, alignContent: 'start',
    overflowY: 'auto', overscrollBehavior: 'contain'
  },
  // A phone or tablet: a card that floats just above the bottom bar (25 Nov, owner's screenshot: it slid in over
  // the bar, Home and More poking out either side, its last choice pressed against the screen's edge).
  moreBackdropPhone: { padding: '0 12px calc(84px + env(safe-area-inset-bottom, 0px))' },
  moreSheetPhone: { borderRadius: 20, maxHeight: 'calc(100dvh - 170px)' },
  // A computer: a menu just above the More button, bottom right.
  moreBackdropDesk: { alignItems: 'flex-end', justifyContent: 'flex-end', padding: '0 20px 92px', background: 'rgba(16, 24, 14, 0.18)' },
  moreSheetDesk: { borderRadius: 16, maxHeight: 'calc(100vh - 120px)', width: 360 },
  moreHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px 6px', fontSize: 15 },
  moreClose: { minHeight: 34, minWidth: 34, padding: 0, fontSize: 20, lineHeight: 1, border: 'none', boxShadow: 'none', background: 'none', color: 'var(--ink-soft)' },
  moreGroup: { fontSize: 11.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--ink-soft)', padding: '10px 6px 2px' },
  moreItem: { display: 'grid', gap: 2, textAlign: 'left', justifyItems: 'start', padding: '10px 12px', minHeight: 52, borderRadius: 12, border: '1px solid var(--line)', boxShadow: 'none', background: 'var(--panel)', width: '100%' },
  moreItemLabel: { fontWeight: 650, fontSize: 15 },
  moreItemHint: { fontSize: 12.5, color: 'var(--ink-soft)', fontWeight: 400, lineHeight: 1.35 },
  moreItemDanger: { color: 'var(--bad)', borderColor: 'color-mix(in srgb, var(--bad) 35%, var(--line))' },
  moreDanger: { marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' },
  clearBtn: { color: 'var(--bad)' },
  priceBtn: {
    minHeight: 34, padding: '0 8px', border: '1px dashed var(--line-strong)', background: 'none', boxShadow: 'none',
    fontWeight: 500, fontSize: 'inherit'
  },
  wasPrice: { fontSize: 11, color: 'var(--ink-soft)', textDecoration: 'line-through' },
  customer: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' },
  customerChip: {
    display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 4px 4px 12px', borderRadius: 999,
    background: 'var(--brand-tint)', color: 'var(--brand-deep)'
  },
  customerName: { fontWeight: 700, fontSize: 14 },
  groupBadge: { fontSize: 11, padding: '1px 8px', minHeight: 0 },
  keysHint: { margin: '10px 2px 0', fontSize: 12, color: 'var(--ink-soft)' },
  customerFacts: { fontSize: 12, color: 'var(--ink-soft)', marginTop: 4, flexBasis: '100%' },
  customerClear: { minHeight: 30, minWidth: 30, padding: 0, borderRadius: 999, border: 'none', boxShadow: 'none', background: 'transparent', color: 'var(--brand-deep)', display: 'grid', placeItems: 'center' },
  servedBy: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ink-soft)', margin: '6px 0', whiteSpace: 'nowrap' },
  customerAdd: { minHeight: 40, padding: '0 14px', fontSize: 14, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 999, whiteSpace: 'nowrap' },
  totalLabel: { fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: '0.08em' },
  totalValue: { fontSize: 44, fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.02em' },
  complete: {
    // nowrap: "Take payment" broke over two lines on most phones (17 Nov).
    minHeight: 58, fontSize: 17, fontWeight: 800, borderRadius: 16, whiteSpace: 'nowrap', padding: '0 18px',
    background: 'var(--brand)', color: 'var(--brand-deep)', borderColor: 'var(--brand)',
    boxShadow: '0 1px 2px rgba(22,75,30,0.15), 0 10px 24px -12px rgba(110,150,20,0.8)'
  }
}

/**
 * The sale is safe on this till; the bill number comes when it is sent. POS-OFF-002, POS-SYNC-003.
 *
 * Said plainly, because the cashier has to tell the customer something: they have paid, the sale
 * is not lost, and a receipt can be sent or printed from Bills once the number exists.
 */
function SavedOnDevice({ totalPaise, waiting, onDone }) {
  return (
    <div style={so.page}>
      <div style={so.card} role="status">
        <span className="chip warn" style={{ justifySelf: 'center' }}>No connection</span>
        <h1 style={so.title}>Sale saved on this till</h1>
        <div style={so.total}>{rupees(totalPaise)}</div>
        <p style={so.text}>
          The internet is down, so the bill number comes when the sale is sent. That happens on its own
          as soon as the connection is back — nothing to do.
        </p>
        <p style={so.muted}>
          {waiting === 1 ? '1 sale is' : `${waiting} sales are`} waiting to send.
          The receipt can be printed or sent from Bills once it has its number.
        </p>
        <button style={so.btn} onClick={onDone} autoFocus>Next sale</button>
        <Link to="/sync" style={so.link}>See what is waiting</Link>
      </div>
    </div>
  )
}

const so = {
  page: { minHeight: '100%', display: 'grid', placeItems: 'center', padding: 20 },
  card: {
    width: '100%', maxWidth: 440, display: 'grid', gap: 12, textAlign: 'center', padding: '28px 24px',
    background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)'
  },
  title: { margin: 0, fontSize: 22 },
  total: { fontSize: 32, fontWeight: 800, letterSpacing: '-0.02em' },
  text: { margin: 0, color: 'var(--ink)', lineHeight: 1.5 },
  muted: { margin: 0, color: 'var(--ink-soft)', fontSize: 14, lineHeight: 1.5 },
  btn: { minHeight: 'var(--tap)', fontSize: 16, fontWeight: 700, background: 'var(--accent)', color: '#fff', border: '1px solid var(--accent)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' },
  link: { color: 'var(--accent)', fontWeight: 600, fontSize: 14 }
}

/** One choice in More: what it is, and a line saying what it does. The name alone is what a screen reader reads. */
function OnEscape({ run }) { useEscape(run); return null }

function MoreItem({ label, hint, onClick, danger = false }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={hint} style={{ ...s.moreItem, ...(danger ? s.moreItemDanger : {}) }}>
      <span style={s.moreItemLabel}>{label}</span>
      <span style={s.moreItemHint} aria-hidden="true">{hint}</span>
    </button>
  )
}
