import { HEADING, COMPOSITION_DECLARATION, kindOf, stateOf } from '../lib/gst.js'
import { useHint } from '../lib/hints.js'
import { GST_HOW } from '../lib/gst.js'
import { usePageFit } from '../lib/printPage.js'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import toast from 'react-hot-toast'
import QRCode from 'qrcode'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileDown, MessageCircle, Printer } from 'lucide-react'
import { DocPage, DocHeader, TotalCard, Card, ItemsTable, MoneyRows, MoneyLine } from './DocView.jsx'
import { api, rupees, inr, markPrinted, messageFor, sendReceiptWhatsApp } from '../lib/api.js'
import { newOnceKey } from '../lib/basket.js'
import { qtyText, perUnitPaise, unitOfLine } from '../lib/units.js'
import { waLink, whatsappDropped, droppedSentence } from '../lib/whatsapp.js'
import { checkIn, paperWidthMm, autoPrint } from '../lib/device.js'
import Kbd from './Kbd.jsx'

const API_BASE = import.meta.env.VITE_API_BASE || '/api/v1'

/**
 * The bill's PDF, fetched WITH the person's sign-in and then opened. A plain link opened in a new
 * tab carries no sign-in, so on a till that requires one it would be refused -- found while getting
 * ready for sphl, where it would have been the first thing to break. The tab is opened before the
 * wait so a popup blocker lets it through.
 */
