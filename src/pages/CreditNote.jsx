import { kindOf } from '../lib/gst.js'
import { usePageFit } from '../lib/printPage.js'
import { BackLink, LinkChip } from '../components/NavLinks.jsx'
import { qtyText, unitOfLine } from '../lib/units.js'
import { waLink, whatsappDropped, droppedSentence, sendsByItself } from '../lib/whatsapp.js'
import { useEffect, useRef, useState } from 'react'
import { Printer, MessageCircle } from 'lucide-react'
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import { loadCreditNote, rupees, inr, messageFor, sendCreditNote, loadCreditNoteSends, sendReceiptWhatsApp } from '../lib/api.js'
import { DocPage, DocHeader, TotalCard, Card, ItemsTable, MoneyRows, MoneyLine } from '../components/DocView.jsx'
import { SEND, sendsRefetch } from './BillDetail.jsx'
import { paperWidthMm } from '../lib/device.js'

/**
 * The credit note. POS-RET-006, WF-RETURN-01 success.
 *
 * Printed on the same 80 mm paper as a bill, because it goes home with the customer the same way.
 * It carries what a GST credit note has to: the shop, its own number from its own series, the
 * original invoice it reverses, each line with its HSN and the tax taken back, and how the money
 * went back. Everything is read from what was saved -- nothing is worked out again here.
 */
const HOW = {
  CASH: 'Cash', UPI: 'UPI', CARD: 'Card', STORE_CREDIT: 'Store credit', EXCHANGE: 'Put towards the new bill', VOUCHER: 'Back onto the gift voucher'
}
// The same, inside a sentence -- word for word what the shop's WhatsApp sends (receipt-send.service.ts).
const IN_WORDS = { CASH: 'cash', UPI: 'UPI', CARD: 'card', STORE_CREDIT: 'store credit', EXCHANGE: 'towards the new bill', VOUCHER: 'back onto the gift voucher' }

