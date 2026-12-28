import { cloneElement, useState } from 'react'
import { useHint } from '../lib/hints.js'
import { GST_HOW } from '../lib/gst.js'
import { Link, useOutletContext, useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { Plus } from 'lucide-react'
import { loadItems, saveItem, setLowStockAt, rupees, messageFor } from '../lib/api.js'
import StockPanel from '../components/StockPanel.jsx'
import { BackButton } from '../components/NavLinks.jsx'
import { askText } from '../components/Ask.jsx'

/**
 * The owner's item list, and the form that adds to it. POS-STAND-003.
 *
 * A shop that does not use Inventory had no way to put an item in the till except a spreadsheet,
 * which is a strange thing to ask of someone who wants to sell one saree. This is that spreadsheet,
 * one row at a time, and it goes through the same checks -- so a price typed here and a price
 * uploaded cannot be validated differently.
 *
 * ONE CODE, ONE ITEM. Typing a code that is already there corrects it rather than being refused:
 * correcting a price is the second most common reason to open this screen, and sending someone to
 * a spreadsheet to fix a typo is how they stop using the till.
 *
 * SWITCHED-OFF ITEMS ARE SHOWN. They are the ones somebody came here to fix. The sell screen is the
 * place that hides them.
 */

const EMPTY = { code: '', name: '', price: '', gst: '5', hsn: '', barcode: '', sku: '', qty: '', colour: '', size: '', group: '', active: true }

export default function Items() {
  const { shop } = useOutletContext() ?? {}
  const [q, setQ] = useState('')
  // Standalone stock (28 Oct): all items, the low ones, or the ones out; and whose stock panel is open.
  const [stock, setStock] = useState('')
  const [open, setOpen] = useState(null)
  // "Add an item" on an empty Sell screen opens straight on the form.
  const [form, setForm] = useState(useLocation().state?.add ? { ...EMPTY } : null)
  const [busy, setBusy] = useState(false)
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['items', q, stock],
    queryFn: () => loadItems(q, stock)
  })

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const saved = await saveItem({
        ...form,
        // Blank means "not given", not "empty": the server leaves out what it was not sent, so a
        // correction that mentions only the price keeps the HSN and the barcode.
        ...Object.fromEntries(Object.entries(form).filter(([, v]) => String(v).trim() !== ''))
      })
      toast.success(saved.added ? `${saved.item.name} added.` : `${saved.item.name} updated.`)
      ;(saved.notes ?? []).forEach(n => toast(n, { duration: 6000 }))
      setForm(null)
      queryClient.invalidateQueries({ queryKey: ['items'] })
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  async function changeLow() {
    // The till's own question box, not the browser's prompt (3 Dec: the one native pop-up left on the screens).
    const typed = await askText('When is an item running low?', String(data.lowStockAt ?? 2), {
      note: 'An item shows as low when this many or fewer are left.',
      inputMode: 'numeric',
      confirmLabel: 'Save'
    })
    if (typed === null) return
    const n = Number(String(typed).trim())
    if (!String(typed).trim() || !Number.isInteger(n) || n < 0) { toast.error('Type a whole number, like 2.'); return }
    try {
      await setLowStockAt(n)
      queryClient.invalidateQueries({ queryKey: ['items'] })
    } catch (err) {
      toast.error(messageFor(err))
    }
  }

  if (isLoading) return <p style={s.muted}>Loading…</p>
  if (isError) return <p style={s.bad}>{messageFor(error)}</p>

  /*
   * A shop connected to Inventory gets its items from there. Showing a form that can only ever be
   * refused is worse than showing none, so this says where to go instead.
   */
  if (data.fromInventory) {
    return (
      <div className="screen"><BackButton />
        <h1>Items</h1>
        <p style={s.muted}>
          This shop’s items come from {shop?.boutiqueRun ? 'the Boutique app' : 'Inventory'}. Add and price them there; they
          show here by themselves within seconds. <Link to="/labels">Print barcode labels</Link> for them here.
        </p>
      </div>
    )
  }

  return (
    <div className="screen"><BackButton />
      <div className="screen-head">
        <h1>Items</h1>
        <div className="screen-actions">
          <Link to="/labels" className="btn-quiet">Print barcode labels</Link>
          {!form && (
            <button style={s.primary} onClick={() => setForm({ ...EMPTY })}>
              <Plus size={16} aria-hidden="true" /> Add item
            </button>
          )}
        </div>
      </div>
      <p style={s.muted}>
        What this till can sell. {data.total} in all{data.shown < data.total ? `, showing ${data.shown}` : ''}.
        A code that is already here is corrected, not added twice.
      </p>

      {form && (
        <form onSubmit={submit} style={s.form} aria-label="Add item">
          <Field label="Code" hint="On the tag. A scan looks this up.">
            <input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} autoFocus required />
          </Field>
          <Field label="Name" hint="As it should read on the bill.">
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
          </Field>
          <Field label="Price" hint="What the customer pays, tax included.">
            <input value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} inputMode="decimal" placeholder="1299" required />
          </Field>
          <Field label="GST %" hint="As your accountant has it. 5 for 5%.">
            <input value={form.gst} onChange={e => setForm({ ...form, gst: e.target.value })} inputMode="numeric" required />
          </Field>
          <Field label="HSN" hint="Printed on every bill line.">
            <input value={form.hsn} onChange={e => setForm({ ...form, hsn: e.target.value })} inputMode="numeric" />
          </Field>
          <Field label="Barcode" hint="If the tag has one. It must be this shop’s own.">
            <input value={form.barcode} onChange={e => setForm({ ...form, barcode: e.target.value })} inputMode="numeric" />
          </Field>
          {/* 28 Dec: a SKU scans like a barcode -- the way stickers from the shop's old software keep working. */}
          <Field label="SKU" hint="Your own code for this item, if you have one -- such as the code on stickers from your old software. Scanning it finds this item.">
            <input value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} autoComplete="off" />
          </Field>
          <Field label="How many" hint="A count to start from. The till takes pieces off as they sell.">
            <input value={form.qty} onChange={e => setForm({ ...form, qty: e.target.value })} inputMode="numeric" />
          </Field>
          <Field label="Colour"><input value={form.colour} onChange={e => setForm({ ...form, colour: e.target.value })} /></Field>
          <Field label="Size"><input value={form.size} onChange={e => setForm({ ...form, size: e.target.value })} /></Field>
          {/* 28 Oct: before, only a spreadsheet could group a design's colours and sizes or take an item off sale. */}
          <Field label="Group" hint="The same word for every colour and size of one design, like KANCHI-201. The till then offers them together.">
            <input value={form.group} onChange={e => setForm({ ...form, group: e.target.value })} />
          </Field>
          <label style={s.check}>
            <input type="checkbox" checked={form.active !== false} onChange={e => setForm({ ...form, active: e.target.checked })} />
            On sale <span style={s.hint}>Untick to stop selling it. It stays here, and its bills keep it.</span>
          </label>
          <div style={s.actions}>
            <button type="button" onClick={() => setForm(null)}>Cancel</button>
            <button type="submit" style={s.primary} disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button>
          </div>
        </form>
      )}

      <input
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Find by code, name, barcode or SKU"
        aria-label="Find an item"
        style={s.find}
      />

      <div style={s.filters} role="radiogroup" aria-label="Show">
        {[['', 'All'], ['low', `Low (${data.lowCount ?? 0})`], ['out', `Out of stock (${data.outCount ?? 0})`]].map(([k, label]) => (
          <button key={k || 'all'} type="button" role="radio" aria-checked={stock === k} onClick={() => setStock(k)} style={stock === k ? s.on : undefined}>{label}</button>
        ))}
        <span style={s.muted}>Low means {data.lowStockAt ?? 2} or fewer. <button type="button" className="btn-quiet" style={{ marginLeft: 6 }} onClick={changeLow} aria-label="Change the low-stock level">Change</button></span>
      </div>

      {data.items.length === 0
        ? <p style={s.muted}>{stock === 'out' ? 'Nothing is out of stock.' : stock === 'low' ? 'Nothing is running low.' : q ? 'Nothing matches that.' : 'No items yet. Add one, or import a list on Connections.'}</p>
        : (
          <ul style={s.list} className="card-list">
            {data.items.map((i, index) => (
              <li key={i.code} style={s.row}>
                <div style={s.detail}>
                  <b id={`item-row-${index}`}>{i.name}</b>
                  <span id={`item-row-${index}-more`} style={s.muted}>
                    {[i.code, i.colour, i.size, i.group ? `group ${i.group}` : null].filter(Boolean).join(' · ')}
                    {i.hsn ? ` · HSN ${i.hsn}` : ''}
                    {i.barcode ? ` · ${i.barcode}` : ''}
                    {i.sku ? ` · SKU ${i.sku}` : ''}
                  </span>
                </div>
                <div style={s.right}>
                  <b>{rupees(i.pricePaise)}</b>
                  <span style={s.muted}>
                    {i.taxSlabbed ? <SlabRate /> : `${i.taxRate}% GST`}{i.qty === null || i.qty === undefined ? ' · not counted' : i.qty <= 0 ? ' · none left' : ` · ${i.qty} left`}
                  </span>
                </div>
                {!i.active && <span className="chip warn">not on sale</span>}
                <button
                  style={s.small}
                  // 28 Dec: every row's button said only "Change" -- a screen reader could not tell whose. Described by
                  // the row's item, so it reads "Change, Cotton saree, Maroon".
                  aria-describedby={`item-row-${index} item-row-${index}-more`}
                  onClick={() => setForm({
                    ...EMPTY, ...i,
                    price: String(i.pricePaise / 100), gst: String(i.taxRate),
                    hsn: i.hsn ?? '', barcode: i.barcode ?? '', sku: i.sku ?? '', qty: i.qty ?? '',
                    colour: i.colour ?? '', size: i.size ?? '', group: i.group ?? '', active: i.active !== false
                  })}
                >
                  Change
                </button>
                <button style={s.small} aria-expanded={open === i.code} aria-describedby={`item-row-${index} item-row-${index}-more`} onClick={() => setOpen(open === i.code ? null : i.code)}>
                  Stock
                </button>
                {open === i.code && <StockPanel item={i} />}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

/*
 * The hint is DESCRIBED, not part of the name. Inside the label it became part of the field's
 * accessible name -- "Code On the tag. A scan looks this up." -- which is a mouthful for anyone
 * using a screen reader and ambiguous for anything matching on names.
 */
function SlabRate() {
  const tr = useHint()
  return <span title={tr(GST_HOW)}>{tr('5% or 18% GST by price')}</span>
}

function Field({ label, hint: english, children }) {
  const tr = useHint()
  const hint = english && tr(english)
  const id = `f-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`
  return (
    <div style={s.field}>
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && <span id={`${id}-hint`} style={s.hint}>{hint}</span>}
    </div>
  )
}

const s = {
  page: { padding: 16, display: 'grid', gap: 12, alignContent: 'start' },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  muted: { color: 'var(--ink-soft)', fontSize: 14, margin: 0 },
  bad: { color: 'var(--bad)', margin: 16 },
  hint: { color: 'var(--ink-soft)', fontSize: 12 },
  form: {
    display: 'grid', gap: 12, padding: 16, background: 'var(--panel)',
    border: '1px solid var(--line)', borderRadius: 12,
    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))'
  },
  field: { display: 'grid', gap: 4, fontSize: 14, fontWeight: 600 },
  actions: { gridColumn: '1 / -1', display: 'flex', gap: 10, justifyContent: 'flex-end' },
  primary: { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' },
  find: { width: '100%' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 0 },
  // A row of the one list card, divided by a line -- not a box inside a box (7 Dec).
  row: {
    display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
    padding: '12px 0', borderBottom: '1px solid var(--line)'
  },
  detail: { display: 'grid', gap: 2, flex: 1, minWidth: 180 },
  right: { display: 'grid', justifyItems: 'end', gap: 2 },
  small: { minHeight: 'var(--tap)' },
  check: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, flexWrap: 'wrap' },
  filters: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  on: { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' },
}
