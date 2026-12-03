import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { Download } from 'lucide-react'
import { useQuery } from '../lib/query.js'
import { loadPublicReceipt, messageFor } from '../lib/api.js'
import { COMPOSITION_DECLARATION, kindOf, stateOf } from '../lib/gst.js'
import { qtyText, perUnitPaise, unitOfLine } from '../lib/units.js'

/**
 * The customer's invoice (2 Dec 2026). POS-RCPT-009.
 *
 * Reached from the link in the WhatsApp message or the QR on the paper. It OPENS the invoice first, laid
 * out like the PDF; the customer saves the PDF only if they want it (Download). Outside the till's shell:
 * no navigation, no sign-in -- the token in the address is the permission, as the paper is.
 */
const API = import.meta.env.VITE_API_BASE || '/api/v1'
const TITLE = { TAX_INVOICE: 'Tax Invoice', BILL_OF_SUPPLY: 'Bill of Supply', RECEIPT: 'Invoice' }
const METHOD = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', EXCHANGE: 'Exchange credit', POINTS: 'Points', BALANCE: 'Balance', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', VOUCHER: 'Gift voucher' }

/** ₹1,23,456.00 -- always two decimals, as an invoice reads. */
const inr = (p) => `${p < 0 ? '-' : ''}₹${(Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
/** The shop's initials when it has no logo yet, as on the PDF: "Lakshmi Silks" -> "LS". */
const initialsOf = (name) => String(name ?? '').split(/\s+/).map(w => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'S'
const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
// A kept bill's state in the same words as the PDF (invoice.ts).
const keptStatus = (sale) => sale.handoverDuePaise
  ? (sale.owedPaise > 0 ? 'On credit' : (sale.payments ?? []).some(p => p.status === 'WRITTEN_OFF') ? 'Balance written off' : 'Credit paid in full')
  : (sale.fulfilment === 'HANDED_OVER' ? 'Collected' : 'Kept for collection')

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const to99 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`)
const to999 = (n) => [Math.floor(n / 100) ? `${ONES[Math.floor(n / 100)]} Hundred` : '', n % 100 ? to99(n % 100) : ''].filter(Boolean).join(' ')
/** The same words as the PDF: lakh and crore, as in India. */
function inWords(paise) {
  const abs = Math.abs(Math.round(paise))
  let r = Math.floor(abs / 100)
  const p = abs % 100
  const parts = []
  const crore = Math.floor(r / 1e7); r %= 1e7
  const lakh = Math.floor(r / 1e5); r %= 1e5
  const thousand = Math.floor(r / 1e3); r %= 1e3
  if (crore) parts.push(`${crore > 999 ? String(crore) : to999(crore)} Crore`)
  if (lakh) parts.push(`${to99(lakh)} Lakh`)
  if (thousand) parts.push(`${to99(thousand)} Thousand`)
  if (r) parts.push(to999(r))
  return `Rupees ${parts.join(' ') || 'Zero'}${p ? ` and ${to99(p)} Paise` : ''} Only`
}

function byRate(lines) {
  const g = new Map()
  for (const l of lines) {
    if (!l.taxPaise) continue
    const r = Number(l.taxRate)
    const x = g.get(r) ?? { rate: r, cgst: 0, sgst: 0, igst: 0 }
    x.cgst += l.cgstPaise ?? 0; x.sgst += l.sgstPaise ?? 0; x.igst += l.igstPaise ?? 0
    g.set(r, x)
  }
  return [...g.values()].sort((a, b) => a.rate - b.rate)
}

