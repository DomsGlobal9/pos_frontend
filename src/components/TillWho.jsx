import { User, UserPlus, X } from 'lucide-react'
import { rupees } from '../lib/api.js'
import Select from './Select.jsx'
import Kbd from './Kbd.jsx'

/*
 * Who the bill is for and who served them, on the Sell screen: the customer with what they owe or how good a
 * customer they are, their groups in Inventory, the salesperson, and the GST name-and-address note on a large bill
 * (lifted out of Till.jsx, engineering audit 7 Dec 2026; markup unchanged). `s` is the Sell screen's style sheet.
 */
export default function TillWho({ s, stacked, customer, setCustomer, groups, askCustomer, tillStaff, salesperson, setSalesperson, needsBuyer }) {
  return (
    <>
    <div style={stacked ? s.whoRow : undefined} className={stacked ? 'till-who' : undefined}>
    {/* Above the total, because it is the thing a cashier checks last before taking
        money -- and because leaving it blank has to stay effortless. */}
    <div style={stacked ? { ...s.customer, marginBottom: 0 } : s.customer}>
      {customer && !stacked ? (
        /* At the counter (8 Dec): the customer as a card -- who, then what they owe or how good a customer they are. */
        <div style={s.customerCard}>
          <span style={s.avatar} aria-hidden="true">{(customer.name || '#').trim().charAt(0).toUpperCase()}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={s.customerName}>{customer.name || customer.phoneDisplay}</div>
            {customer.name && customer.phoneDisplay && <div style={s.muted}>{customer.phoneDisplay}</div>}
            {groups.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                {groups.slice(0, 3).map(g => <span key={g} className="chip good" style={s.groupBadge}>{g}</span>)}
              </div>
            )}
            {customer.owedPaise > 0
              ? (
                <div style={{ ...s.customerFacts, color: 'var(--bad)' }} role="status">
                  Owes {rupees(customer.owedPaise)}
                  {customer.creditLimitPaise != null && ` · ${rupees(Math.max(0, customer.creditLimitPaise - customer.owedPaise))} credit left`}
                </div>
              )
              : customer.visitCount > 0 && (
                <div style={s.customerFacts}>
                  {customer.visitCount} {customer.visitCount === 1 ? 'visit' : 'visits'} · {rupees(customer.lifetimeSpentPaise)} spent
                  {customer.creditLimitPaise != null && ` · ${rupees(customer.creditLimitPaise)} credit allowed`}
                </div>
              )}
          </div>
          <button style={s.customerClear} onClick={() => setCustomer(null)} aria-label="Remove customer"><X size={16} /></button>
        </div>
      ) : customer ? (<>
        <span style={s.customerChip}>
          <User size={16} aria-hidden="true" />
          <span style={s.customerName}>{customer.name || customer.phoneDisplay}</span>
          {/* Their groups in Inventory -- VIP, Wholesale -- so the cashier knows who is at the counter (16 Oct). */}
          {groups.slice(0, 3).map(g => <span key={g} className="chip good" style={s.groupBadge}>{g}</span>)}
          <button style={s.customerClear} onClick={() => setCustomer(null)} aria-label="Remove customer"><X size={15} /></button>
        </span>
      {/* Who is at the counter (15 Oct): what they owe first, because it changes what the
          cashier does next; otherwise how good a customer they are. */}
      {customer.owedPaise > 0
        ? (
          <div style={{ ...s.customerFacts, color: 'var(--bad)' }} role="status">
            Owes {rupees(customer.owedPaise)}
            {customer.creditLimitPaise != null && ` · ${rupees(Math.max(0, customer.creditLimitPaise - customer.owedPaise))} credit left`}
          </div>
        )
        : customer.visitCount > 0 && (
          <div style={s.customerFacts}>
            {customer.visitCount} {customer.visitCount === 1 ? 'visit' : 'visits'} · {rupees(customer.lifetimeSpentPaise)} spent
            {customer.creditLimitPaise != null && ` · ${rupees(customer.creditLimitPaise)} credit allowed`}
          </div>
        )}
      </>) : (
        <button style={stacked ? s.customerAdd : { ...s.customerAdd, ...s.customerAddWide }} onClick={askCustomer} aria-keyshortcuts="F4">
          <UserPlus size={16} aria-hidden="true" /> Add customer
          {!stacked && <Kbd>F4</Kbd>}
        </button>
      )}
    </div>
    {tillStaff?.staff?.length > 0 && (
      <label style={stacked ? { ...s.servedBy, margin: 0 } : s.servedBy}>
        {/* On a phone the words go (the drop-down keeps its name for screen readers), so it fits beside Add customer. */}
        {!stacked && 'Served by'}
        <Select
          value={salesperson?.id ?? ''}
          onChange={e => {
            const p = tillStaff.staff.find(x => x.id === e.target.value)
            setSalesperson(p ? { id: p.id, name: p.name } : null)
          }}
          aria-label="Served by"
          // Never narrower than its words (seen 9 Oct: "Nobody choser" on a phone); it drops below instead.
          style={stacked ? { flex: '0 1 auto', minHeight: 40, maxWidth: 190 } : { flex: '1 0 auto' }}
        >
          <option value="">{stacked ? 'Who served?' : 'Nobody chosen'}</option>
          {tillStaff.staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>
    )}
    </div>
    {needsBuyer && (
      <div style={stacked ? { ...s.muted, gridColumn: '1 / -1' } : s.muted} role="note">
        Rs 50,000 or more: GST rules ask for the customer's name and address on this bill.{' '}
        <button type="button" className="btn-quiet" style={{ marginLeft: 4 }} onClick={askCustomer}>
          {customer ? 'Add them' : 'Add customer'}
        </button>
      </div>
    )}
    </>
  )
}
