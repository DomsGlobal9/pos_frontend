import { kindOf } from '../lib/gst.js'
import { usePageFit } from '../lib/printPage.js'
import { BackLink, LinkChip } from '../components/NavLinks.jsx'
import { qtyText, unitOfLine } from '../lib/units.js'
import { waLink } from '../lib/whatsapp.js'
import { useState } from 'react'
import { Printer, MessageCircle } from 'lucide-react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import { loadCreditNote, rupees, inr, messageFor, sendCreditNote, loadCreditNoteSends } from '../lib/api.js'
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
  return <button onClick={send} disabled={busy}>{busy ? 'Sending…' : 'WhatsApp'}</button>
}

export default function CreditNote() {
  usePageFit('.receipt')
  const whatsappReady = (useOutletContext() ?? {})?.shop?.whatsappReady === true
  const { id } = useParams()
  const { data: note, isLoading, isError, error } = useQuery({
    queryKey: ['credit-note', id],
    queryFn: () => loadCreditNote(id)
  })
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

  return (
    <div style={s.page} className="print-page">
      <style>{printCss()}</style>

      {/* One card, like the bill (17 Nov): the way back and the new bill, the number, then the tools. */}
      <div className="no-print doc-bar">
        <div className="doc-crumb">
          <BackLink to={`/bills/${note.originalSale.id}`}>Bill {note.originalSale.invoiceNo}</BackLink>
        </div>
        <div className="doc-head">
          <div className="doc-title">
            <b>{note.creditNoteNo}</b>
            <span className="chip warn">Credit note</span>
            {note.exchangeSale && (
              <LinkChip to={`/bills/${note.exchangeSale.id}`}>
                New bill {note.exchangeSale.invoiceNo}
              </LinkChip>
            )}
          </div>
          <div style={s.soft}>
            {rupees(note.totalPaise)} back · {new Date(note.createdAt).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="doc-tools">
        <button onClick={() => window.print()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Printer size={16} aria-hidden="true" />Print</button>
        {(() => {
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
          // From the shop's own number when it is linked (13 Oct), the cashier's phone (Share) otherwise.
          if (whatsappReady && note.customer?.phone) return <SendCreditNote returnId={note.id} />
          return href ? <a href={href} target="_blank" rel="noreferrer" className="btn-like" aria-label="Share on WhatsApp"><MessageCircle size={16} aria-hidden="true" />WhatsApp</a> : null
        })()}
        </div>
      </div>

      {sends?.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxWidth: 720, margin: '14px auto 0', padding: '0 16px' }} className="no-print">
          {sends.map(x => (
            <span key={x.id} className={`chip${x.status === 'FAILED' || x.status === 'EXPIRED' ? ' bad' : x.status === 'DELIVERED' || x.status === 'READ' ? ' good' : ''}`} title={x.failReason ?? ''}>
              WhatsApp to {x.to} · {SEND[x.status] ?? x.status}
            </span>
          ))}
        </div>
      )}


      {/* null: a connected shop's balance, and Inventory did not answer -- said nothing rather than a wrong figure (3 Dec). */}
      {note.customer && note.customer.storeCreditPaise != null && note.refunds.some(r => r.method === 'STORE_CREDIT') && (
        <p style={s.credit} className="no-print">
          {note.customer.name || note.customer.phoneMasked} now has {rupees(note.customer.storeCreditPaise)} of
          store credit.
        </p>
      )}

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
    </div>
  )
}

const Rule = () => <div style={{ borderTop: '1px dashed #999', margin: '6px 0' }} />

// The device's paper, as the bill (14 Oct: a 58 mm till printed credit notes 80 mm wide, totals off the edge).
const printCss = () => `
@media print {
  @page { margin: 0; }
  body { background: #fff; }
  .no-print { display: none !important; }
  .receipt { width: ${paperWidthMm()}mm !important; max-width: none !important; margin: 0 !important; padding: 4mm 3mm; border: none; font-size: 11px; }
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