export default function PublicReceipt() {
  const { token } = useParams()
  const { data, isLoading, isError, error } = useQuery({ queryKey: ['public-receipt', token], queryFn: () => loadPublicReceipt(token), retry: 1 })
  // The QR of this page, as on the paper: scanned, it opens the same invoice on another phone.
  const [qr, setQr] = useState(null)
  useEffect(() => {
    let live = true
    if (data?.receiptUrl) QRCode.toDataURL(data.receiptUrl, { margin: 0, width: 240, errorCorrectionLevel: 'M' }).then(u => { if (live) setQr(u) }).catch(() => setQr(null))
    return () => { live = false }
  }, [data?.receiptUrl])

  if (isLoading) return <p style={s.state}>Opening your invoice…</p>
  if (isError) {
    return (
      <div style={s.state}>
        <b>This invoice could not be opened.</b>
        <p style={{ margin: 0 }}>{messageFor(error)}</p>
      </div>
    )
  }

  const sale = data
  const shop = sale.shop ?? {}
  const kind = kindOf(sale)
  const gst = kind === 'TAX_INVOICE'
  const lines = sale.lines ?? []
  const anyDiscount = lines.some(l => l.discountPaise > 0)
  const offers = sale.offersPaise ?? 0
  const byHand = sale.discountPaise - offers
  const igst = lines.reduce((n, l) => n + (l.igstPaise ?? 0), 0)
  const change = (sale.payments ?? []).reduce((n, p) => n + (p.changePaise ?? 0), 0)
  // Place of supply: the shop's state, or for an IGST bill the buyer's (from their GSTIN), as on the PDF (3 Dec).
  const state = igst > 0 ? (sale.buyerGstin ? stateOf(sale.buyerGstin) : null) : stateOf(shop.gstin)
  const pdf = `${API}/public/receipts/${token}/pdf`
  const who = sale.buyerName || sale.customer?.name

  return (
    <div style={s.page}>
      <style>{CSS}</style>
      <div style={s.bar} className="no-print">
        <div style={{ minWidth: 0 }}>
          <div style={s.barShop}>{shop.shopName ?? 'Your shop'}</div>
          <div style={s.barSub}>{TITLE[kind]} {sale.invoiceNo}</div>
        </div>
        <div style={s.actions}>
          {/* A plain link to the file, not a script: it saves in every phone browser, WhatsApp's own included. */}
          <a style={s.download} href={`${pdf}?download=1`} download={`Invoice-${String(sale.invoiceNo).replace(/[^\w-]+/g, '-')}.pdf`}>
            <Download size={18} aria-hidden="true" />Download
          </a>
        </div>
      </div>

      <article style={s.paper} className="invoice-paper">
        <header style={s.head}>
          <div style={s.shopBlock}>
            {shop.logoUrl
              ? <img src={shop.logoUrl} alt="" style={s.logo} />
              : <div aria-hidden="true" style={s.badge}>{initialsOf(shop.shopName)}</div>}
            <div style={{ minWidth: 0 }}>
              <h1 style={s.shopName}>{shop.shopName ?? 'Shop'}</h1>
              {String(shop.address ?? '').split(/\r?\n/).filter(Boolean).map((a, i) => <div key={i} style={s.soft}>{a}</div>)}
              {shop.phone && <div style={s.soft}>Phone {shop.phone}</div>}
              {shop.gstin && kind !== 'RECEIPT' && <div style={s.strong}>GSTIN {shop.gstin}</div>}
            </div>
          </div>
          <div style={s.docBlock}>
            <div style={s.docTitle}>{TITLE[kind]}</div>
            <div style={s.metaRow}><span style={s.soft}>Invoice no.</span><b>{sale.invoiceNo}</b></div>
            <div style={s.metaRow}><span style={s.soft}>Date</span><b>{when(sale.createdAt)}</b></div>
          </div>
        </header>

        <section style={s.parties}>
          <div>
            <div style={s.label}>Billed to</div>
            <div style={s.strong}>{who || (sale.customer ? 'Customer' : 'Walk-in customer')}</div>
            {String(sale.buyerAddress ?? '').split(/\r?\n/).filter(Boolean).map((a, i) => <div key={i} style={s.soft}>{a}</div>)}
            {sale.customer?.phoneMasked && !sale.buyerName && <div style={s.soft}>Phone {sale.customer.phoneMasked}</div>}
            {sale.buyerGstin && <div style={s.strong}>GSTIN {sale.buyerGstin}</div>}
          </div>
          <div>
            {gst && state && <><div style={s.label}>Place of supply</div><div>{state}</div></>}
            {sale.cashier?.name && <><div style={{ ...s.label, marginTop: 8 }}>Billed by</div><div>{sale.cashier.name}</div></>}
            {sale.salespersonName && <><div style={{ ...s.label, marginTop: 8 }}>Served by</div><div>{sale.salespersonName}</div></>}
          </div>
        </section>

        <section aria-label="Items">
          <div style={s.thead} className="inv-wide">
            <span style={{ flex: 1 }}>Item</span>
            <span style={s.cQty}>Qty</span>
            <span style={s.cNum}>Rate</span>
            {anyDiscount && <span style={s.cNum}>Discount</span>}
            {gst && <span style={s.cGst}>GST</span>}
            <span style={s.cNum}>Amount</span>
          </div>
          {lines.map((l, i) => {
            const unit = unitOfLine(l)
            const rate = unit ? `${inr(perUnitPaise(l.unitPricePaise, unit))}/${unit.short}` : inr(l.unitPricePaise)
            return (
              <div key={i} style={s.row} className="inv-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={s.item}>{l.description}</div>
                  <div style={s.small}>
                    {l.hsn ? `${String(l.hsn).startsWith('99') ? 'SAC' : 'HSN'} ${l.hsn}` : ''}
                    <span className="inv-narrow">{`${l.hsn ? '  ' : ''}${qtyText(l.qty, unit)} × ${rate}${gst ? `  GST ${Number(l.taxRate)}%` : ''}${l.discountPaise > 0 ? `  ${inr(-l.discountPaise)} off` : ''}`}</span>
                  </div>
                </div>
                <span style={s.cQty} className="inv-wide">{qtyText(l.qty, unit)}</span>
                <span style={s.cNum} className="inv-wide">{rate}</span>
                {anyDiscount && <span style={s.cNum} className="inv-wide">{l.discountPaise > 0 ? inr(-l.discountPaise) : ''}</span>}
                {gst && <span style={s.cGst} className="inv-wide">{Number(l.taxRate)}%</span>}
                <span style={{ ...s.cNum, fontWeight: 600 }}>{inr(l.lineTotalPaise)}</span>
              </div>
            )
          })}
        </section>

        <section style={s.sums}>
          <dl style={s.totals}>
            <Pair k="Subtotal" v={inr(sale.subtotalPaise)} />
            {offers > 0 && <Pair k="Offers" v={inr(-offers)} />}
            {byHand > 0 && <Pair k="Discount" v={inr(-byHand)} />}
            {sale.taxPaise > 0 && <Pair k="Taxable value" v={inr(sale.totalPaise - sale.roundOffPaise - sale.taxPaise)} />}
            {sale.taxPaise > 0 && byRate(lines).map(g => igst > 0
              ? <Pair key={g.rate} k={`IGST ${g.rate}%`} v={inr(g.igst)} />
              : [<Pair key={`c${g.rate}`} k={`CGST ${g.rate / 2}%`} v={inr(g.cgst)} />, <Pair key={`s${g.rate}`} k={`SGST ${g.rate / 2}%`} v={inr(g.sgst)} />])}
            {!!sale.roundOffPaise && <Pair k="Round off" v={inr(sale.roundOffPaise)} />}
            <div style={s.total}><dt>Total</dt><dd style={{ margin: 0 }}>{inr(sale.totalPaise)}</dd></div>
            {(sale.payments ?? []).map((p, i) => (
              <Pair key={i} k={p.status === 'WRITTEN_OFF' ? 'Written off' : `Paid by ${(METHOD[p.method] ?? p.method).toLowerCase()}${p.status === 'NEEDS_CHECKING' ? ' (being checked)' : p.status === 'VOID' ? ' (not received)' : ''}`} v={inr(p.amountPaise)} />
            ))}
            {change > 0 && <Pair k="Change returned" v={inr(change)} />}
            {sale.owedPaise > 0 && <Pair k="Balance due" v={inr(sale.owedPaise)} bold />}
          </dl>
          <div style={s.notes}>
            <div><div style={s.label}>Amount in words</div><div style={s.strong}>{inWords(sale.totalPaise)}</div></div>
            {sale.exchangedFrom && <p style={s.p}>Exchange against {sale.exchangedFrom.originalInvoiceNo}, credit note {sale.exchangedFrom.creditNoteNo}.</p>}
            {(sale.returns ?? []).map(r => <p key={r.creditNoteNo} style={s.p}>Returned: credit note {r.creditNoteNo}, {inr(r.totalPaise)} on {day(r.createdAt)}.</p>)}
            {sale.kind === 'KEPT' && <div>
              <div style={{ ...s.strong, color: 'var(--good)' }}>{keptStatus(sale)}</div>
              {sale.note && <div style={s.soft}>{sale.note}</div>}
              {sale.promisedAt && sale.fulfilment !== 'HANDED_OVER' && <div>Collect on {new Date(sale.promisedAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</div>}
            </div>}
            {sale.savedPaise > 0 && <p style={{ ...s.p, color: 'var(--good)', fontWeight: 600 }}>You saved {inr(sale.savedPaise)} on this bill.</p>}
            {(sale.pointsEarned || sale.pointsUsed) ? <p style={s.p}>Points: {[sale.pointsUsed ? `${sale.pointsUsed} used` : '', sale.pointsEarned ? `${sale.pointsEarned} earned` : '', sale.pointsBalanceAfter != null ? `balance ${sale.pointsBalanceAfter}` : ''].filter(Boolean).join(', ')}</p> : null}
          </div>
        </section>

        <footer style={s.foot}>
          <div style={s.footRow}>
            <div style={s.footText}>
            {shop.receiptFooter && <p style={{ ...s.p, color: 'var(--ink)' }}>{shop.receiptFooter}</p>}
            {kind === 'BILL_OF_SUPPLY' && <p style={s.p}>{COMPOSITION_DECLARATION}</p>}
            <p style={{ ...s.p, fontSize: 12 }}>This is a computer-generated invoice.</p>
            </div>
            {qr && (
              <figure style={s.qr}>
                <img src={qr} alt="QR code for this invoice" width={104} height={104} style={{ display: 'block' }} />
                <figcaption style={s.qrCap}>Scan to open this invoice</figcaption>
              </figure>
            )}
          </div>
        </footer>
      </article>
      <p style={s.after} className="no-print">Keep this link to see your invoice again.</p>
    </div>
  )
}

const CSS = `
.inv-narrow { display: none; }
@media (max-width: 600px) { .inv-wide { display: none !important; } .inv-narrow { display: inline; } }
@media print { .invoice-paper { border: 0 !important; margin: 0 !important; max-width: none !important; } }
`

function Pair({ k, v, bold }) {
  return <div style={{ ...s.pair, fontWeight: bold ? 600 : 400 }}><dt style={{ color: bold ? 'var(--ink)' : 'var(--ink-soft)' }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>
}

const s = {
  page: { minHeight: '100%', background: 'var(--bg)', paddingBottom: 24 },
  state: { padding: 24, display: 'grid', gap: 8, maxWidth: 480, margin: '0 auto' },
  bar: { position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 16px', background: 'var(--panel)', borderBottom: '1px solid var(--line)' },
  barShop: { fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  barSub: { fontSize: 12.5, color: 'var(--ink-soft)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  actions: { display: 'flex', gap: 8, flexShrink: 0 },
  download: { display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 16px', textDecoration: 'none', background: 'var(--brand-deep)', color: '#fff', borderRadius: 'var(--radius-sm)', fontWeight: 600 },
  paper: { maxWidth: 820, margin: '16px auto 0', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 'var(--radius)', padding: 'clamp(16px, 4vw, 36px)', boxSizing: 'border-box', fontSize: 14, color: 'var(--ink)' },
  head: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16, paddingBottom: 16, borderBottom: '1px solid var(--line)' },
  shopBlock: { display: 'flex', gap: 14, alignItems: 'flex-start', minWidth: 0, flex: '1 1 280px' },
  logo: { width: 64, height: 64, objectFit: 'contain', flexShrink: 0 },
  badge: { width: 52, height: 52, borderRadius: 12, background: 'var(--brand-deep)', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 19, letterSpacing: 0.5, flexShrink: 0 },
  shopName: { margin: '0 0 4px', fontSize: 20, lineHeight: 1.2 },
  docBlock: { flex: '0 1 240px', display: 'grid', gap: 4, alignContent: 'start' },
  docTitle: { fontSize: 18, fontWeight: 700, color: 'var(--brand-deep)', marginBottom: 2 },
  metaRow: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5 },
  soft: { color: 'var(--ink-soft)', fontSize: 13.5, lineHeight: 1.45 },
  strong: { fontWeight: 600, fontSize: 13.5, lineHeight: 1.45 },
  label: { fontSize: 12, color: 'var(--ink-soft)', marginBottom: 2 },
  parties: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, padding: '16px 0' },
  thead: { display: 'flex', gap: 10, padding: '9px 10px', background: 'var(--panel-soft)', border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', fontSize: 12, fontWeight: 600, color: 'var(--ink-soft)' },
  row: { display: 'flex', gap: 10, alignItems: 'baseline', padding: '11px 10px', borderBottom: '1px solid var(--line)' },
  item: { fontWeight: 500, overflowWrap: 'anywhere' },
  small: { fontSize: 12.5, color: 'var(--ink-soft)', marginTop: 2, whiteSpace: 'pre-wrap' },
  cQty: { width: 64, textAlign: 'right', flexShrink: 0 },
  cNum: { width: 96, textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
  cGst: { width: 44, textAlign: 'right', flexShrink: 0 },
  sums: { display: 'flex', flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 20, justifyContent: 'space-between', paddingTop: 16 },
  totals: { flex: '1 1 260px', maxWidth: 360, margin: 0, display: 'grid', gap: 6, fontVariantNumeric: 'tabular-nums' },
  pair: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14 },
  total: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 18, fontWeight: 700, padding: '10px 12px', margin: '4px -12px', background: 'var(--brand-tint)', borderRadius: 'var(--radius-sm)' },
  notes: { flex: '1 1 240px', display: 'grid', gap: 6, alignContent: 'start' },
  p: { margin: 0, fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.5 },
  foot: { marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--line)' },
  footRow: { display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end', justifyContent: 'space-between' },
  footText: { flex: '1 1 240px', display: 'grid', gap: 4 },
  qr: { margin: '0 auto', display: 'grid', justifyItems: 'center', gap: 6 },
  qrCap: { fontSize: 12, color: 'var(--ink-soft)' },
  after: { textAlign: 'center', color: 'var(--ink-soft)', fontSize: 13, padding: '14px 16px 0', margin: 0 }
}
