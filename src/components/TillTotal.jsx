import { rupees } from '../lib/api.js'
import { isMeasured } from '../lib/units.js'

/*
 * The bill's total on the Sell screen, with what made it: offers, the coupon's fate, the discount, the rounding,
 * and how many lines and items (lifted out of Till.jsx, engineering audit 7 Dec 2026; markup unchanged).
 */
export default function TillTotal({ totals, quote, lines, stacked, s }) {
  return (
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
  )
}
