import { Banknote, Smartphone, CreditCard, Landmark, FileText, Wallet, Gift, Star, Repeat, CircleDollarSign } from 'lucide-react'
import { rupees } from '../lib/api.js'

/*
 * A DOCUMENT AS A SCREEN (7 Dec, owner: "not like A4 sheets"). A bill or a credit note used to be its 80 mm
 * paper floating in a grey page. Now it is read like a screen: who and when at the top, the total in one strong
 * card, the items as a table, the money and the payments beside each other, the history under them -- and the
 * paper itself, unchanged, as a printout preview at the side. Only the paper ever prints (.no-print on the rest).
 */

/** The page: the way back, the header with its total card, then the body and the printout beside it. */
export function DocPage({ crumb, header, total, children, paper, paperNote, className = '' }) {
  return (
    <div className={`dv-page print-page ${className}`}>
      <div className="dv-wrap">
        {crumb && <div className="dv-crumb no-print">{crumb}</div>}
        <div className="dv-hero no-print">
          {header}
          {total}
        </div>
        <div className="dv-layout">
          <div className="dv-main no-print">{children}</div>
          <aside className="dv-aside" aria-label="Printout">
            <div className="dv-paper">
              <div className="dv-paper-head no-print">
                <span>Printout</span>
                {paperNote && <span className="dv-paper-note">{paperNote}</span>}
              </div>
              {paper}
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}

/** What the document is, its number and where it stands, the facts about it, and what can be done with it. */
export function DocHeader({ kind, number, chips, facts, tools }) {
  return (
    <section className="dv-id">
      <div className="dv-id-top">
        <span className="dv-kind">{kind}</span>
        <div className="dv-title">
          <h1 className="dv-number">{number}</h1>
          {chips}
        </div>
      </div>
      {facts?.length > 0 && (
        <dl className="dv-facts">
          {facts.filter(Boolean).map(f => (
            <div key={f.label} className="dv-fact">
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {tools && <div className="dv-tools">{tools}</div>}
    </section>
  )
}

/** The one strong card: the amount, and in a pill what it means now (paid, still due, change to give). */
export function TotalCard({ label, amountPaise, note, tone = 'good', extra }) {
  return (
    <section className={`dv-total ${tone}`} aria-label={label}>
      <span className="dv-total-label">{label}</span>
      <span className="dv-total-amount">{rupees(amountPaise)}</span>
      <div className="dv-total-foot">
        {note && <span className="dv-total-note">{note}</span>}
        {extra}
      </div>
    </section>
  )
}

export function Card({ title, aside, children, className = '' }) {
  return (
    <section className={`dv-card ${className}`}>
      {title && (
        <div className="dv-card-head">
          <h2>{title}</h2>
          {aside && <span className="dv-card-aside">{aside}</span>}
        </div>
      )}
      <div className="dv-card-body">{children}</div>
    </section>
  )
}

/** Lines as a table: what it is, how many, at what, and the amount. `off` is money taken off the line. */
export function ItemsTable({ rows, qtyLabel = 'Qty' }) {
  return (
    <div className="dv-items" role="table" aria-label="Items">
      <div className="dv-item dv-item-head" role="row">
        <span role="columnheader">Item</span>
        <span role="columnheader" className="num">{qtyLabel}</span>
        <span role="columnheader" className="num">Price</span>
        <span role="columnheader" className="num">Amount</span>
      </div>
      {rows.map(r => (
        <div key={r.key} className="dv-item" role="row">
          <span role="cell" className="dv-item-what">
            <span className="dv-item-name">{r.name}</span>
            {(r.sub?.length > 0 || r.off) && (
              <span className="dv-item-sub">
                {r.sub}
                {r.off && <span className="dv-off">{r.off}</span>}
              </span>
            )}
            {/* On a narrow card the quantity and price fold under the name. */}
            <span className="dv-item-fold">{r.qty} × {r.price}</span>
          </span>
          <span role="cell" className="num dv-item-qty">{r.qty}</span>
          <span role="cell" className="num dv-item-price">{r.price}</span>
          <span role="cell" className="num dv-item-amount">{r.amount}</span>
        </div>
      ))}
    </div>
  )
}

/** Label and amount rows; `strong` for the total, `soft` for a detail under the one above, `warn` for money owed. */
export function MoneyRows({ rows }) {
  return (
    <div className="dv-rows">
      {rows.filter(Boolean).map(r => (
        <div key={r.label} className={`dv-row${r.strong ? ' strong' : ''}${r.soft ? ' soft' : ''}${r.warn ? ' warn' : ''}${r.good ? ' good' : ''}`}>
          <span>{r.label}{r.hint && <small>{r.hint}</small>}</span>
          <span className="num">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

const ICON = {
  CASH: Banknote, UPI: Smartphone, CARD: CreditCard, BANK_TRANSFER: Landmark, CHEQUE: FileText, CREDIT: Wallet,
  STORE_CREDIT: Wallet, VOUCHER: Gift, POINTS: Star, EXCHANGE: Repeat
}

/** One way money came in or went back: its icon, its name, a note (a reference, a check), and the amount. */
export function MoneyLine({ method, label, note, noteTone, amount }) {
  const Icon = ICON[method] ?? CircleDollarSign
  return (
    <div className="dv-pay">
      <span className="dv-pay-icon" aria-hidden="true"><Icon size={18} /></span>
      <span className="dv-pay-what">
        <span className="dv-pay-name">{label}</span>
        {note && <span className={`dv-pay-note${noteTone ? ` ${noteTone}` : ''}`}>{note}</span>}
      </span>
      <span className="num dv-pay-amount">{amount}</span>
    </div>
  )
}
