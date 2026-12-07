import { useState } from 'react'
import { BackLink, LinkChip } from '../components/NavLinks.jsx'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { searchCustomers, loadCustomer, saveCustomerDetails, payOutCredit, rupees, messageFor } from '../lib/api.js'
import { askText, askYesNo } from '../components/Ask.jsx'
import { newOnceKey } from '../lib/basket.js'

/**
 * WF-CUSTOMERS-01. POS-CUST-007.
 *
 * One box for a name or a number, because a shopkeeper should not have to decide which they are
 * holding before they can type it.
 *
 * NOT A CRM. What a cashier needs is who this person is and what they have bought here.
 * Segmentation, campaigns and communication history belong to CRM, which is not built yet — and
 * when it is, this screen links out to it rather than growing into it.
 */
export function Customers() {
  const [q, setQ] = useState('')

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['customers', q.trim()],
    queryFn: () => searchCustomers(q.trim()),
    placeholderData: keepPreviousData
  })

  const customers = data ?? []

  return (
    <div className="screen">
      <div className="screen-head"><h1>Customers</h1></div>

      <input
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Name or phone number"
        aria-label="Find a customer"
      />

      {isError && <p style={s.bad}>{messageFor(error)}</p>}
      {isLoading && <p style={s.muted}>Looking…</p>}

      {!isLoading && customers.length === 0 && (
        <p style={s.muted}>
          {q.trim()
            ? 'Nobody matches that.'
            : 'No customers yet. They are added during a sale — a sale never needs one.'}
        </p>
      )}

      {customers.length > 0 && (
        <div className="ltable" style={{ '--cols': 'minmax(0, 1.6fr) minmax(0, 1fr) 90px 140px' }}>
          <div className="ltable-head" aria-hidden="true">
            <span>Name</span><span>Phone</span><span className="num">Visits</span><span className="num">Spent here</span>
          </div>
          <ul>
            {customers.map(customer => (
              <li key={customer.id}>
                <Link to={`/customers/${customer.id}`} className="lrow">
                  <b>{customer.name || 'No name'}</b>
                  <span className="fold soft">{customer.phoneDisplay}</span>
                  <span className="end2 num soft">{customer.visitCount}<span className="narrow-only"> {customer.visitCount === 1 ? 'visit' : 'visits'}</span></span>
                  <span className="end num">{rupees(customer.lifetimeSpentPaise)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/*
 * A misspelt name, fixed where it shows (12 Oct: only the business-buyer form could, which no cashier
 * would open for "Lakshmi" typed "Lakhsmi"). The phone stays: it is how Inventory knows them.
 */
function ChangeName({ customer }) {
  const queryClient = useQueryClient()
  async function change() {
    const typed = await askText('Their name', customer.name ?? '', { confirmLabel: 'Save', placeholder: 'As they want it on bills' })
    if (typed === null || typed.trim() === (customer.name ?? '')) return
    try {
      await saveCustomerDetails(customer.id, { name: typed.trim() || null })
      await queryClient.invalidateQueries({ queryKey: ['customer', customer.id] })
      toast.success('Saved. Their next bills carry it.')
    } catch (err) {
      toast.error(messageFor(err))
    }
  }
  return <button type="button" className="btn-quiet" style={{ justifySelf: 'start' }} onClick={change}>{customer.name ? 'Change name' : 'Add name'}</button>
}

/**
 * CREDIT ALLOWED (15 Oct): how much this customer may owe in all before a cashier has to call a
 * manager. Empty: a manager every time, as before. Set by whoever may lend; everyone sees it.
 */
function CreditAllowed({ customer }) {
  const queryClient = useQueryClient()
  async function change() {
    const typed = await askText('Credit allowed', customer.creditLimitPaise != null ? String(customer.creditLimitPaise / 100) : '', {
      note: 'In rupees: how much they may owe in all before a cashier needs a manager. Leave it empty to ask a manager every time.',
      confirmLabel: 'Save', placeholder: 'None', inputMode: 'decimal'
    })
    if (typed === null) return
    const text = typed.trim().replace(/[₹,\s]/g, '')   // 3 Dec: the \s was written "s", dropping the letter s and keeping spaces
    const value = text === '' ? null : Number(text)
    if (value !== null && (!Number.isFinite(value) || value < 0)) { toast.error('That is not an amount.'); return }
    try {
      await saveCustomerDetails(customer.id, { creditLimitPaise: value === null ? null : Math.round(value * 100) })
      await queryClient.invalidateQueries({ queryKey: ['customer', customer.id] })
      toast.success(value === null ? 'A manager will be asked every time.' : `They may owe up to ${rupees(Math.round(value * 100))} without a manager.`)
    } catch (err) {
      toast.error(messageFor(err))
    }
  }
  return (
    <div style={s.muted}>
      Credit allowed: {customer.creditLimitPaise == null ? 'none — a manager is asked every time' : rupees(customer.creditLimitPaise)}
      {customer.mayGiveCredit && <> <button type="button" className="btn-quiet" style={{ marginLeft: 6 }} onClick={change}>Change</button></>}
    </div>
  )
}

/**
 * A business buyer: name, GSTIN and address, so their bills are tax invoices made out to them
 * (GST Rule 46) and the accountant can file them as B2B. The server checks the GSTIN's check
 * character and asks for the address with it. Bills already given keep what they were issued with.
 */
function BusinessDetails({ customer }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', gstin: '', address: '' })
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  function start() {
    setForm({ name: customer.name ?? '', gstin: customer.gstin ?? '', address: customer.address ?? '' })
    setProblem('')
    setOpen(true)
  }

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      await saveCustomerDetails(customer.id, { name: form.name || null, gstin: form.gstin || null, address: form.address || null })
      await queryClient.invalidateQueries({ queryKey: ['customer', customer.id] })
      toast.success(form.gstin ? 'Saved. Their next bills carry these details.' : 'Saved.')
      setOpen(false)
    } catch (err) {
      setProblem(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-quiet" style={{ justifySelf: 'start' }} onClick={start}>
        {customer.gstin ? 'Change business details' : 'Business buyer? Add GSTIN for tax invoices'}
      </button>
    )
  }
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  return (
    <form onSubmit={save} style={s.form} aria-label="Business details">
      <label style={s.field}>Business name<input value={form.name} onChange={set('name')} maxLength={120} /></label>
      <label style={s.field}>GSTIN<input value={form.gstin} onChange={set('gstin')} maxLength={20} placeholder="27AAPFU0939F1ZV" autoCapitalize="characters" /></label>
      <label style={s.field}>Address (printed on their bills)<textarea value={form.address} onChange={set('address')} maxLength={300} rows={3} /></label>
      {problem && <p style={s.bad} role="alert">{problem}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/**
 * WF-CUSTOMER-02. POS-CUST-008, -009, -010.
 *
 * Enough to serve the person, and a link to their bills. The "View in CRM" action (POS-CUST-013)
 * belongs here and is absent on purpose — CRM is not built, and a button that goes nowhere is
 * worse than no button.
 */
export function CustomerDetail() {
  const { id } = useParams()
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['customer', id],
    queryFn: () => loadCustomer(id)
  })

  if (isLoading) return <p style={s.state}>Loading…</p>
  if (isError) {
    return (
      <div style={s.state}>
        <p style={s.bad}>{messageFor(error)}</p>
        <Link to="/customers" style={s.muted}>Back to customers</Link>
      </div>
    )
  }

  const hasCredit = data.storeCreditPaise > 0 || data.creditHistory?.length > 0
  return (
    <div className="screen">
      <BackLink to="/customers">All customers</BackLink>

      {/* Who they are, then what they are worth to the shop, then their bills beside their account (7 Dec). */}
      <section className="panel">
        <h1 style={s.title}>{data.name || 'No name'}</h1>
        {/* The number, and beside it (or under it, on a narrow screen) the way to fix the name: no dot left hanging when it wraps. */}
        <div style={{ ...s.muted, fontSize: 14, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 6 }}>
          <span style={{ whiteSpace: 'nowrap' }}>{data.phoneDisplay}</span>
          <ChangeName customer={data} />
        </div>
        {data.gstin && <div style={s.muted}>GSTIN {data.gstin}</div>}
        {data.address && <div style={{ ...s.muted, whiteSpace: 'pre-line' }}>{data.address}</div>}
      </section>

      <div className="stat-row">
        <Tile label="Visits" value={String(data.visitCount)} />
        <Tile label="Spent here" value={rupees(data.lifetimeSpentPaise)} strong />
        {hasCredit && <Tile label="Store credit" value={data.storeCreditPaise == null ? '—' : rupees(data.storeCreditPaise)} />}
        {/* POS-CUST-011. Only when there is something -- a zero here is noise on every card. */}
        {data.owedPaise > 0 && (
          <LinkChip to="/orders" tone="warn" style={{ alignSelf: 'center', justifySelf: 'start' }}>
            Owes {rupees(data.owedPaise)}
          </LinkChip>
        )}
      </div>

      <div className="cols">
        <div>
          <section className="panel">
            <h2>Recent bills</h2>
            {data.recent.length === 0 && <p style={{ ...s.muted, fontSize: 14, margin: 0 }}>Nothing bought yet.</p>}
            {data.recent.length > 0 && (
              <div className="ltable" style={{ '--cols': 'minmax(0, 1.3fr) 70px minmax(0, 1fr) 110px', boxShadow: 'none' }}>
                <div className="ltable-head" aria-hidden="true">
                  <span>Bill</span><span className="num">Items</span><span>When</span><span className="num">Amount</span>
                </div>
                <ul>
                  {data.recent.map(sale => (
                    <li key={sale.id}>
                      <Link to={`/bills/${sale.id}`} className="lrow">
                        <span>
                          <span className="line strong">{sale.invoiceNo}</span>
                          {/* POS-CUST-015: said with the bill's number, "INV/… · returned", as the history always has. */}
                          {(sale.status === 'RETURNED' || sale.returnedPaise > 0) && (
                            <span className="line" style={{ color: 'var(--warn)', fontSize: 13 }}>
                              {sale.invoiceNo} · {sale.status === 'RETURNED' ? 'returned' : `${rupees(sale.returnedPaise)} returned`}
                            </span>
                          )}
                        </span>
                        <span className="wide-only num">{sale.itemCount}</span>
                        <span className="end2 soft">{new Date(sale.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                        <span className="end num strong">{rupees(sale.totalPaise)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <div>
          <section className="panel">
            <h2>Account</h2>
            <CreditAllowed customer={data} />
            <BusinessDetails customer={data} />
            <div style={s.muted}>
              {data.marketingConsent ? 'Happy to receive offers' : 'Has not agreed to offers'}
              {data.firstSeenAt && `, first visit ${new Date(data.firstSeenAt).toLocaleDateString('en-IN')}`}
            </div>
            {data.note && <p style={s.note}>{data.note}</p>}
          </section>

          {/* POS-CUST-012. Only when there is some, with the reason under it. */}
          {hasCredit && (
            <section className="panel">
              <h2>Store credit: {data.storeCreditPaise == null ? 'Inventory did not answer just now' : rupees(data.storeCreditPaise)}</h2>
              <ul style={s.list}>
                {data.creditHistory.map(entry => (
                  <li key={entry.id} style={s.creditRow}>
                    <span>
                      {entry.note ?? (entry.amountPaise > 0 ? 'Given' : 'Spent')}
                      {entry.documentNo && (
                        <Link to={entry.documentKind === 'CREDIT_NOTE' ? `/returns/${entry.documentId}` : `/bills/${entry.documentId}`} style={s.muted}>
                          {' '}· {entry.documentNo}
                        </Link>
                      )}
                      <span style={s.muted}> · {new Date(entry.createdAt).toLocaleDateString('en-IN')}</span>
                    </span>
                    <b>{entry.amountPaise > 0 ? '+' : '−'}{rupees(Math.abs(entry.amountPaise))}</b>
                  </li>
                ))}
              </ul>
              {data.mayPayOut && data.storeCreditPaise > 0 && <PayOut customer={data} />}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

const Tile = ({ label, value, strong }) => (
  <div className={`stat${strong ? ' strong' : ''}`}>
    <span>{label}</span>
    <b>{value}</b>
  </div>
)

const s = {
  payOut: { display: 'grid', gap: 10, marginTop: 10, padding: 12, border: '1px solid var(--line)', borderRadius: 12, background: 'var(--panel)' },
  payLabel: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)' },
  payOn: { background: 'var(--brand-tint)', borderColor: 'var(--brand-deep)', color: 'var(--brand-deep)', fontWeight: 700 },
  payNote: { margin: 0, fontSize: 13, color: 'var(--ink-soft)' },
  payGo: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  state: { padding: 16, display: 'grid', gap: 10, justifyItems: 'start' },
  title: { margin: 0, fontSize: 26, letterSpacing: '-0.02em' },
  heading: { margin: '0 0 8px', fontSize: 13, color: 'var(--ink-soft)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' },
  tiles: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  tile: { border: '1px solid var(--line)', borderRadius: 14, padding: 16, background: 'var(--panel)', boxShadow: 'var(--shadow)' },
  tileValue: { fontSize: 22, fontWeight: 700, marginTop: 2 },
  note: { margin: 0, padding: 10, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 10 },
  owes: {
    display: 'block', padding: '14px 16px', borderRadius: 14, textDecoration: 'none',
    background: 'var(--warn-tint)', color: 'var(--warn)', fontWeight: 700
  },
  // minmax(0, 1fr): one very long name no longer widens every row past a phone's edge (17 Nov).
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 },
  creditRow: {
    display: 'flex', justifyContent: 'space-between', gap: 12, padding: '6px 0',
    borderBottom: '1px solid var(--line)', fontSize: 14
  },
  row: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    minHeight: 60, padding: '8px 0', borderBottom: '1px solid var(--line)',
    textDecoration: 'none', color: 'var(--ink)'
  },
  main: { minWidth: 0, flex: '1 1 auto', overflowWrap: 'anywhere' },
  right: { textAlign: 'right', whiteSpace: 'nowrap', flex: '0 0 auto' },
  muted: { color: 'var(--ink-soft)', fontSize: 12, textDecoration: 'none' },
  bad: { color: 'var(--bad)', margin: 0 },
  form: { display: 'grid', gap: 10, padding: 14, border: '1px solid var(--line)', borderRadius: 14, background: 'var(--panel)' },
  field: { display: 'grid', gap: 4, fontSize: 13 }
}

/*
 * PAY STORE CREDIT OUT IN MONEY (3 Dec): a manager or the owner, at the till. Cash comes out of the open
 * drawer; UPI needs the reference of the money sent. A connected shop's credit is Inventory's, so Inventory
 * pays it out (until it can, the server says to do it there). One press, one pay-out.
 */
function PayOut({ customer }) {
  const { shop } = useOutletContext() ?? {}
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(String(customer.storeCreditPaise / 100))
  const [method, setMethod] = useState('CASH')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [onceKey] = useState(() => newOnceKey())
  const typed = amount.replace(/[₹,\s]/g, '')
  const paise = /^\d+(\.\d{1,2})?$/.test(typed) ? Math.round(Number(typed) * 100) : 0
  const problem = paise <= 0 ? 'Type the amount to pay out.'
    : paise > customer.storeCreditPaise ? `They have ${rupees(customer.storeCreditPaise)} of store credit.`
    : method === 'UPI' && !reference.trim() ? 'Add the UPI reference of the money sent.' : null

  async function pay() {
    const who = customer.name || customer.phoneDisplay
    if (!await askYesNo(`Pay ${rupees(paise)} of ${who}'s store credit out in ${method === 'CASH' ? 'cash' : 'UPI'}?`, {
      note: method === 'CASH' ? 'It comes out of the drawer, and their credit goes down by it.' : 'Their credit goes down by it.',
      confirmLabel: 'Pay out'
    })) return
    setBusy(true)
    try {
      const r = await payOutCredit(customer.id, { amountPaise: paise, method, reference: reference.trim() || null, onceKey, counterId: shop?.counters?.[0]?.id ?? null })
      toast.success(`Paid out ${rupees(r.paidOutPaise)}. Store credit left: ${rupees(r.balancePaise)}.`)
      setOpen(false)
      queryClient.invalidateQueries({ queryKey: ['customer'] })
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} style={{ marginTop: 8 }}>Pay out in money</button>
  return (
    <div style={s.payOut} role="group" aria-label="Pay store credit out">
      <label style={s.payLabel}>Amount (₹)
        <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount to pay out" />
      </label>
      <div role="group" aria-label="Pay out in" style={{ display: 'flex', gap: 8 }}>
        {['CASH', 'UPI'].map(m => (
          <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
            style={method === m ? s.payOn : undefined}>{m === 'CASH' ? 'Cash' : 'UPI'}</button>
        ))}
      </div>
      {method === 'UPI' && <input value={reference} onChange={e => setReference(e.target.value)} placeholder="UPI reference (UTR)" aria-label="UPI reference" />}
      {problem && <p style={s.payNote}>{problem}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={pay} disabled={!!problem || busy} style={s.payGo}>{busy ? 'Paying out…' : `Pay out ${paise > 0 ? rupees(paise) : ''}`}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </div>
  )
}
