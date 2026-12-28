import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { useHint } from '../lib/hints.js'
import { detailsLine, detailsTitle } from '../lib/details.js'
import { GST_HOW } from '../lib/gst.js'
import { useOutletContext, useLocation, useNavigate, Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { completeSale, parkBill, messageFor, rupees, loadTillStaff } from '../lib/api.js'
import { isTouchFirst } from '../lib/useMedia.js'
import { useBasketQuote, useCustomerWallet } from '../lib/useTillOffers.js'
import { useItemSearch } from '../lib/useItemSearch.js'
import { nothingMatches, useSuggestKeys, SUGGEST_MAX } from '../lib/suggest.js'
import { basketTotals, estimatedTaxablePaise, unitPrice, saveDraft, loadDraft, clearDraft, newOnceKey } from '../lib/basket.js'
import { addToOutbox, isNetworkFailure, outboxItems } from '../lib/outbox.js'
import { checkIn } from '../lib/device.js'
import PaymentPanel from '../components/PaymentPanel.jsx'
import Receipt from '../components/Receipt.jsx'
import VariantSheet from '../components/VariantSheet.jsx'
import Thumb from '../components/Thumb.jsx'
import { variantWords } from '../lib/variantWords.js'
import LengthSheet from '../components/LengthSheet.jsx'
import { isMeasured, qtyText, perUnitPaise } from '../lib/units.js'
import ShiftBar from '../components/ShiftBar.jsx'
import TillBasket from '../components/TillBasket.jsx'
import TillTotal from '../components/TillTotal.jsx'
import TillMore from '../components/TillMore.jsx'
import TillWho from '../components/TillWho.jsx'
import { Search, ScanBarcode, Camera, Percent, PauseCircle } from 'lucide-react'
import Kbd from '../components/Kbd.jsx'
// Loaded only when the camera is opened: the barcode reader is large, and the sell screen's own
// load is on the path of every sale.
const CameraScan = lazy(() => import('../components/CameraScan.jsx'))
import CustomerSheet from '../components/CustomerSheet.jsx'
import { LARGE_B2C_PAISE } from '../lib/gst.js'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import KeepSheet from '../components/KeepSheet.jsx'
import HeldSheet from '../components/HeldSheet.jsx'
import { askText, tellUser } from '../components/Ask.jsx'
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
/** The Sell screen of a shop with no items yet: what to do first, for whoever is looking at it. */
function NothingToSell({ shop }) {
  const owner = (shop?.permissions ?? []).includes('settings:manage')
  const elsewhere = shop?.boutiqueRun ? 'the Boutique app' : shop?.inventoryConnected ? 'Inventory' : null
  return (
    <>
      <b style={{ fontSize: 16 }}>Nothing to sell yet.</b>
      <span style={s.muted}>
        {elsewhere ? `This shop's items come from ${elsewhere}. None are on this till yet.`
          : owner ? 'Add your first item, or bring in your list from Excel.'
          : 'The owner adds the items under More, then Items.'}
      </span>
      {owner && !elsewhere && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 }}>
          <Link to="/items" state={{ add: true }} className="btn-like" style={s.firstItem}>Add an item</Link>
          <Link to="/connections" className="btn-like">Import from Excel</Link>
        </div>
      )}
    </>
  )
}

