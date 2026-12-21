import { useEffect, useRef, useState } from 'react'
import { quoteBasket, loadWallet, messageFor } from './api.js'
import { occasionBadges } from './occasions.js'

/*
 * What Inventory says about the bill on the till: its offers, and the customer's points, store credit and
 * groups. Lifted out of Till.jsx as they were (engineering audit, 7 Dec 2026), effects and timing unchanged.
 */

/**
 * THE OFFERS, asked of Inventory as the basket changes. Contract §9.
 *
 * Debounced, and the latest answer wins: a scan a second after the last must not be undone by a
 * slow reply to the earlier basket. Only an ID ever comes back here to be sent with the sale --
 * the server fetched the figures, holds them, and re-reads them at Complete, so nothing on this
 * screen can price a line. A parked bill re-quotes on recall for free: its lines change.
 *
 * No answer, any refusal, or no link: the till sells at its own prices and says so in one line.
 * An offer-less bill is never refused.
 *
 * Returns [quote, setQuote], as useState would.
 */
export function useBasketQuote({ lines, customer, couponCode, connected }) {
  // Inventory's quote for this basket (§9): the offers per code, the coupon's fate, or why there is none.
  const [quote, setQuote] = useState(null)
  const quoteSeq = useRef(0)
  useEffect(() => {
    if (!connected || lines.length === 0) { setQuote(null); return }
    const seq = ++quoteSeq.current
    const timer = setTimeout(async () => {
      try {
        const r = await quoteBasket({
          lines: lines.map(l => ({ itemId: l.id, qty: l.qty })),
          ...(customer ? { customerId: customer.id } : {}),
          ...(couponCode ? { couponCode } : {})
        })
        if (seq !== quoteSeq.current) return
        if (!r.ok) { setQuote({ failed: true, reason: r.reason }); return }
        const byCode = Object.fromEntries(
          r.quote.lines.filter(l => !l.unpriced).map(l => [l.itemCode, { qty: l.qty, discountPaise: l.discountPaise ?? 0, offers: l.offers ?? [] }])
        )
        setQuote({ id: r.quote.quoteId, byCode, coupon: r.quote.coupon ?? null, notes: r.quote.notes ?? [] })
      } catch (err) {
        if (seq === quoteSeq.current) setQuote({ failed: true, reason: messageFor(err) })
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [lines, customer, couponCode, connected])
  return [quote, setQuote]
}

/**
 * POINTS AND STORE CREDIT, read from Inventory the moment money is about to be taken (§10).
 *
 * Points are money: a figure that cannot be checked is not offered at all. Offline, or no answer,
 * the panel says so in one line and the sale goes on in cash, UPI or card. In a connected shop the
 * store credit offered is Inventory's too -- the till's own figure is only a cache of it.
 *
 * Returns the customer's groups (for the badge) and the props the payment panel takes.
 */
export function useCustomerWallet({ askingMoney, customer, connected, totalPaise }) {
  // The customer's points and store credit, from Inventory, read when the payment screen opens (§10).
  const [wallet, setWallet] = useState(null)
  useEffect(() => {
    if (!askingMoney || !customer || !connected) { setWallet(null); return }
    if (!navigator.onLine) { setWallet({ ok: false, reason: 'Points and store credit can\'t be used offline. Take the payment another way.' }); return }
    let alive = true
    setWallet(null)
    loadWallet(customer.id, totalPaise)
      .then(r => { if (alive) setWallet(r) })
      .catch(() => { if (alive) setWallet({ ok: false, reason: 'Points and store credit can\'t be used right now. Take the rest another way.' }) })
    return () => { alive = false }
    // The total is read when the panel opens, not followed: a re-ask on every keystroke would flicker the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askingMoney, customer?.id, connected])
  // Their groups in Inventory, asked once when they are added (16 Oct) -- not only at payment, where
  // the wallet is asked. A shop not connected, offline, or Inventory slow: simply no badge.
  const [groups, setGroups] = useState([])
  useEffect(() => {
    setGroups([])
    if (!customer || !connected || !navigator.onLine) return
    let alive = true
    loadWallet(customer.id, 0).then(r => { if (alive && r?.ok) setGroups([...occasionBadges(r.wallet.occasions), ...(r.wallet.groups ?? [])]) }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id, connected])
  const fromInventory = !!(connected && customer)
  const w = wallet?.ok ? wallet.wallet : null
  const walletProps = {
    creditPaise: fromInventory ? (w?.credit?.usablePaise ?? 0) : (customer?.storeCreditPaise ?? 0),
    // With the name: Inventory finds the customer by phone, so the cashier confirms it is the right person.
    points: w?.points && w.points.usablePaise > 0 ? { ...w.points, customerName: w.customerName } : null,
    walletNote: wallet && !wallet.ok ? wallet.reason
      : w?.points?.reason ?? w?.reason ?? null
  }
  return { groups, walletProps }
}
