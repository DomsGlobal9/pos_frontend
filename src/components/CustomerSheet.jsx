import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { findCustomerByPhone, loadOffersConsent, createCustomer, saveCustomerDetails, searchCustomers, rupees, messageFor } from '../lib/api.js'
import { readyToSuggest, nothingMatches, useSuggestKeys, SUGGEST_MAX, SUGGEST_DELAY_MS } from '../lib/suggest.js'
import useEscape from '../lib/useEscape.js'

/**
 * WF-CUST-01. POS-CUST-002, -004, -005, -006, -010.
 *
 * Adding or finding the customer, without leaving the sale.
 *
 * THE NUMBER IS THE IDENTITY, so this screen is a phone box and nothing else until a number has
 * been typed. Type it, and one of two things happens: we know them, and their name and history
 * appear; or we do not, and a name field appears with the number already captured.
 *
 * THE SKIP BUTTON IS AS IMPORTANT AS THE REST. Someone paying cash who will not give a number is
 * a normal Saturday, and a screen that makes a cashier feel they have to fill this in is a screen
 * that gets fake numbers typed into it — which is worse than no customer at all, because a fake
 * number becomes a permanent record that splits someone else's history.
 */
export default function CustomerSheet({ onPick, onSkip, onClose, needAddress = false }) {
  useEscape(onClose)
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  // A tax invoice of Rs 50,000 or more names the customer and gives their address (GST rule 46).
  const [address, setAddress] = useState('')
  const [consent, setConsent] = useState(false)
  // What Inventory says of their offers consent (21 Dec): { agreed, stopped }, or null when it does not know.
  const [inventoryOffers, setInventoryOffers] = useState(null)
  // The cashier's own tick. Never sent for somebody who already said yes there, or who asked for no messages.
  const saidYes = consent && !inventoryOffers?.agreed && !inventoryOffers?.stopped
  const [found, setFound] = useState(null)
  const [inventoryName, setInventoryName] = useState(null)
  const [searched, setSearched] = useState(false)
  const [busy, setBusy] = useState(false)
  const phoneBox = useRef(null)
  const nameBox = useRef(null)
  const useBtn = useRef(null)
  // Each look gets a number; an answer for a number the cashier has already changed is dropped.
  const asked = useRef(0)

  useEffect(() => { phoneBox.current?.focus() }, [])


  /*
   * NO "LOOK UP" BUTTON (25 Nov, owner: everything automatic, the sale must be fast). The moment the number is
   * complete -- ten digits, or with +91 or a leading 0 -- the till looks by itself. Half a number only suggests.
   * Enter still looks at once.
   */
  const complete = (() => {
    let d = phone.replace(/\D/g, '')
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
    return /^[6-9]\d{9}$/.test(d)
  })()
  useEffect(() => {
    if (!complete || searched) return undefined
    const t = setTimeout(() => look(), 120)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, complete, searched])

  /*
   * SUGGESTIONS AS THEY TYPE (7 Dec, owner via Inventory: "even entering half a number, it should suggest").
   * From 4 digits of the number -- anywhere in it -- or 2 letters of a name, up to 8 known customers under the
   * box. Picking one is the same as finding them by their full number. The full-number look below still runs.
   */
  const [suggestions, setSuggestions] = useState([])
  const [suggestedFor, setSuggestedFor] = useState(null)
  const suggestSeq = useRef(0)
  useEffect(() => {
    const q = phone.trim()
    const mine = ++suggestSeq.current
    if (searched || complete || !readyToSuggest(q)) { setSuggestions([]); setSuggestedFor(null); return undefined }
    const t = setTimeout(async () => {
      try {
        const list = await searchCustomers(q)
        if (mine !== suggestSeq.current) return
        setSuggestions((Array.isArray(list) ? list : list?.customers ?? []).slice(0, SUGGEST_MAX))
        setSuggestedFor(q)
      } catch { /* the full-number look still works; a failed suggestion stays quiet */ }
    }, SUGGEST_DELAY_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, searched])
  function pickSuggestion(customer) {
    asked.current++
    suggestSeq.current++
    setSuggestions([])
    setSuggestedFor(null)
    setPhone(customer.phoneDisplay ?? customer.phone ?? '')
    setInventoryName(null)
    setFound(customer)
    setSearched(true)
    setBusy(false)
  }
  const suggestKeys = useSuggestKeys(suggestions.length, i => pickSuggestion(suggestions[i]), () => { setSuggestions([]); setSuggestedFor(null) })

  /*
   * The next move gets the cursor in the same render that shows it: Enter uses a known customer, a new one goes
   * straight to the name. Focused before the screen paints (7 Dec: a frame later, a quick Enter still landed in
   * the phone box -- found when suggestions made that frame longer).
   */
  useLayoutEffect(() => {
    if (searched) (found ? useBtn.current : nameBox.current)?.focus()
  }, [searched, found])

  async function look(event) {
    event?.preventDefault()
    if (!phone.trim()) return
    // A full look supersedes any suggestion still on its way: it can neither show nor take the focus.
    suggestSeq.current++
    setSuggestions([])
    setSuggestedFor(null)
    const mine = ++asked.current
    setBusy(true)
    // A tick belongs to the person it was made for, never to the next number typed.
    setConsent(false)
    setInventoryOffers(null)
    try {
      const answer = await findCustomerByPhone(phone)
      if (mine !== asked.current) return
      // Known only in Inventory: still new here, with Inventory's name filled in for the cashier.
      const customer = answer?.id ? answer : null
      if (!customer) setInventoryOffers(answer?.inventoryOffers ?? null)
      else if (!customer.marketingConsent) {
        // Not waited for: the customer can be used at once, and the box changes if the answer comes.
        loadOffersConsent(phone).then(o => { if (mine === asked.current) setInventoryOffers(o ?? null) }).catch(() => {})
      }
      setInventoryName(answer?.inventoryName ?? null)
      if (answer?.inventoryName) setName(answer.inventoryName)
      setFound(customer)
      setSearched(true)
    } catch (error) {
      if (mine !== asked.current) return
      // The server's phone messages are already written for a person -- "An Indian mobile number
      // starts with 6, 7, 8 or 9" -- so they go straight through.
      toast.error(messageFor(error))
      setSearched(false)
    } finally {
      if (mine === asked.current) setBusy(false)
    }
  }

  // A known customer who says yes to offers today (12 Nov, owner: consent is ticked here, at the
  // counter). Find-or-create only ever turns consent on, and tells CRM.
  async function withConsent(customer) {
    if (!saidYes || customer.marketingConsent) return customer
    const { customer: agreed } = await createCustomer({ phone, marketingConsent: true })
    return { ...customer, ...agreed }
  }

  async function useKnown() {
    setBusy(true)
    try {
      onPick(await withConsent(found))
    } catch (error) {
      toast.error(messageFor(error))
    } finally {
      setBusy(false)
    }
  }

  // A known customer with no name or address on file, on a bill that needs them: fill them in here.
  async function completeAndUse() {
    setBusy(true)
    try {
      const updated = await saveCustomerDetails(found.id, {
        ...(name.trim() && !found.name ? { name: name.trim() } : {}),
        ...(address.trim() && !found.address ? { address: address.trim() } : {})
      })
      onPick(await withConsent({ ...found, ...updated }))
    } catch (error) {
      toast.error(messageFor(error))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    try {
      const { customer } = await createCustomer({
        phone,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(address.trim() ? { address: address.trim() } : {}),
        ...(saidYes ? { marketingConsent: true } : {})
      })
      onPick(customer)
    } catch (error) {
      toast.error(messageFor(error))
    } finally {
      setBusy(false)
    }
  }

  /*
   * Only ever turned ON here. A screen without the tick is not the customer saying no —
   * it is usually nobody having asked — so nothing in the sell flow withdraws consent.
   */
  // Said yes in Inventory: shown ticked and left alone -- ticking is for the cashier asking at this bill. Replied STOP: no box at all.
  const consentTick = inventoryOffers?.stopped ? (
    <div style={s.muted}>The customer asked for no messages, so don't ask about offers.</div>
  ) : inventoryOffers?.agreed ? (
    <label style={s.check}>
      <input type="checkbox" checked disabled readOnly style={s.checkbox} aria-label="Happy to receive offers, already agreed" />
      <span>
        Happy to receive offers
        <div style={s.muted}>Already agreed.</div>
      </span>
    </label>
  ) : (
    <label style={s.check}>
      <input
        type="checkbox"
        checked={consent}
        onChange={e => setConsent(e.target.checked)}
        style={s.checkbox}
      />
      <span>
        Happy to receive offers
        <div style={s.muted}>Only tick this if you asked and they said yes.</div>
      </span>
    </label>
  )

  return (
    <div style={s.backdrop} role="dialog" data-sheet aria-label="Customer" onClick={onClose}>
      <div style={s.sheet} onClick={e => e.stopPropagation()}>
        <div style={s.head}>
          <b>Customer</b>
          <button onClick={onSkip}>Skip</button>
        </div>

        <form onSubmit={look} style={s.form}>
          <label style={s.label}>
            Phone number
            <input
              ref={phoneBox}
              inputMode="tel"
              value={phone}
              onChange={e => { asked.current++; setBusy(false); setPhone(e.target.value); setSearched(false); setFound(null); setInventoryName(null) }}
              placeholder="Mobile number, or a name"
              aria-label="Customer phone number"
              autoComplete="off"
              onKeyDown={suggestKeys.onKeyDown}
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls="customer-matches"
              aria-activedescendant={suggestKeys.active >= 0 ? `customer-match-${suggestKeys.active}` : undefined}
            />
          </label>
          {suggestions.length > 0 && (
            <ul style={s.suggestList} id="customer-matches" role="listbox" aria-label="Matching customers">
              {suggestions.map((c, index) => (
                <li key={c.id} id={`customer-match-${index}`} role="option" aria-selected={suggestKeys.active === index}>
                  <button type="button" style={{ ...s.suggestion, ...(suggestKeys.active === index ? s.suggestionActive : null) }}
                    onClick={() => pickSuggestion(c)} onMouseEnter={() => suggestKeys.setActive(index)}>
                    <span style={s.suggestName}>{c.name || 'No name yet'}</span>
                    <span style={s.muted}>Customer · {c.phoneDisplay}{c.visitCount ? ` · ${c.visitCount} ${c.visitCount === 1 ? 'visit' : 'visits'}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!searched && suggestions.length === 0 && suggestedFor && suggestedFor === phone.trim() && (
            <p style={s.muted} role="status">{nothingMatches(suggestedFor)}{/^[+\d\s\-.()]+$/.test(suggestedFor) ? '. Finish the number to add them.' : ''}</p>
          )}
          {!searched && !suggestedFor && (
            <p style={s.muted} aria-live="polite">{busy ? 'Looking…' : 'Matches show as you type. A full number finds them, or adds them.'}</p>
          )}
        </form>

        {searched && found && (
          <div style={s.known}>
            <div style={s.knownName}>{found.name || 'No name yet'}</div>
            <div style={s.muted}>{found.phoneDisplay}</div>
            {/* A business buyer: their tax invoices are made out to the business (Bill to). */}
            {found.gstin && <div style={s.muted}>Business · GSTIN {found.gstin}</div>}
            <div style={s.stats}>
              <span>{found.visitCount} {found.visitCount === 1 ? 'visit' : 'visits'}</span>
              <span>{rupees(found.lifetimeSpentPaise)} spent</span>
            </div>
            {!found.marketingConsent && consentTick}
            {needAddress && !found.gstin && (!found.name || !found.address) ? (
              <>
                <p style={s.muted}>This bill is Rs 50,000 or more: GST rules ask for their name and address on it.</p>
                {!found.name && (
                  <label style={s.label}>Name<input value={name} onChange={e => setName(e.target.value)} aria-label="Customer name" /></label>
                )}
                {!found.address && (
                  <label style={s.label}>Address<textarea value={address} onChange={e => setAddress(e.target.value)} rows={2} maxLength={300} aria-label="Customer address" /></label>
                )}
                <button style={s.primary} onClick={completeAndUse} disabled={busy || (!found.name && !name.trim()) || (!found.address && !address.trim())}>
                  {busy ? 'Saving…' : 'Save and use'}
                </button>
                <button type="button" onClick={useKnown} disabled={busy}>Use without them</button>
              </>
            ) : (
              <button ref={useBtn} style={s.primary} onClick={useKnown} disabled={busy}>
                {busy ? 'Saving…' : `Use ${found.name ? found.name.split(' ')[0] : 'this customer'}`}
              </button>
            )}
          </div>
        )}

        {searched && !found && (
          <div style={s.newOne}>
            <p style={s.muted}>
              {inventoryName ? `Known in Inventory as ${inventoryName}. First time at this till.` : 'New customer. Adding them takes one field.'}
            </p>
            <label style={s.label}>
              Name
              <input
                ref={nameBox}
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={needAddress ? 'Needed on this bill' : 'Optional'}
                aria-label="Customer name"
              />
            </label>
            {needAddress && (
              <label style={s.label}>
                Address
                <textarea value={address} onChange={e => setAddress(e.target.value)} rows={2} maxLength={300}
                  placeholder="Needed on bills of Rs 50,000 or more" aria-label="Customer address" />
              </label>
            )}
            {consentTick}
            <button style={s.primary} onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Add and use'}
            </button>
          </div>
        )}

        <p style={s.footnote}>
          A sale does not need a customer. Press Skip if they would rather not give a number.
        </p>
      </div>
    </div>
  )
}

const s = {
  backdrop: {
    position: 'fixed', inset: 0, background: 'rgba(16,24,14,0.4)',
    display: 'flex', alignItems: 'flex-end', justifyContent: 'center'
  },
  sheet: {
    background: 'var(--panel)', border: '1px solid var(--line)',
    borderRadius: '12px 12px 0 0', padding: 16, width: 460, maxWidth: '100%',
    maxHeight: '85vh', overflow: 'auto', display: 'grid', gap: 12, alignContent: 'start',
    paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))'
  },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  form: { display: 'grid', gap: 10 },
  label: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)' },
  // Suggestions under the box (7 Dec): one tap or Enter picks a known customer.
  suggestList: { listStyle: 'none', margin: '4px 0 0', padding: 0, border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', overflow: 'hidden' },
  suggestion: {
    width: '100%', display: 'grid', gap: 2, textAlign: 'left', border: 'none', borderRadius: 0, boxShadow: 'none',
    borderBottom: '1px solid var(--line)', background: 'var(--panel)', padding: '10px 12px', minHeight: 'var(--tap, 44px)', fontWeight: 400
  },
  suggestionActive: { background: 'var(--brand-tint)', boxShadow: 'inset 3px 0 0 var(--brand)' },
  suggestName: { fontWeight: 600, overflowWrap: 'anywhere' },
  known: { display: 'grid', gap: 6, padding: 12, border: '1px solid var(--line)', borderRadius: 10 },
  knownName: { fontSize: 18, fontWeight: 700 },
  stats: { display: 'flex', gap: 16, fontSize: 13, color: 'var(--ink-soft)' },
  newOne: { display: 'grid', gap: 10, padding: 12, border: '1px solid var(--line)', borderRadius: 10 },
  check: { display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', fontSize: 14 },
  checkbox: { width: 22, height: 22, minHeight: 22, marginTop: 2, flex: '0 0 auto' },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  muted: { color: 'var(--ink-soft)', fontSize: 12, fontWeight: 400 },
  footnote: { margin: 0, fontSize: 12, color: 'var(--ink-soft)', textAlign: 'center' }
}