export default function Till() {
  // Read once, lazily. Passing loadDraft itself rather than calling it keeps localStorage out of
  // every render.
  const [draft] = useState(loadDraft)
  const queryClient = useQueryClient()
  const [lines, setLines] = useState(draft.lines)
  const [onceKey, setOnceKey] = useState(draft.onceKey)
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
  const [couponCode, setCouponCode] = useState(draft.couponCode ?? '')
  const [showEstimate, setShowEstimate] = useState(false)
  const [sellingVoucher, setSellingVoucher] = useState(false)
  const searchBox = useRef(null)

  // The shell already loads these and shows connection state in the header; asking again here
  // would be a second round trip for the same answer on the screen that can least afford one.
  const { device, shop } = useOutletContext() ?? {}
  const stacked = isTouchFirst(device)

  // Inventory's offers for this basket and the customer's wallet: lib/useTillOffers.js.
  const [quote, setQuote] = useBasketQuote({ lines, customer, couponCode, connected: !!shop?.inventoryConnected })
  const offers = quote?.byCode ?? null
  const totals = basketTotals(lines, billDiscountPaise, offers)
  // 20 Dec: a code that does not work is a pop-up, once per code and reason -- not grey text under the total.
  const toldCoupon = useRef('')
  useEffect(() => {
    const c = quote?.coupon
    if (!c || c.accepted) { if (!couponCode) toldCoupon.current = ''; return }
    const key = `${c.code}|${c.reason ?? ''}`
    if (toldCoupon.current === key) return
    toldCoupon.current = key
    tellUser(c.reason ?? `Code ${c.code} is not accepted.`).then(() => refocus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.coupon, couponCode])
  /*
   * RULE 46: a tax invoice of Rs 50,000 or more (before GST) to a customer without a GSTIN names them
   * and gives their address. Asked for here, before payment; never a reason to stop the sale.
   */
  const shopTaxInvoices = !!shop?.shop?.gstin && !['COMPOSITION', 'UNREGISTERED'].includes(shop?.shop?.gstRegistration)
  const needsBuyer = shopTaxInvoices && !customer?.gstin
    && estimatedTaxablePaise(lines, offers, totals.totalPaise) >= LARGE_B2C_PAISE
    && !(customer?.name && customer?.address)


  const askingMoney = paying || keeping?.step === 'payment'
  const { groups, walletProps } = useCustomerWallet({ askingMoney, customer, connected: !!shop?.inventoryConnected, totalPaise: totals.totalPaise })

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
        unit: item.unit ?? null,
        // A readymade garment (16 Dec): its GST goes by the price of one piece, so a discount can change it.
        taxSlabbed: item.taxSlabbed === true, taxLowRate: item.taxLowRate ?? null, taxHighRate: item.taxHighRate ?? null, taxThresholdPaise: item.taxThresholdPaise ?? null
      }]
    })
    // The box is cleared if it still holds what was looked up (see useItemSearch's afterAdd).
    search.afterAdd(searched)
    refocus()
  }

  // POS-SELL-004. Only offered where there is a camera to open.
  const [scanning, setScanning] = useState(false)
  const canCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

  // The item box: typing, matches, scans (lib/useItemSearch.js).
  const tr = useHint()
  const search = useItemSearch({ onFound: addItem, onMiss: refocusSelected, paused: !!(paying || receipt || keeping) })
  const { query, setQuery, results, setResults, noMatch, busy, find } = search

  /*
   * Scanned on another screen (8 Dec, lib/useScanAnywhere.js): the code arrives with the move here and goes in
   * exactly as a scan into the box would. Taken off the history at once, so Back or a reload never adds it twice;
   * the ref keeps React's double run in development from doing the same.
   */
  const scannedIn = useRef(null)
  useEffect(() => {
    const code = location.state?.scan
    if (!code || scannedIn.current === location.key) return
    scannedIn.current = location.key
    navigate('/sell', { replace: true, state: null })
    // In the box first, as a scan there would be: found, it clears; not found, it stays selected to read or retype.
    setQuery(code)
    find(null, code)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])

  // At most 8 under the box; arrow keys move through them, Enter picks, Escape closes (lib/suggest.js).
  const shown = results.slice(0, SUGGEST_MAX)
  const suggestKeys = useSuggestKeys(shown.length, i => chooseItem(shown[i]), () => setResults([]))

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
      // Clothes on the bill (16 Dec): the money off can move a piece from 18% to 5% GST. Said where it happens.
      // Only for a shop that charges GST (20 Dec: a shop with no GST was told about 5% and 18%).
      ...(shopTaxInvoices && lines.some(l => l.taxSlabbed) ? { hint: tr(GST_HOW) } : {}),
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
   *
   * F10 (8 Dec): bring back a parked bill. Other tills keep "hold" and "recall" on neighbouring keys, and F10 was
   * the free one next to F9 park. Every key is also printed on its button, where there is a keyboard.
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
      F9: has && (() => parkCurrent()),
      F10: () => setShowHeld(true)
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
  // A key pressed on another screen (lib/useTillKeys.js): do it here once the bill is back. F2 on an empty bill
  // just opens Sell, which is what a cashier pressing it on Home wants.
  const keyedIn = useRef(null)
  useEffect(() => {
    const key = location.state?.key
    if (!key || keyedIn.current === location.key) return
    keyedIn.current = location.key
    // Not cancelled when the address is tidied just below: that re-runs this effect, and the key would be lost.
    setTimeout(() => keys.current?.({ key, preventDefault() {} }), 60)
    navigate('/sell', { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state])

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
      <main style={{ ...s.body, ...(stacked ? s.bodyStacked : s.bodySplit) }} className={stacked ? undefined : 'till-split'}>
        <section style={s.left}>
          <ShiftBar counter={shop?.counters?.[0]} />
          <form onSubmit={find} style={s.searchWrap}>
            <Search size={20} style={s.searchIcon} aria-hidden="true" />
            <input
              ref={searchBox}
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={suggestKeys.onKeyDown}
              role="combobox"
              aria-expanded={shown.length > 0}
              aria-controls="item-matches"
              aria-activedescendant={suggestKeys.active >= 0 ? `item-match-${suggestKeys.active}` : undefined}
              placeholder="Scan a barcode, or type a code or name"
              aria-label="Find an item"
              className="wide-input"
              style={{ ...s.search, paddingRight: (canCamera ? 60 : 14) + (stacked ? 0 : 34) }}
              aria-keyshortcuts="F3"
            />
            {!stacked && <span style={{ ...s.searchKey, right: canCamera ? 62 : 14 }}><Kbd>F3</Kbd></span>}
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

          {noMatch && results.length === 0 && query.trim() === noMatch && (
            <p style={s.noMatch} role="status">{nothingMatches(noMatch)}</p>
          )}
          {shown.length > 0 && (
            <ul style={s.results} className="card-list" aria-label="Matches" id="item-matches" role="listbox">
              {shown.map((item, index) => (
                <li key={item.id} id={`item-match-${index}`} role="option" aria-selected={suggestKeys.active === index}>
                  <button style={{ ...s.result, ...(suggestKeys.active === index ? s.resultActive : null) }} onClick={() => chooseItem(item)} onMouseEnter={() => suggestKeys.setActive(index)}>
                    {item.imageUrl
                      ? <Thumb src={item.imageUrl} style={s.thumb} />
                      : <span style={{ ...s.thumb, ...s.noImage }} aria-hidden="true" />}
                    <span style={s.resultText}>
                      <span>{item.name}</span>
                      <span style={s.muted}>
                        {item.priceFromPaise
                          ? variantWords(item)
                          : [item.colour, item.size, item.code,
                            // 28 Dec: the old sticker's SKU, when that is what matched -- so two pieces offered for one scan
                            // can be told apart by the code on the sticker in the cashier's hand.
                            item.sku && query.trim() && item.sku.toLowerCase().includes(query.trim().toLowerCase()) ? `SKU ${item.sku}` : null
                          ].filter(Boolean).join(' · ')}
                      </span>
                      {item.details?.length > 0 && (
                        <span style={s.details} title={detailsTitle(item.details)} data-details>{detailsLine(item.details, query)}</span>
                      )}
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
              {results.length > SUGGEST_MAX && (
                <li style={s.moreMatches}>{results.length - SUGGEST_MAX} more match. Type more of the name or code to narrow it.</li>
              )}
            </ul>
          )}

          {lines.length === 0 && results.length === 0 && (
            <div style={s.empty}>
              <span style={s.emptyIcon}><ScanBarcode size={30} aria-hidden="true" /></span>
              {/* A new shop has nothing to scan (21 Dec, standalone run: the owner landed here with no word of what to do first). */}
              {search.itemCount === 0 ? <NothingToSell shop={shop} /> : (
                <>
                  <b style={{ fontSize: 16 }}>Scan an item to start.</b>
                  <span style={s.muted}>Or type a name or code in the box above.</span>
                </>
              )}
            </div>
          )}

          <TillBasket lines={lines} stacked={stacked} offers={offers} setQty={setQty} overridePrice={overridePrice} s={s} />
        </section>

        <aside style={{ ...s.right, ...(stacked ? s.rightStacked : s.rightSplit) }} className={stacked ? 'till-checkout' : undefined}>
          {/* On a phone (17 Nov) the panel is a grid: who on top, the total beside the buttons below.
              'contents' lets this wrapper's parts take their own places in that grid. */}
          <div style={stacked ? { display: 'contents' } : undefined}>
            <TillWho s={s} stacked={stacked} customer={customer} setCustomer={setCustomer} groups={groups}
              askCustomer={() => setAskingCustomer(true)} tillStaff={tillStaff} salesperson={salesperson}
              setSalesperson={setSalesperson} needsBuyer={needsBuyer} />
            <TillTotal totals={totals} quote={quote} lines={lines} stacked={stacked} s={s} />
          </div>

          <div style={stacked ? s.actsStacked : s.acts} className={stacked ? 'till-actions' : undefined}>
            {/*
              * ONE primary action. At the counter (8 Dec, owner) the two things done most often beside it --
              * a discount and parking the bill -- sit in a quiet row above it with their keys; everything else
              * stays behind More. On a tablet the bar under the bill keeps just More and Take payment.
              */}
            {stacked
              ? <button onClick={() => setShowMore(true)} style={s.moreBtn}>More</button>
              : (
                <div style={s.actRow}>
                  <button style={s.actBtn} onClick={askDiscount} disabled={lines.length === 0 || busy} aria-keyshortcuts="F8">
                    <Percent size={15} aria-hidden="true" className="act-icon" />Discount<Kbd>F8</Kbd>
                  </button>
                  <button style={s.actBtn} onClick={parkCurrent} disabled={lines.length === 0 || busy} aria-keyshortcuts="F9">
                    <PauseCircle size={15} aria-hidden="true" className="act-icon" />Park<Kbd>F9</Kbd>
                  </button>
                  <button style={{ ...s.actBtn, padding: '0 14px' }} onClick={() => setShowMore(true)}>More</button>
                </div>
              )}
            <button
              style={s.complete}
              disabled={lines.length === 0 || busy}
              onClick={() => setPaying(true)}
              aria-keyshortcuts="F2"
            >
              Take payment
              {!stacked && <Kbd tone="on-lime">F2</Kbd>}
            </button>
          </div>
        </aside>
      </main>

      {paying && (
        <PaymentPanel
          totalPaise={totals.totalPaise}
          enabledMethods={shop?.shop?.enabledPaymentMethods}
          subtitle={[customer && (customer.name || customer.phoneDisplay), billCount(lines)].filter(Boolean).join(' · ')}
          {...walletProps}
          upiQr={!!(shop?.inventoryConnected && shop?.shop?.upiQrEnabled)}
          upi={{ upiId: shop?.shop?.upiId, name: shop?.shop?.shopName, note: 'Bill at the counter' }}
          vouchers={!!shop?.inventoryConnected && navigator.onLine}
          onCancel={() => { setPaying(false); refocus() }}
          onConfirm={takePayment}
        />
      )}

      {showMore && (
        <TillMore s={s} stacked={stacked} lines={lines} totals={totals} shop={shop} couponCode={couponCode}
          close={() => setShowMore(false)}
          act={{
            refocus, discount: askDiscount, coupon: askCoupon, keep: startKeeping, credit: startCredit,
            estimate: () => setShowEstimate(true), park: parkCurrent, held: () => setShowHeld(true),
            voucher: () => setSellingVoucher(true), clear: startAgain
          }} />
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

/** "3 lines · 4 items" -- a length bought counts as one item, as on the bill. */
function billCount(lines) {
  const items = lines.reduce((sum, l) => sum + (isMeasured(l.unit) ? 1 : l.qty), 0)
  return `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · ${items} ${items === 1 ? 'item' : 'items'}`
}

const s = {
  offer: { color: 'var(--good)', fontSize: 12, fontWeight: 600 },
  page: { height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 },
  body: { flex: 1, display: 'grid', minHeight: 0 },
  // Counter: basket and totals side by side, total always in view.
  bodySplit: { gridTemplateColumns: 'minmax(0, 1fr) 380px' },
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
  firstItem: { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' },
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
  // The suggestion the arrow keys are on: Enter picks it.
  resultActive: { background: 'var(--brand-tint)', boxShadow: 'inset 3px 0 0 var(--brand)' },
  moreMatches: { padding: '10px 0', fontSize: 14, color: 'var(--ink-soft)' },
  noMatch: { margin: '10px 2px', fontSize: 15, color: 'var(--ink-soft)' },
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
  basket: { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', padding: '0 16px 4px', overflowX: 'auto' },
  basketHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '14px 2px 8px' },
  basketTitle: { margin: 0, fontSize: 16, fontWeight: 700 },
  searchKey: { position: 'absolute', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', display: 'flex' },
  acts: { display: 'grid', gap: 10, marginTop: 'auto' },
  actsStacked: { display: 'flex', gap: 10, alignSelf: 'end' },
  actRow: { display: 'flex', gap: 8 },
  actBtn: { flex: '1 1 auto', minHeight: 44, padding: '0 10px', fontSize: 14, gap: 6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap' },
  moreBtn: { minHeight: 58, padding: '0 22px', borderRadius: 16 },
  sumRows: { display: 'grid', gap: 6, fontSize: 14 },
  sumRow: { display: 'flex', justifyContent: 'space-between', gap: 12, fontVariantNumeric: 'tabular-nums' },
  totalCard: { background: 'var(--brand-deep)', color: '#fff', borderRadius: 16, padding: '14px 18px 16px', display: 'grid', gap: 6 },
  totalCardLabel: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5, color: 'rgba(255, 255, 255, 0.75)' },
  totalCardValue: { fontSize: 42, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.05, overflowWrap: 'anywhere' },
  totalSmall: { fontSize: 12.5, color: 'var(--ink-soft)' },
  customerCard: { display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 10px 12px 14px', border: '1px solid var(--line)', borderRadius: 14, width: '100%', background: 'var(--panel)' },
  avatar: { flex: 'none', display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: 999, background: 'var(--brand-tint-strong)', color: 'var(--brand-deep)', fontWeight: 800 },
  customerAddWide: { width: '100%', justifyContent: 'center', borderRadius: 14, minHeight: 46 },
  table: { width: '100%', borderCollapse: 'collapse' },
  th: { textAlign: 'left', fontSize: 12.5, fontWeight: 600, color: 'var(--ink-soft)', padding: '8px', borderBottom: '1px solid var(--line)' },
  thRight: { textAlign: 'right', fontSize: 12.5, fontWeight: 600, color: 'var(--ink-soft)', padding: '8px', borderBottom: '1px solid var(--line)' },
  td: { padding: '10px 8px', borderBottom: '1px solid var(--line)', verticalAlign: 'middle', fontWeight: 600 },
  tdRight: { padding: '10px 8px', borderBottom: '1px solid var(--line)', textAlign: 'right', verticalAlign: 'middle' },
  muted: { color: 'var(--ink-soft)', fontSize: 12.5, fontWeight: 400 },
  // What the fabric is (16 Dec): one line, cut with an ellipsis, so a long list never makes a row tall.
  details: { color: 'var(--ink-soft)', fontSize: 12, fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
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
  customer: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  customerChip: {
    display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 4px 4px 12px', borderRadius: 999,
    background: 'var(--brand-tint)', color: 'var(--brand-deep)'
  },
  customerName: { fontWeight: 700, fontSize: 14 },
  groupBadge: { fontSize: 11, padding: '1px 8px', minHeight: 0 },
  keysHint: { margin: '10px 2px 0', fontSize: 12, color: 'var(--ink-soft)' },
  customerFacts: { fontSize: 12, color: 'var(--ink-soft)', marginTop: 4, flexBasis: '100%' },
  customerClear: { minHeight: 30, minWidth: 30, padding: 0, borderRadius: 999, border: 'none', boxShadow: 'none', background: 'transparent', color: 'var(--brand-deep)', display: 'grid', placeItems: 'center' },
  servedBy: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)', margin: '0 0 14px', whiteSpace: 'nowrap' },
  customerAdd: { minHeight: 40, padding: '0 14px', fontSize: 14, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 999, whiteSpace: 'nowrap' },
  totalLabel: { fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: '0.08em' },
  totalValue: { fontSize: 44, fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.02em' },
  complete: {
    // nowrap: "Take payment" broke over two lines on most phones (17 Nov).
    minHeight: 58, fontSize: 18, fontWeight: 800, borderRadius: 16, whiteSpace: 'nowrap', padding: '0 22px', gap: 10,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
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

