import { rupees } from '../lib/api.js'
import { lineTotal, unitPrice, offerOn } from '../lib/basket.js'
import { isMeasured, qtyText, stepOf, perUnitPaise } from '../lib/units.js'

/* "This bill" and how much is on it (8 Dec): the basket is a card with a name, like every list on the other screens. */
function Head({ lines, s }) {
  const items = lines.reduce((sum, l) => sum + (isMeasured(l.unit) ? 1 : l.qty), 0)
  return (
    <div style={s.basketHead}>
      <h2 style={s.basketTitle}>This bill</h2>
      <span style={s.muted}>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {items} {items === 1 ? 'item' : 'items'}</span>
    </div>
  )
}

/*
 * The bill's lines on the Sell screen (lifted out of Till.jsx, engineering audit 7 Dec 2026; markup unchanged).
 * On a tablet the basket is a list of cards, one per line -- a five-column table squeezed narrow scrolls sideways
 * and hides the line total. At the counter it stays a table, where the columns are what a cashier scans down.
 * `s` is the Sell screen's own style sheet, so the lines look exactly as they did.
 */
export default function TillBasket({ lines, stacked, offers, setQty, overridePrice, s }) {
  if (lines.length === 0) return null
  if (stacked) {
    return (
      <section style={s.basket}>
      <Head lines={lines} s={s} />
      <ul style={s.lineList} className="till-lines">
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
      </section>
    )
  }
  return (
    <section style={s.basket}>
    <Head lines={lines} s={s} />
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
              <div style={s.lineName}>{line.name}</div>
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
    </section>
  )
}