/** One press, one message: a new key per press, the button held while it goes. */
function SendCreditNote({ returnId }) {
  const [busy, setBusy] = useState(false)
  const queryClient = useQueryClient()
  async function send() {
    setBusy(true)
    try {
      const r = await sendCreditNote(returnId, `cn-${returnId}-${Date.now()}`)
      toast.success(`Sent on WhatsApp to ${r.to}.`)
      queryClient.invalidateQueries({ queryKey: ['sends', returnId] })
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }
  return <button onClick={send} disabled={busy}><MessageCircle size={17} aria-hidden="true" />{busy ? 'Sending…' : 'WhatsApp'}</button>
}

/*
 * SENT BY ITSELF, LIKE A BILL (22 Dec, owner: every message goes by itself). Only on the screen a return or an exchange
 * has just opened, and once: the keys are the credit note's and the new bill's own, so a second look replays the first
 * send, and the "just made" mark is taken off at once so a reload does not try again. An exchange's new bill had no
 * after-sale screen at all, so it never went either; it goes from here. A dropped number is said as a pop-up.
 */
function useSentByItself(note, shop) {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const done = useRef(null)
  useEffect(() => {
    if (!note || !location.state?.justMade || done.current === note.id) return
    done.current = note.id
    const { newSaleId, newInvoiceNo } = location.state
    navigate(location.pathname, { replace: true, state: null })
    if (!note.customer?.phone) return
    const dropped = whatsappDropped(shop)
    if (dropped) { toast.error(droppedSentence(dropped, newSaleId ? 'This credit note and the new bill' : 'This credit note'), { duration: 9000 }); return }
    if (!sendsByItself(shop)) return
    ;(async () => {
      try {
        const r = await sendCreditNote(note.id, `auto-cn-${note.id}`)
        toast.success(`Credit note sent on WhatsApp to ${r.to}.`)
      } catch (err) { toast.error(`The credit note was not sent on WhatsApp: ${messageFor(err)}`) }
      queryClient.invalidateQueries({ queryKey: ['sends', note.id] })
      if (!newSaleId) return
      try {
        const { send } = await sendReceiptWhatsApp(newSaleId, `auto-bill-${newSaleId}`)
        toast.success(`${newInvoiceNo ?? 'The new bill'} sent on WhatsApp to ${send.to}.`)
      } catch (err) {
        if (err?.response?.data?.details?.code !== 'NO_CUSTOMER') toast.error(`${newInvoiceNo ?? 'The new bill'} was not sent on WhatsApp: ${messageFor(err)}`)
      }
    })()
  }, [note, location, navigate, queryClient, shop])
}

export default function CreditNote() {
  usePageFit('.receipt')
  const shopCtx = (useOutletContext() ?? {})?.shop
  const whatsappReady = shopCtx?.whatsappReady === true
  const { id } = useParams()
  const { data: note, isLoading, isError, error } = useQuery({
    queryKey: ['credit-note', id],
    queryFn: () => loadCreditNote(id)
  })
  useSentByItself(note, shopCtx)
  // What was sent from the shop's number, and how far it got -- as on a bill.
  const { data: sends } = useQuery({ queryKey: ['sends', id], queryFn: () => loadCreditNoteSends(id), enabled: whatsappReady, refetchInterval: sendsRefetch })

  if (isLoading) return <p style={s.state}>Opening the credit note…</p>
  if (isError) {
    return (
      <div style={s.state}>
        <p style={s.bad}>{messageFor(error)}</p>
        <Link to="/bills" style={s.back}>Back to bills</Link>
      </div>
    )
  }

  const shop = note.shop ?? {}
  // A credit note reverses what its bill charged: against a Bill of Supply or a receipt, no GST at all.
  const taxBill = kindOf(note.originalSale) === 'TAX_INVOICE'
  const cgst = note.lines.reduce((n, l) => n + l.cgstPaise, 0)
  const sgst = note.lines.reduce((n, l) => n + l.sgstPaise, 0)
  const igst = note.lines.reduce((n, l) => n + l.igstPaise, 0)

  const back = note.refunds.map(r => `${inr(r.amountPaise)} ${IN_WORDS[r.method] ?? ''}`.trim()).join(', ')
  // The same words as the message the shop's linked WhatsApp sends (3 Dec, receipt-send.service.ts).
  const href = waLink(note.customer?.phone, [
    note.shop?.shopName ? `*${note.shop.shopName}*` : null,
    `Credit note ${note.creditNoteNo}`,
    note.originalSale?.invoiceNo ? `Against invoice ${note.originalSale.invoiceNo}` : null,
    `Amount returned: ${inr(note.totalPaise)}${back ? ` (${back})` : ''}`,
    note.pointsBack > 0 ? `Points back: ${note.pointsBack}` : null,
    note.refunds.some(r => r.method === 'STORE_CREDIT') && note.customer?.storeCreditPaise != null ? `Store credit now: ${inr(note.customer.storeCreditPaise)}` : null,
    '',
    'Thank you for shopping with us.'
  ].filter(l => l !== null).join('\n'))

  const tools = (
    <>
      <button onClick={() => window.print()}><Printer size={17} aria-hidden="true" />Print</button>
      {/* From the shop's own number when it is linked (13 Oct), the cashier's phone (Share) otherwise. */}
      {whatsappReady && note.customer?.phone
        ? <SendCreditNote returnId={note.id} />
        : href ? <a href={href} target="_blank" rel="noreferrer" className="btn-like" aria-label="Share on WhatsApp"><MessageCircle size={17} aria-hidden="true" />WhatsApp</a> : null}
    </>
  )

  const customerName = note.customer && (note.customer.name || note.customer.phoneMasked)
  const facts = [
    { label: 'Date', value: new Date(note.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) },
    { label: 'Against bill', value: <Link to={`/bills/${note.originalSale.id}`}>{note.originalSale.invoiceNo}</Link> },
    note.cashier?.name && { label: 'By', value: note.cashier.name },
    note.approvedBy && { label: 'Approved by', value: note.approvedBy },
    customerName && { label: 'Customer', value: note.customer.id ? <Link to={`/customers/${note.customer.id}`}>{customerName}</Link> : customerName },
    { label: 'Reason', value: note.reason }
  ]

  // Where the money went: the one way, or "2 ways" -- the rows below say which.
  const ways = note.refunds.filter(r => r.amountPaise > 0)
  const how = ways.length === 1 ? (HOW[ways[0].method] ?? ways[0].method) : ways.length > 1 ? `${ways.length} ways, below` : null
  const storeCreditNow = note.customer && note.customer.storeCreditPaise != null && note.refunds.some(r => r.method === 'STORE_CREDIT')

  const rows = note.lines.map(line => ({
    key: line.saleLineId,
    name: line.description,
    sub: [
      line.hsn ? `${String(line.hsn).startsWith('99') ? 'SAC' : 'HSN'} ${line.hsn}` : null,
      taxBill ? `GST ${line.taxRate}%` : null
    ].filter(Boolean).map(t => <span key={t}>{t}</span>),
    qty: qtyText(line.qty, unitOfLine(line)),
    price: rupees(Math.round(line.amountPaise / (unitOfLine(line) ? 1 : (line.qty || 1)))),
    amount: rupees(line.amountPaise)
  }))

  return (
    <>
      <style>{printCss()}</style>
      <DocPage
        crumb={<BackLink to={`/bills/${note.originalSale.id}`}>Bill {note.originalSale.invoiceNo}</BackLink>}
        header={
          <DocHeader
            kind="Credit note"
            number={note.creditNoteNo}
            chips={note.exchangeSale && (
              <LinkChip to={`/bills/${note.exchangeSale.id}`}>New bill {note.exchangeSale.invoiceNo}</LinkChip>
            )}
            facts={facts}
            tools={tools}
          />
        }
        total={
          <TotalCard
            label={note.exchangeSale ? 'Value coming back' : 'Money back'}
            amountPaise={note.totalPaise}
            note={how}
            extra={storeCreditNow ? <span className="dv-total-extra">Store credit now <b>{rupees(note.customer.storeCreditPaise)}</b></span> : null}
          />
        }
        paper={
            <div style={s.sheet} className="receipt">
              <div style={s.centre}>
                {shop.logoUrl && <img src={shop.logoUrl} alt="" style={{ display: 'block', maxWidth: 160, maxHeight: 64, margin: '0 auto 6px' }} />}
                <b style={{ fontSize: 14 }}>{shop.shopName ?? 'Shop'}</b>
                {shop.address && <div style={{ whiteSpace: 'pre-line' }}>{shop.address}</div>}
                {shop.phone && <div>Ph {shop.phone}</div>}
                {shop.gstin && <div>GSTIN {shop.gstin}</div>}
              </div>
              <Rule />
              <div style={s.centre}><b>CREDIT NOTE</b></div>
              <div style={s.line}><span>No.</span><b>{note.creditNoteNo}</b></div>
              <div style={s.line}><span>Date</span><span>{new Date(note.createdAt).toLocaleString('en-IN')}</span></div>
              <div style={s.line}><span>Against bill</span><span>{note.originalSale.invoiceNo}</span></div>
              <div style={s.line}>
                <span>Bill date</span><span>{new Date(note.originalSale.createdAt).toLocaleDateString('en-IN')}</span>
              </div>
              {note.cashier?.name && <div style={s.line}><span>By</span><span>{note.cashier.name}</span></div>}
              {note.approvedBy && <div style={s.line}><span>Approved by</span><span>{note.approvedBy}</span></div>}
              {note.customer && (
                <div style={s.line}>
                  <span>Customer</span>
                  <span>{note.customer.name ? `${note.customer.name} ` : ''}{note.customer.phoneMasked}</span>
                </div>
              )}
              {/* Against a bill made out to a GST-registered buyer: the same buyer, as issued (Rule 53). */}
              {(note.originalSale.buyerGstin || note.originalSale.buyerName || note.originalSale.buyerAddress) && (
                <div style={{ margin: '6px 0' }}>
                  <div><b>Bill to</b></div>
                  {note.originalSale.buyerName && <div>{note.originalSale.buyerName}</div>}
                  {note.originalSale.buyerAddress && <div style={{ whiteSpace: 'pre-line' }}>{note.originalSale.buyerAddress}</div>}
                  {note.originalSale.buyerGstin && <div>GSTIN {note.originalSale.buyerGstin}</div>}
                </div>
              )}
              <div>Reason: {note.reason}</div>

              <Rule />

              {note.lines.map(line => (
                <div key={line.saleLineId} style={{ marginBottom: 4 }}>
                  <div>{line.description}</div>
                  <div style={s.line}>
                    <span style={s.soft}>
                      {qtyText(line.qty, unitOfLine(line))} returned{line.hsn ? ` · ${String(line.hsn).startsWith('99') ? 'SAC' : 'HSN'} ${line.hsn}` : ''}{taxBill ? ` · GST ${line.taxRate}%` : ''}
                    </span>
                    <span>{rupees(line.amountPaise)}</span>
                  </div>
                </div>
              ))}

              <Rule />

              {taxBill && <div style={s.line}><span>Taxable value</span><span>{rupees(note.totalPaise - note.roundOffPaise - note.taxPaise)}</span></div>}
              {igst > 0 ? (
                <div style={s.line}><span>IGST reversed</span><span>{rupees(igst)}</span></div>
              ) : note.taxPaise > 0 && (
                <>
                  <div style={s.line}><span>CGST reversed</span><span>{rupees(cgst)}</span></div>
                  <div style={s.line}><span>SGST reversed</span><span>{rupees(sgst)}</span></div>
                </>
              )}
              {note.roundOffPaise !== 0 && (
                <div style={s.line}><span>Round off</span><span>{rupees(note.roundOffPaise)}</span></div>
              )}
              <Rule />
              <div style={{ ...s.line, fontSize: 15 }}><b>Total</b><b>{rupees(note.totalPaise)}</b></div>
              {note.pointsBack > 0 && (
                <div style={s.line}><span>Back as points ({note.pointsBack})</span><span>{rupees(note.pointsBackPaise)}</span></div>
              )}

              {note.refunds.map((r, i) => (
                <div key={i} style={s.line}>
                  <span>{HOW[r.method] ?? r.method}{r.reference ? ` · ${r.reference}` : ''}</span>
                  <span>{rupees(r.amountPaise)}</span>
                </div>
              ))}
              {note.exchangeSale && (
                <div style={s.soft}>New bill {note.exchangeSale.invoiceNo}</div>
              )}
            </div>
        }
      >
        {(sends?.length > 0) && (
          <div className="dv-badges">
            {sends.map(x => (
              <span key={x.id} className={`chip${x.status === 'FAILED' || x.status === 'EXPIRED' ? ' bad' : x.status === 'DELIVERED' || x.status === 'READ' ? ' good' : ''}`} title={x.failReason ?? ''}>
                WhatsApp to {x.to}, {SEND[x.status] ?? x.status}
              </span>
            ))}
          </div>
        )}

        <Card title="Coming back" aside={`${note.lines.length} ${note.lines.length === 1 ? 'line' : 'lines'}`}>
          <ItemsTable rows={rows} qtyLabel="Returned" />
        </Card>

        <div className="dv-pair">
          <Card title="Money">
            <MoneyRows rows={[
              taxBill && { label: 'Taxable value', value: rupees(note.totalPaise - note.roundOffPaise - note.taxPaise) },
              igst > 0
                ? { label: 'IGST reversed', value: rupees(igst), soft: true }
                : note.taxPaise > 0 && { label: 'GST reversed', hint: `CGST ${rupees(cgst)} + SGST ${rupees(sgst)}`, value: rupees(cgst + sgst), soft: true },
              note.roundOffPaise !== 0 && { label: 'Round off', value: rupees(note.roundOffPaise), soft: true },
              { label: 'Total', value: rupees(note.totalPaise), strong: true }
            ]} />
          </Card>
          <Card title="How it went back">
            <div>
              {note.refunds.map((r, i) => (
                <MoneyLine key={i} method={r.method} label={HOW[r.method] ?? r.method} note={r.method === 'EXCHANGE' && note.exchangeSale ? `New bill ${note.exchangeSale.invoiceNo}` : r.reference} amount={rupees(r.amountPaise)} />
              ))}
              {note.pointsBack > 0 && (
                <MoneyLine method="POINTS" label={`Back as points (${note.pointsBack})`} amount={rupees(note.pointsBackPaise)} />
              )}
            </div>
          </Card>
        </div>

        {(note.originalSale.buyerGstin || note.originalSale.buyerName || note.originalSale.buyerAddress) && (
          <Card title="Bill to">
            <div className="dv-address">
              {note.originalSale.buyerName && <b>{note.originalSale.buyerName}</b>}
              {note.originalSale.buyerAddress && <span style={{ whiteSpace: 'pre-line' }}>{note.originalSale.buyerAddress}</span>}
              {note.originalSale.buyerGstin && <span>GSTIN {note.originalSale.buyerGstin}</span>}
            </div>
          </Card>
        )}
      </DocPage>
    </>
  )
}

const Rule = () => <div style={{ borderTop: '1px dashed #999', margin: '6px 0' }} />

// The device's paper, as the bill (14 Oct: a 58 mm till printed credit notes 80 mm wide, totals off the edge).
const printCss = () => `
@media print {
  @page { margin: 0; }
  body { background: #fff; }
  .no-print { display: none !important; }
  .receipt { width: ${paperWidthMm()}mm !important; max-width: none !important; margin: 0 !important; padding: 4mm 3mm; border: none; box-shadow: none; font-size: 11px; }
}
`

const s = {
  page: { height: '100%', overflow: 'auto', background: 'var(--bg)' },
  state: { padding: 16, display: 'grid', gap: 12, justifyItems: 'start' },
  bar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    padding: '10px 16px', background: 'var(--panel)', borderBottom: '1px solid var(--line)'
  },
  links: { padding: '10px 16px 0', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  back: { color: 'var(--ink-soft)', textDecoration: 'none', fontSize: 14 },
  newBill: { color: 'var(--accent)', textDecoration: 'none', fontSize: 14, fontWeight: 600 },
  credit: { margin: '10px 16px 0', fontSize: 14 },
  sheet: {
    width: '80mm', maxWidth: 'calc(100% - 32px)', margin: '16px auto', padding: '10px 12px', background: '#fff',
    border: '1px solid var(--line)', fontSize: 12, lineHeight: 1.45,
    fontFamily: 'ui-monospace, Consolas, monospace', color: '#111'
  },
  centre: { textAlign: 'center' },
  line: { display: 'flex', justifyContent: 'space-between', gap: 8 },
  soft: { color: '#555', fontSize: 11 },
  bad: { color: 'var(--bad)', margin: 0 }
}
