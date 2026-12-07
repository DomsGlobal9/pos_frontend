import { qtyText, stepOf } from '../lib/units.js'

/*
 * The bill's lines on a return or an exchange, each with how much can still come back and a stepper for how much
 * is (lifted out of ReturnFlow.jsx, engineering audit 7 Dec 2026; markup unchanged). Cut cloth the owner does not
 * take back says so instead. `s` is the screen's own style sheet.
 */
export default function ComingBack({ s, lines, pick, setQty, boutiqueRun }) {
  return (
    <ul style={s.list} className="card-list">
      {lines.map(line => {
        const qty = pick[line.saleLineId] ?? 0
        const none = line.remainingQty === 0
        // Cut cloth the owner does not take back (Inventory's tick on the product, 16 Nov).
        const kept = line.unit?.returnable === false
        return (
          <li key={line.saleLineId} style={s.line}>
            <div style={s.lineText}>
              <div style={none ? s.gone : undefined}>{line.description}</div>
              <div style={s.muted}>
                {none
                  ? 'Already returned'
                  : line.returnedQty > 0
                    ? `${qtyText(line.remainingQty, line.unit)} of ${qtyText(line.qty, line.unit)} can still come back`
                    : `${qtyText(line.qty, line.unit)} bought`}
              </div>
            </div>
            {!none && kept && (
              <span style={s.muted}>Cut cloth: not returnable. The owner can allow it on the product in {boutiqueRun ? 'the Boutique app' : 'Inventory'}.</span>
            )}
            {!none && !kept && (
              <div style={s.stepper}>
                <button type="button" aria-label={`One fewer ${line.description}`}
                  onClick={() => setQty(line.saleLineId, qty - stepOf(line.unit), line.remainingQty)} disabled={qty === 0}>−</button>
                <b style={s.qty} aria-label="Quantity coming back">{qtyText(qty, line.unit)}</b>
                <button type="button" aria-label={`One more ${line.description}`}
                  onClick={() => setQty(line.saleLineId, qty + stepOf(line.unit), line.remainingQty)} disabled={qty >= line.remainingQty}>+</button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
