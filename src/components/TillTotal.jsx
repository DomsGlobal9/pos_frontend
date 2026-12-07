import { rupees } from '../lib/api.js'
import { isMeasured } from '../lib/units.js'

/*
 * The bill's total on the Sell screen, with what made it: offers, the coupon's fate, the discount, the rounding,
 * and how many lines and items (lifted out of Till.jsx, engineering audit 7 Dec 2026).
 *
 * 8 Dec: at the counter, the sum as a bill shows it -- the items, each thing taken off, then the total in the dark
 * card the bill screen uses, so the figure the customer is about to pay looks the same before and after. On a
 * tablet the bar under the bill has room for one line, so what was taken off rides above the total in words.
 */
export default function TillTotal({ totals, quote, lines, stacked, s }) {
  const items = lines.reduce((sum, l) => sum + (isMeasured(l.unit) ? 1 : l.qty), 0)
  const count = `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · ${items} ${items === 1 ? 'item' : 'items'}`
  const coupon = quote?.coupon && (
    <div style={quote.coupon.accepted ? s.offer : s.muted}>
      {quote.coupon.accepted ? `Code ${quote.coupon.code} applied` : (quote.coupon.reason ?? `Code ${quote.coupon.code} not accepted`)}
    </div>
  )
  const notes = (
    <>
      {coupon}
      {quote?.failed && <div style={s.muted}>Offers could not be checked</div>}
      {quote?.notes?.[0] && <div style={s.muted}>{quote.notes[0]}</div>}
    </>
  )

  if (stacked) {
    const off = [
      totals.offersPaise > 0 && `offers −${rupees(totals.offersPaise)}`,
      totals.discountPaise > 0 && `discount −${rupees(totals.discountPaise)}`,
      totals.roundOffPaise !== 0 && `rounding ${rupees(totals.roundOffPaise)}`
    ].filter(Boolean)
    return (
      <div style={{ minWidth: 0, alignSelf: 'end' }} className="till-total">
        <div style={s.totalSmall}>{['Total', ...off].join(' · ')}</div>
        <div style={{ ...s.totalValue, fontSize: 34 }} data-till-total>{rupees(totals.totalPaise)}</div>
        <div style={s.muted}>{count}</div>
        {notes}
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {lines.length > 0 && (
        <div style={s.sumRows}>
          <div style={s.sumRow}><span style={s.muted}>Items ({items})</span>{' '}<span>{rupees(totals.subtotalPaise)}</span></div>
          {totals.offersPaise > 0 && (
            <div style={{ ...s.sumRow, ...s.offer, fontSize: 14 }}><span>Offers</span>{' '}<span>−{rupees(totals.offersPaise)}</span></div>
          )}
          {totals.discountPaise > 0 && (
            <div style={s.sumRow}><span style={s.muted}>Discount</span>{' '}<span>−{rupees(totals.discountPaise)}</span></div>
          )}
          {totals.roundOffPaise !== 0 && (
            <div style={s.sumRow}><span style={s.muted}>Rounding</span>{' '}<span>{rupees(totals.roundOffPaise)}</span></div>
          )}
          {notes}
        </div>
      )}
      <div style={s.totalCard}>
        <div style={s.totalCardLabel}><span>Total</span>{' '}<span>{count}</span></div>
        <div style={s.totalCardValue} data-till-total>{rupees(totals.totalPaise)}</div>
      </div>
    </div>
  )
}
