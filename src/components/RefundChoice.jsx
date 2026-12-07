import { rupees } from '../lib/api.js'
import { MONEY } from '../lib/returnMoney.js'

/*
 * How the money goes back on a return or an exchange: the way, its reference, and what goes back by itself onto
 * the gift voucher or as store credit (lifted out of ReturnFlow.jsx, engineering audit 7 Dec 2026; markup
 * unchanged). `s` is the screen's own style sheet.
 */
export default function RefundChoice({ s, exchange, giveBack, pointsBack, quote, info, method, setMethod, reference, setReference, owner, ontoVoucher, ontoCredit, askCustomer }) {
  return (
  <section style={s.section}>
    <h2 style={s.heading}>{exchange ? `Give back ${rupees(giveBack)} as` : 'Money goes back as'}</h2>
    {pointsBack > 0 && (
      <p style={s.muted}>
        Paid partly in points: {pointsBack} points ({rupees(quote.pointsBackPaise)}) go back to the customer as points.
        Only {rupees(giveBack)} is refunded here.
      </p>
    )}
    <div style={s.choices} role="group" aria-label="Refund method">
      {info.refundMethods.map(m => (
        <button key={m} type="button" aria-pressed={method === m}
          style={{ ...s.choice, ...(method === m ? s.choiceOn : null) }}
          onClick={() => { setMethod(m); setReference('') }}>
          {MONEY[m]}
        </button>
      ))}
    </div>
    {(method === 'UPI' || method === 'CARD') && (
      <input value={reference} onChange={e => setReference(e.target.value)}
        placeholder={`${MONEY[method]} refund reference`} aria-label="Refund reference" />
    )}
    {method === 'STORE_CREDIT' && (
      owner
        ? <p style={s.muted}>Goes to {owner.name || owner.phoneMasked || owner.phoneDisplay}{owner.storeCreditPaise != null ? `, who has ${rupees(owner.storeCreditPaise)} now` : ''}.</p>
        : <button type="button" onClick={askCustomer}>+ Add customer for the credit</button>
    )}
    {ontoVoucher > 0 && (
      <p style={s.muted} role="status">
        {rupees(ontoVoucher)} goes back onto the gift voucher that paid this bill (even if it has expired since), never as cash.
        {giveBack > ontoVoucher && method && method !== 'VOUCHER' ? ` The other ${rupees(giveBack - ontoVoucher)}: ${MONEY[method].toLowerCase()}.` : ''}
      </p>
    )}
    {ontoCredit > 0 ? (
      <p style={s.muted} role="status">
        {rupees(ontoCredit)} goes back as store credit by itself, because it was paid with credit.
        {giveBack - ontoVoucher - ontoCredit > 0 ? ` The other ${rupees(giveBack - ontoVoucher - ontoCredit)}: ${MONEY[method].toLowerCase()}.` : ''}
      </p>
    ) : method && method !== 'STORE_CREDIT' && method !== 'VOUCHER' && info.moneyRefundablePaise < info.totalPaise && (
      <p style={s.muted}>Up to {rupees(info.moneyRefundablePaise)} of this bill can go back as money.</p>
    )}
  </section>
  )
}
