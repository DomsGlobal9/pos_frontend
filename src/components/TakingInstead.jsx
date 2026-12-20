import { rupees } from '../lib/api.js'
import { variantWords } from '../lib/variantWords.js'
import { offerOn } from '../lib/basket.js'
import { isMeasured, qtyText, stepOf, perUnitPaise } from '../lib/units.js'

/*
 * An exchange's new goods: find them as you type, then the list with steppers and what they come to (lifted out
 * of ReturnFlow.jsx, engineering audit 7 Dec 2026; markup unchanged). `s` is the screen's own style sheet.
 */
export default function TakingInstead({ s, query, setQuery, find, results, choose, newLines, newQuote, changeNew, newTotal }) {
  return (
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
                    {' '}{item.priceFromPaise ? variantWords(item) : [item.colour, item.size].filter(Boolean).join(' · ')}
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
  )
}