async function openPdf(e, saleId) {
  e.preventDefault()
  const tab = window.open('', '_blank')
  try {
    const res = await api.get(`/bills/${saleId}/receipt.pdf`, { responseType: 'blob', timeout: 30_000 })
    const url = URL.createObjectURL(res.data)
    if (tab) tab.location.href = url
    else window.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (err) {
    tab?.close()
    toast.error(messageFor(err))
  }
}

/**
 * The 80 mm receipt, printed from the browser.
 *
 * No thermal driver, by decision: a shop prints from Chrome to whatever printer it has, and the
 * same bill is a PDF through the browser's own "save as PDF". That decision is settled and carried
 * over from the counter sale that ran inside Inventory.
 *
 * The print CSS is the whole trick. @page sets the paper to 80 mm with no margin, and everything
 * that is not the bill is hidden -- so what comes out of the printer is the receipt alone, at the
 * right width, with no browser headers and no screen furniture.
 *
 * WHAT IT CARRIES, because a GST invoice is not optional: shop name and GSTIN, invoice number, date
 * and time, the cashier, each line with its HSN, the CGST/SGST split, the round-off, the total, how
 * it was paid, and what they saved.
 *
 * ONE COMPONENT, TWO PLACES. This is both the screen after a sale and the bill opened from history
 * (WF-SUCCESS-01 and WF-SALE-02). Deliberately not two components: two renderings of one bill is
 * how a reprint stops matching the original, and the original is the one the customer is holding.
 * `onDone` is what differs -- present after a sale (Next sale), absent from history.
 *
 * DUPLICATES ARE MARKED. POS-RCPT-004. Copy 1 is the original; every copy after it prints
 * DUPLICATE across the top. Two identical-looking copies of one invoice is how the same saree gets
 * returned twice, and how a shop loses track of which one the accountant has.
 */
/**
 * `publicView`: the customer's own digital receipt (/r/:token). No print counting, no sending -- it
 * is their copy, opened from the QR on the paper. `pdfHref` is where its PDF comes from.
 */
export default function Receipt({ sale, onDone, publicView = false, pdfHref, crumb, chips, below, lead }) {
  usePageFit('.receipt')
  // Which copy is in the printer's hand right now. Null until Print is pressed.
  const [copyNumber, setCopyNumber] = useState(null)
  const [printing, setPrinting] = useState(false)

  // Enter starts the next sale. A cashier's hand is already on the keyboard and the next customer
  // is already at the counter. Only after a sale -- from history there is no next sale to start.
  useEffect(() => {
    if (!onDone) return
    const onKey = (event) => {
      if (event.key === 'Enter') { event.preventDefault(); onDone() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDone])

  /**
   * Count the copy, then print.
   *
   * Counted on the way IN rather than after, because the browser gives no reliable signal that a
   * page actually reached paper. That over-counts when someone cancels the dialog, which is the
   * safe direction: a copy wrongly marked duplicate costs nothing, an unmarked duplicate in
   * circulation costs a saree.
   *
   * A failure to count does NOT block the print. A shop with a customer waiting needs the paper
   * more than we need the tally.
   */
  const queryClient = useQueryClient()
  const [sending, setSending] = useState(false)
  const [qr, setQr] = useState(null)

  // The QR the paper carries: this bill's own address. POS-RCPT-009.
  useEffect(() => {
    let live = true
    if (sale.receiptUrl) {
      QRCode.toDataURL(sale.receiptUrl, { margin: 0, width: 220, errorCorrectionLevel: 'M' })
        .then(url => { if (live) setQr(url) })
        .catch(() => setQr(null))
    }
    return () => { live = false }
  }, [sale.receiptUrl])

  /**
   * POS-RCPT-006. One press, one message, to the bill's own customer -- the server decides who.
   * A failure is said plainly and changes nothing on the bill.
   */
  async function sendWhatsApp() {
    if (sending) return
    setSending(true)
    try {
      const { send } = await sendReceiptWhatsApp(sale.id, newOnceKey())
      toast.success(`Sent to ${send.to} on WhatsApp.`)
    } catch (error) {
      toast.error(messageFor(error))
    } finally {
      setSending(false)
      queryClient.invalidateQueries({ queryKey: ['sends', sale.id] })
    }
  }

  async function print() {
    if (publicView) { window.print(); return }
    if (printing) return
    setPrinting(true)
    try {
      const { copyNumber: n } = await markPrinted(sale.id)
      setCopyNumber(n)
      // POS-DEV-002: the device knows when it last printed.
      checkIn({ printed: true })
      // Let the banner render before the print dialog freezes the page.
      await new Promise(resolve => setTimeout(resolve, 60))
    } catch (error) {
      toast.error(messageFor(error))
    } finally {
      setPrinting(false)
      window.print()
    }
  }

  /*
   * Ctrl+P (8 Dec) goes through Print, not past it. The browser's own Ctrl+P printed the page without counting
   * the copy, so a second paper came out looking like an original -- the very thing DUPLICATE is there to stop.
   */
  const printNow = useRef(print)
  printNow.current = print
  useEffect(() => {
    if (publicView) return
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        printNow.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [publicView])

  /*
   * PRINTED BY ITSELF (16 Dec, owner: "when a printer is connected it should print automatically"). On a till a
   * manager set to print each bill (Devices), the original goes to the printer the moment the sale is completed --
   * through Print, so it is copy 1 and every later paper says DUPLICATE. Only on the screen right after a sale (onDone),
   * only a bill never printed, and once: opening it again from Bills never prints it again.
   */
  const autoPrinted = useRef(null)
  useEffect(() => {
    if (publicView || !onDone || autoPrinted.current === sale.id || !autoPrint() || (sale.printCount ?? 0) > 0) return
    // A moment for the bill to draw, so what reaches the printer is the finished receipt. Marked only as it prints: a
    // timer called off (the screen drawn twice) must leave the next one free to print it.
    const t = setTimeout(() => {
      if (autoPrinted.current === sale.id) return
      autoPrinted.current = sale.id
      printNow.current()
    }, 300)
    return () => clearTimeout(t)
    // Once per bill: the screen draws again right after a sale (a new onDone each time), and that must not call it off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale.id])

  // Before the first press, fall back to what the bill already knows: opening a bill that has been
  // printed twice should not look like a fresh original.
  const isDuplicate = (copyNumber ?? (sale.printCount ?? 0) + 1) > 1
  const shownCopy = copyNumber ?? (sale.printCount ?? 0) + 1

  const shop = sale.shop ?? {}
  /*
   * Null outside a route (the public receipt renders on its own), so read it defensively. A till
   * that cannot send for itself offers Share instead -- see the toolbar below.
   */
  const outlet = useOutletContext() ?? {}
  const whatsappReady = outlet?.shop?.whatsappReady === true

  /*
   * SENT BY ITSELF (20 Dec, owner: every message goes by itself, with a setting to turn it off -- Settings, WhatsApp).
   * Only on the screen right after a sale (onDone), only when the shop's own number is linked, the bill has a customer
   * with a phone, and the shop has not turned it off. Once per bill: the once-key is the bill's own, so a screen drawn
   * twice, or a reload, makes the server replay the one message rather than send another. A failure is one line and
   * leaves the bill as it was; the Send button is still there.
   */
  const autoSent = useRef(null)
  const wantAuto = !publicView && !!onDone && whatsappReady && outlet?.shop?.shop?.autoSendBill !== false && !!sale.customer?.phone
  // 22 Dec: the number dropped, so it could not go by itself -- said once per bill, as a pop-up (owner: warnings are pop-ups).
  const dropped = !publicView && !!onDone && !whatsappReady && !!sale.customer?.phone ? whatsappDropped(outlet?.shop) : null
  const toldDropped = useRef(null)
  useEffect(() => {
    if (!dropped || toldDropped.current === sale.id) return
    toldDropped.current = sale.id
    toast.error(droppedSentence(dropped), { duration: 9000 })
  }, [dropped, sale.id])
  useEffect(() => {
    if (!wantAuto || autoSent.current === sale.id) return
    autoSent.current = sale.id
    sendReceiptWhatsApp(sale.id, `auto-bill-${sale.id}`)
      .then(({ send }) => toast.success(`Sent to ${send.to} on WhatsApp.`))
      .catch(error => toast.error(`The bill was not sent on WhatsApp: ${messageFor(error)}`))
      .finally(() => queryClient.invalidateQueries({ queryKey: ['sends', sale.id] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantAuto, sale.id])
  /*
   * wa.me wants digits with the country code and no plus. The bill's own web address goes in the
   * message so the customer gets the real document, not a screenshot of one -- the same link the
   * QR on the paper carries.
   */
  const shareHref = (() => {
    // The same words as the message the shop's linked WhatsApp sends (2 Dec): the link opens the invoice.
    return waLink(sale.customer?.phone, [
      shop.shopName ? `*${shop.shopName}*` : null,
      `Invoice ${sale.invoiceNo}`,
      `Amount: ${inr(sale.totalPaise)}`,
      // Money still owed: what was paid and what is left, as the shop's WhatsApp says it (3 Dec).
      sale.owedPaise > 0 ? `Paid: ${inr(sale.totalPaise - sale.owedPaise)}` : null,
      sale.owedPaise > 0 ? `Balance due: ${inr(sale.owedPaise)}` : null,
      '',
      sale.receiptUrl ? `See your invoice: ${sale.receiptUrl}` : null,
      '',
      'Thank you for shopping with us.'
    ].filter(l => l !== null).join('\n'))
  })()

  const kind = kindOf(sale)
  const change = sale.payments.reduce((n, p) => n + (p.changePaise ?? 0), 0)
  const copyNote = (sale.printCount ?? 0) > 0 ? `Next print is copy ${(sale.printCount ?? 0) + 1}, marked duplicate` : 'Not printed yet'

  const tools = (
    <>
      <button onClick={print} disabled={printing} aria-keyshortcuts={publicView ? undefined : 'Control+P'}>
        <Printer size={17} aria-hidden="true" />
        {printing ? 'Preparing…' : publicView ? 'Print' : (sale.printCount ?? 0) > 0 ? 'Print again' : 'Print'}
        {!publicView && !printing && <Kbd>Ctrl+P</Kbd>}
      </button>
      <a href={pdfHref ?? `${API_BASE}/bills/${sale.id}/receipt.pdf`} target="_blank" rel="noreferrer" className="btn-like"
        onClick={pdfHref ? undefined : (e) => openPdf(e, sale.id)}>
        <FileDown size={17} aria-hidden="true" /> PDF
      </a>
      {/*
        * Two different things, and only ever one of them on screen.
        *
        * WhatsApp: the till sends it itself, from the shop's own linked number, and the bill
        * keeps the delivered tick. It needs the WhatsApp service set up AND the shop's number
        * linked -- and today a number can only be linked in Inventory, so a shop that does not
        * use Inventory can never have this.
        *
        * Share: opens the cashier's own WhatsApp with the message ready. Nothing to set up, no
        * daily cap, no linked number to get banned, and it works for every shop on its first
        * day. The service's own module guide names this as the fallback when a shop is not
        * linked, and for a standalone till it is not a fallback, it is the whole feature.
        */}
      {!publicView && sale.customer && (whatsappReady
        ? (
          <button onClick={sendWhatsApp} disabled={sending}>
            <MessageCircle size={17} aria-hidden="true" />
            {sending ? 'Sending…' : 'WhatsApp'}
          </button>
        )
        : shareHref && (
          <a href={shareHref} target="_blank" rel="noreferrer" className="btn-like">
            <MessageCircle size={17} aria-hidden="true" /> Share
          </a>
        )
      )}
      {onDone && <button className="dv-next" onClick={onDone} aria-keyshortcuts="Enter">Next sale<Kbd tone="on-dark">Enter</Kbd></button>}
    </>
  )

  const customerName = sale.customer && (sale.customer.name || sale.customer.phoneMasked)
  const facts = [
    { label: 'Date', value: new Date(sale.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) },
    sale.cashier?.name && { label: 'Cashier', value: sale.cashier.name },
    sale.salespersonName && { label: 'Served by', value: sale.salespersonName },
    sale.counter?.name && { label: 'Counter', value: sale.counter.name },
    customerName && { label: 'Customer', value: !publicView && sale.customer.id ? <Link to={`/customers/${sale.customer.id}`}>{customerName}</Link> : customerName },
    sale.buyerName && { label: 'Bill to', value: sale.buyerName },
    !publicView && (sale.printCount ?? 0) > 0 && { label: 'Printed', value: `${sale.printCount} ${sale.printCount === 1 ? 'time' : 'times'}` }
  ]

  return (
    <>
      <style>{printCss()}</style>
      <DocPage
        crumb={crumb}
        header={
          <DocHeader
            kind={onDone ? <span className="dv-saved"><CheckCircle2 size={16} aria-hidden="true" /> Bill saved</span> : KIND_NAME[kind]}
            number={sale.invoiceNo}
            chips={chips}
            facts={facts}
            tools={tools}
          />
        }
        total={<BillTotal sale={sale} change={onDone ? change : 0} />}
        paperNote={publicView ? null : copyNote}
        paper={
          <div style={s.sheet} className="receipt">
            {isDuplicate && (
              <div style={s.duplicate}>
                DUPLICATE &middot; COPY {shownCopy}
              </div>
            )}
            <SheetHead sale={sale} shop={shop} />

            <Rule />

            <SheetLines sale={sale} />

            <Rule />

            <SheetTotals sale={sale} />

            <SheetStanding sale={sale} />

            <SheetFoot sale={sale} shop={shop} qr={qr} />
          </div>
        }
      >
        {/* `lead`: a screen's own card before the bill -- the order's state and its actions (Orders). */}
        {lead && <Card title="Order">{lead}</Card>}
        <BillOnScreen sale={sale} banner={!lead} />
        {below && <Card title="History">{below}</Card>}
      </DocPage>
    </>
  )
}

const KIND_NAME = { TAX_INVOICE: 'Tax invoice', BILL_OF_SUPPLY: 'Bill of supply', RECEIPT: 'Receipt' }

/**
 * The total, and what it means now. Never "paid" for money that did not come: a balance written off is said as
 * written off (7 Dec, check-write-off-ui -- the first version called it paid in full). A kept order says where it
 * stands as its printout does (keptHeading); a counter bill says paid, still due, or being checked.
 */
function BillTotal({ sale, change }) {
  const writtenOff = sale.payments.filter(p => p.status === 'WRITTEN_OFF').reduce((n, p) => n + p.amountPaise, 0)
  const checking = sale.payments.some(p => p.status === 'NEEDS_CHECKING')
  let note = 'Paid in full'
  let tone = 'good'
  if (sale.owedPaise > 0) { note = `${rupees(sale.owedPaise)} still due`; tone = 'warn' }
  else if (writtenOff > 0) { note = `${rupees(writtenOff)} written off`; tone = 'bad' }
  else if (checking) { note = 'Payment being checked'; tone = 'warn' }
  if (sale.kind === 'KEPT') {
    if (sale.handoverDuePaise) {
      // A credit sale: the goods went home, the money follows.
      if (!sale.owedPaise && !writtenOff && !checking) note = 'Credit paid in full'
      else if (sale.owedPaise > 0) note = `${rupees(sale.owedPaise)} still due on credit`
    } else {
      note = `${note}, ${sale.fulfilment === 'HANDED_OVER' ? 'collected' : 'kept for collection'}`
    }
  }
  return (
    <TotalCard
      label="Bill total"
      amountPaise={sale.totalPaise}
      note={note}
      tone={tone}
      extra={change > 0 ? <span className="dv-total-extra">Give back <b>{rupees(change)}</b> change</span> : null}
    />
  )
}

/** The bill on screen: its items, the money, how it was paid, and where a kept order stands. Read from what was saved. */
function BillOnScreen({ sale, banner = true }) {
  const tr = useHint()
  const tax = kindOf(sale) === 'TAX_INVOICE'
  const offers = sale.offersPaise ?? 0
  const byHand = sale.discountPaise - offers
  const igst = sale.lines.reduce((sum, l) => sum + (l.igstPaise ?? 0), 0)
  const change = sale.payments.reduce((n, p) => n + (p.changePaise ?? 0), 0)
  const pieces = sale.lines.reduce((n, l) => n + (unitOfLine(l) ? 1 : l.qty), 0)

  const rows = sale.lines.map(line => {
    const unit = unitOfLine(line)
    return {
      key: line.id,
      name: line.description,
      sub: [
        line.hsn ? `${String(line.hsn).startsWith('99') ? 'SAC' : 'HSN'} ${line.hsn}` : null,
        tax ? `GST ${Number(line.taxRate)}%` : null
      ].filter(Boolean).map(t => <span key={t}>{t}</span>),
      off: line.discountPaise > 0 ? `${rupees(line.discountPaise)} off` : null,
      qty: unit ? qtyText(line.qty, unit) : line.qty,
      price: unit ? `${rupees(perUnitPaise(line.unitPricePaise, unit))} / ${unit.short}` : rupees(line.unitPricePaise),
      amount: rupees(line.lineTotalPaise)
    }
  })

  const money = [
    { label: 'Subtotal', value: rupees(sale.subtotalPaise) },
    offers > 0 && { label: 'Offers', value: `−${rupees(offers)}`, good: true },
    byHand > 0 && { label: discountLabel(byHand, sale.subtotalPaise - offers, offers > 0), value: `−${rupees(byHand)}`, good: true },
    sale.taxPaise > 0 && { label: 'Taxable value', value: rupees(sale.totalPaise - sale.roundOffPaise - sale.taxPaise) },
    ...(sale.taxPaise > 0 ? byRate(sale.lines).map(g => igst > 0
      ? { label: `IGST ${g.rate}%`, value: rupees(g.igst), soft: true }
      : { label: `GST ${g.rate}%`, hint: `CGST ${rupees(g.cgst)} + SGST ${rupees(g.sgst)}`, value: rupees(g.cgst + g.sgst), soft: true }) : []),
    sale.roundOffPaise !== 0 && { label: 'Round off', value: rupees(sale.roundOffPaise), soft: true },
    { label: 'Total', value: rupees(sale.totalPaise), strong: true },
    // A garment in the ₹2,625–₹2,950 band (16 Dec): why it is at 18%, and how the rate works.
    ...sale.lines.filter(l => l.taxNote).map(l => ({ label: 'GST', hint: `${l.taxNote} ${tr(GST_HOW)}`, value: '', soft: true }))
  ]

  return (
    <>
      {banner && sale.kind === 'KEPT' && (
        <div className={`dv-banner${sale.owedPaise > 0 ? ' warn' : ''}`}>
          <b>{keptHeading(sale).charAt(0) + keptHeading(sale).slice(1).toLowerCase()}</b>
          {sale.promisedAt && sale.fulfilment !== 'HANDED_OVER' && (
            <span>Collect on {new Date(sale.promisedAt).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          )}
          {sale.note && <span>{sale.note}</span>}
        </div>
      )}

      <Card title="Items" aside={`${sale.lines.length} ${sale.lines.length === 1 ? 'line' : 'lines'}, ${pieces} ${pieces === 1 ? 'piece' : 'pieces'}`}>
        <ItemsTable rows={rows} />
      </Card>

      <div className="dv-pair">
        <Card title="Money">
          <MoneyRows rows={money} />
        </Card>
        <Card title="Paid">
          <div>
            {sale.payments.map(p => (
              <MoneyLine
                key={p.id}
                method={p.method}
                label={p.status === 'WRITTEN_OFF' ? 'Written off' : (METHOD[p.method] ?? p.method)}
                note={p.status === 'NEEDS_CHECKING' ? 'Being checked' : p.status === 'VOID' ? 'Not received' : leftOnVoucher(p) ?? (p.reference ? p.reference : null)}
                noteTone={p.status === 'NEEDS_CHECKING' ? 'warn' : p.status === 'VOID' ? 'bad' : null}
                amount={rupees(p.amountPaise)}
              />
            ))}
            {sale.payments.length === 0 && <p className="dv-empty">Nothing to pay on this bill.</p>}
          </div>
          <MoneyRows rows={[
            change > 0 && { label: 'Change given', value: rupees(change), soft: true },
            sale.owedPaise > 0 && { label: 'Balance due', value: rupees(sale.owedPaise), warn: true }
          ]} />
          {(sale.savedPaise > 0 || sale.pointsEarned > 0 || sale.pointsUsed > 0) && (
            <div className="dv-badges">
              {sale.savedPaise > 0 && <span className="chip good">Saved {rupees(sale.savedPaise)}</span>}
              {sale.pointsUsed > 0 && <span className="chip">{sale.pointsUsed} points used</span>}
              {sale.pointsEarned > 0 && <span className="chip brand">{sale.pointsEarned} points earned</span>}
              {sale.pointsBalanceAfter != null && <span className="chip">{sale.pointsBalanceAfter} points now</span>}
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

/*
 * THE PAPER RECEIPT'S SECTIONS, top to bottom (lifted out of Receipt, engineering audit 7 Dec 2026; markup
 * unchanged). Each draws one part of the 80 mm sheet.
 */
/** The shop, what this document is, the bill number and date, and who it is for. */
function SheetHead({ sale, shop }) {
  return (
    <>
    <div style={s.centre}>
      {shop.logoUrl && <img src={shop.logoUrl} alt="" style={{ display: 'block', maxWidth: 160, maxHeight: 64, margin: '0 auto 6px' }} />}
      <b style={{ fontSize: 14 }}>{shop.shopName ?? 'Shop'}</b>
      {shop.address && <div style={{ whiteSpace: 'pre-line' }}>{shop.address}</div>}
      {shop.phone && <div>Ph {shop.phone}</div>}
      {/* A plain receipt is from a shop with no GST registration: there is no GSTIN to print. */}
      {shop.gstin && kindOf(sale) !== 'RECEIPT' && <div>GSTIN {shop.gstin}</div>}
    </div>

    <Rule />

    <div style={{ ...s.centre, fontWeight: 700, letterSpacing: '0.04em' }}>{HEADING[kindOf(sale)]}</div>
    <div style={s.line}><span>Bill</span><b>{sale.invoiceNo}</b></div>
    <div style={s.line}>
      <span>Date</span><span>{new Date(sale.createdAt).toLocaleString('en-IN')}</span>
    </div>
    {sale.cashier?.name && <div style={s.line}><span>Cashier</span><span>{sale.cashier.name}</span></div>}
    {sale.salespersonName && <div style={s.line}><span>Served by</span><span>{sale.salespersonName}</span></div>}
    {sale.customer && (
      <div style={s.line}>
        <span>Customer</span>
        {/* Masked: the receipt goes home with the customer and is often left on the counter. */}
        <span>{sale.customer.name ?? ''} {sale.customer.phoneMasked ?? ''}</span>
      </div>
    )}
    {/* A tax invoice to a GST-registered business: the buyer as issued (Rule 46). */}
    {(sale.buyerGstin || sale.buyerName || sale.buyerAddress) && (
      <>
        <Rule />
        <div><b>Bill to</b></div>
        {sale.buyerName && <div>{sale.buyerName}</div>}
        {sale.buyerAddress && <div style={{ whiteSpace: 'pre-line' }}>{sale.buyerAddress}</div>}
        {sale.buyerGstin
          ? <div>GSTIN {sale.buyerGstin}</div>
          : stateOf(shop.gstin) && !(sale.lines ?? []).some(l => (l.igstPaise ?? 0) > 0) && <div>State {stateOf(shop.gstin)}</div>}
      </>
    )}
    </>
  )
}

/** Each item: what it is, how many at what price, its HSN/SAC, GST rate and any money off. */
function SheetLines({ sale }) {
  return (
    <>
    {sale.lines.map(line => (
      <div key={line.id} style={{ marginBottom: 4 }}>
        <div>{line.description}</div>
        <div style={s.line}>
          <span style={s.muted}>
            {/* Each part kept whole: on 80 mm "−₹300" broke after the minus sign (live, 8 Oct). */}
            {[
              // Cloth (16 Nov): "2.25 m × ₹450 / m".
              unitOfLine(line)
                ? `${qtyText(line.qty, unitOfLine(line))} × ${rupees(perUnitPaise(line.unitPricePaise, unitOfLine(line)))} / ${unitOfLine(line).short}`
                : `${line.qty} × ${rupees(line.unitPricePaise)}`,
              // A service's code is a SAC, and every SAC starts 99 (fall & pico, 10 Oct).
              line.hsn ? `${String(line.hsn).startsWith('99') ? 'SAC' : 'HSN'} ${line.hsn}` : '',
              kindOf(sale) === 'TAX_INVOICE' ? `GST ${Number(line.taxRate)}%` : '',
              line.discountPaise > 0 ? `−${rupees(line.discountPaise)}` : ''
            ].filter(Boolean).map((part, i) => (
              <Fragment key={i}>{i ? ' · ' : ''}<span style={{ whiteSpace: 'nowrap' }}>{part}</span></Fragment>
            ))}
          </span>
          <b>{rupees(line.lineTotalPaise)}</b>
        </div>
      </div>
    ))}
    </>
  )
}

/** Subtotal, offers and discount, the tax by rate, the total, and how it was paid. */
function SheetTotals({ sale }) {
  /*
   * Summed from what was CHARGED, never worked out again here.
   *
   * The split is stored on each line for exactly this reason: the odd paisa of an odd tax has to
   * go to one side, and a receipt recomputing it would make a reprint disagree with the original
   * the day that rule changes. A GST invoice has to say the same thing in five years.
   */
  const igst = sale.lines.reduce((sum, l) => sum + (l.igstPaise ?? 0), 0)
  return (
    <>
    <div style={s.line}><span>Subtotal</span><span>{rupees(sale.subtotalPaise)}</span></div>
    {/* Offers apart from a discount by hand; the hand one as a percent of what the offers left (14 Oct). */}
    {(sale.offersPaise ?? 0) > 0 && (
      <div style={s.line}><span>Offers</span><span>−{rupees(sale.offersPaise)}</span></div>
    )}
    {sale.discountPaise - (sale.offersPaise ?? 0) > 0 && (
      <div style={s.line}>
        <span>{discountLabel(sale.discountPaise - (sale.offersPaise ?? 0), sale.subtotalPaise - (sale.offersPaise ?? 0), (sale.offersPaise ?? 0) > 0)}</span>
        <span>−{rupees(sale.discountPaise - (sale.offersPaise ?? 0))}</span>
      </div>
    )}
    {/* Rule 46: the taxable value, and each tax with its RATE -- one CGST/SGST (or IGST) pair per rate. */}
    {sale.taxPaise > 0 && (
      <>
        <div style={s.line}><span>Taxable value</span><span>{rupees(sale.totalPaise - sale.roundOffPaise - sale.taxPaise)}</span></div>
        {byRate(sale.lines).map(g => igst > 0 ? (
          <div key={g.rate} style={s.line}><span>IGST {g.rate}%</span><span>{rupees(g.igst)}</span></div>
        ) : (
          <Fragment key={g.rate}>
            <div style={s.line}><span>CGST {g.rate / 2}%</span><span>{rupees(g.cgst)}</span></div>
            <div style={s.line}><span>SGST {g.rate / 2}%</span><span>{rupees(g.sgst)}</span></div>
          </Fragment>
        ))}
      </>
    )}
    {sale.roundOffPaise !== 0 && (
      <div style={s.line}><span>Round off</span><span>{rupees(sale.roundOffPaise)}</span></div>
    )}
    {/* Why a garment is at 18% though it looks under ₹2,500 (16 Dec): the same sentence Inventory's bill prints. */}
    {sale.lines.filter(l => l.taxNote).map(l => <p key={`n-${l.id}`} className="bill-note" style={{ margin: '4px 0 0', fontSize: 10.5, lineHeight: 1.35 }}>{l.taxNote}</p>)}

    <Rule />

    <div style={{ ...s.line, fontSize: 15 }}><b>Total</b><b>{rupees(sale.totalPaise)}</b></div>

    {sale.payments.map(p => (
      <div key={p.id} style={s.line}>
        <span>
          {p.status === 'WRITTEN_OFF' ? 'Written off' : (METHOD[p.method] ?? p.method)}
          {/* A cheque names itself: the customer's copy is their proof of which cheque it was. */}
          {p.method === 'CHEQUE' && p.reference ? ` ${p.reference}` : ''}
          {/*
            * Printed on the customer's copy on purpose. If the shop is still checking whether
            * a transfer landed, the person who made it should be able to see that from their
            * own receipt rather than be telephoned about it later.
            */}
          {p.status === 'NEEDS_CHECKING' && <span style={s.pending}> (being checked)</span>}
          {p.status === 'VOID' && <span style={s.pending}> (not received)</span>}
          {/* 21 Dec: what is still on the voucher (Inventory's figure at the time). */}
          {leftOnVoucher(p) && <div style={s.pending}>{leftOnVoucher(p)}</div>}
        </span>
        <span>{rupees(p.amountPaise)}</span>
      </div>
    ))}
    {/* POS-EXC-005. The customer's copy of an exchange says what it was against. */}
    {sale.exchangedFrom && (
      <div style={s.muted}>
        Exchange against {sale.exchangedFrom.originalInvoiceNo} · credit note {sale.exchangedFrom.creditNoteNo}
      </div>
    )}
    {sale.payments.some(p => p.changePaise > 0) && (
      <div style={s.line}>
        <span>Change</span>
        <span>{rupees(sale.payments.reduce((n, p) => n + (p.changePaise ?? 0), 0))}</span>
      </div>
    )}
    </>
  )
}

/** What a counter bill still owes, or where a kept order or credit sale stands now. */
function SheetStanding({ sale }) {
  return (
    <>
    {/*
      * A kept order's receipt is also the customer's claim ticket: what is being done, when to
      * come, and what they still owe. They will bring this back to collect.
      */}
    {/* A counter bill still owed: a cheque that bounced, a UPI that never arrived (live 12 Oct). */}
    {sale.kind !== 'KEPT' && sale.owedPaise > 0 && (
      <div style={{ ...s.line, fontWeight: 700 }}>
        <span>Balance due</span><span>{rupees(sale.owedPaise)}</span>
      </div>
    )}
    {sale.kind === 'KEPT' && (
      <>
        <Rule />
        {/* A credit sale is a kept order that went home at once: it is owed, not waiting. */}
        {/* Reprinted later it says where things stand now, not what they were (live, 8 Oct). */}
        <div style={s.centre}><b>{keptHeading(sale)}</b></div>
        {sale.note && <div>{sale.note}</div>}
        {sale.promisedAt && sale.fulfilment !== 'HANDED_OVER' && (
          <div style={s.line}>
            <span>Collect on</span>
            <span>{new Date(sale.promisedAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          </div>
        )}
        {sale.owedPaise > 0 && (
          <div style={{ ...s.line, fontWeight: 700 }}>
            <span>Balance due</span><span>{rupees(sale.owedPaise)}</span>
          </div>
        )}
      </>
    )}
    </>
  )
}

/** Savings, points, the composition declaration, the shop footer and the bill online. */
function SheetFoot({ sale, shop, qr }) {
  return (
    <>
    {sale.savedPaise > 0 && (
      <>
        <Rule />
        {/* The cheapest loyalty tool there is, and it costs one line. */}
        <div style={s.centre}><b>You saved {rupees(sale.savedPaise)}</b></div>
      </>
    )}

    {(sale.pointsEarned > 0 || sale.pointsUsed > 0) && (
      <>
        <Rule />
        {sale.pointsUsed > 0 && <div style={s.line}><span>Points used</span><span>{sale.pointsUsed}</span></div>}
        {sale.pointsEarned > 0 && <div style={s.line}><span>Points earned</span><span>{sale.pointsEarned}</span></div>}
        {sale.pointsBalanceAfter != null && <div style={{ ...s.line, fontWeight: 700 }}><span>Points balance</span><span>{sale.pointsBalanceAfter}</span></div>}
      </>
    )}

    {kindOf(sale) === 'BILL_OF_SUPPLY' && (
      <>
        <Rule />
        <div style={s.centre}>{COMPOSITION_DECLARATION}</div>
      </>
    )}

    {shop.receiptFooter && (
      <>
        <Rule />
        <div style={s.centre}>{shop.receiptFooter}</div>
      </>
    )}

    {/* POS-RCPT-009. The customer scans this for the bill online -- and its PDF. */}
    {qr && (
      <div style={s.qrBlock}>
        <img src={qr} alt="QR code for this bill online" style={s.qr} />
        <div style={s.muted}>Scan for this bill online</div>
      </div>
    )}
    </>
  )
}

/** "Discount 10% (on ₹9,000)" when it is a whole or half percent to the paisa; "Discount" otherwise. Same rule as the PDF. */
function discountLabel(byHand, base, afterOffers) {
  const pct = base > 0 ? Math.round((byHand * 200) / base) / 2 : 0
  if (!pct || Math.round((base * pct) / 100) !== byHand) return 'Discount'
  return `Discount ${pct}%${afterOffers ? ` (on ${rupees(base)})` : ''}`
}

const Rule = () => <div style={{ borderTop: '1px dashed #999', margin: '6px 0' }} />

// The paper width is the device's (POS-DEV-002): 80 mm unless a manager set this device to 58 mm.
const printCss = () => `
@media print {
  @page { margin: 0; }
  body { background: #fff; }
  .no-print { display: none !important; }
  .receipt {
    /* !important: the on-screen sheet sets 80mm inline, which beats a stylesheet (14 Oct: 58 mm never printed narrow). */
    width: ${paperWidthMm()}mm !important; max-width: none !important; margin: 0 !important; padding: 4mm 3mm;
    border: none; box-shadow: none; font-size: 11px;
  }
  /* The till hides itself below 768px on screen. Printing is not a narrow screen, so that rule
     must not follow the receipt onto the paper. */
  .till { display: block !important; }
}
`

/** A gift voucher paid on this bill: what it has left, when Inventory said (21 Dec). */
const leftOnVoucher = (p) => (p.method === 'VOUCHER' && p.voucherLeftPaise != null && p.reference ? `Left on ${p.reference}: ${rupees(p.voucherLeftPaise)}` : null)
const METHOD = { CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', EXCHANGE: 'Exchange credit', POINTS: 'Points', VOUCHER: 'Gift voucher' }

const s = {
  tools: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
  tool: { display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44 },
  toolLink: {
    display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 16px', borderRadius: 12,
    border: '1px solid var(--line-strong)', background: 'var(--panel)', color: 'var(--ink)', fontWeight: 600, textDecoration: 'none'
  },
  qrBlock: { display: 'grid', justifyItems: 'center', gap: 4, marginTop: 10 },
  qr: { width: 110, height: 110, imageRendering: 'pixelated' },
  page: { height: '100%', overflow: 'auto', background: 'var(--bg)' },
  bar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '10px 16px', background: 'var(--panel)', borderBottom: '1px solid var(--line)'
  },
  next: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  sheet: {
    width: '80mm', margin: '16px auto', padding: '10px 12px', background: '#fff',
    border: '1px solid var(--line)', fontSize: 12, lineHeight: 1.45,
    fontFamily: 'ui-monospace, Consolas, monospace'
  },
  centre: { textAlign: 'center' },
  duplicate: {
    textAlign: 'center', fontWeight: 700, letterSpacing: 1,
    border: '1px solid #111', padding: '3px 0', marginBottom: 6
  },
  line: { display: 'flex', justifyContent: 'space-between', gap: 8 },
  muted: { color: '#555', fontSize: 11 },
  pending: { fontSize: 10 }
}

/** The tax charged, grouped by the rate each line was charged at -- as stored, never worked out again. */
function byRate(lines) {
  const groups = new Map()
  for (const l of lines) {
    if (!l.taxPaise) continue
    const rate = Number(l.taxRate)
    const g = groups.get(rate) ?? { rate, cgst: 0, sgst: 0, igst: 0 }
    g.cgst += l.cgstPaise ?? 0; g.sgst += l.sgstPaise ?? 0; g.igst += l.igstPaise ?? 0
    groups.set(rate, g)
  }
  return [...groups.values()].sort((a, b) => a.rate - b.rate)
}

/** What a kept order's bill is now: owed, settled, waiting, or collected. */
function keptHeading(sale) {
  if (sale.handoverDuePaise) {
    if (sale.owedPaise > 0) return 'ON CREDIT'
    return sale.payments?.some(p => p.status === 'WRITTEN_OFF') ? 'BALANCE WRITTEN OFF' : 'CREDIT PAID IN FULL'
  }
  return sale.fulfilment === 'HANDED_OVER' ? 'COLLECTED' : 'KEPT FOR COLLECTION'
}
