import { rupees } from './api.js'
import { basketTotals } from './basket.js'

/*
 * THE MONEY OF A RETURN OR AN EXCHANGE, as the screen shows it before anything is saved (lifted out of
 * ReturnFlow.jsx, engineering audit 7 Dec 2026; the same arithmetic and the same words). The server works the same
 * figures out again when the return is saved: this is what the cashier is told first.
 */
export const MONEY = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', STORE_CREDIT: 'Store credit', VOUCHER: 'Back onto the gift voucher' }

/**
 * What comes back, what the new goods come to, what is given back and how it splits onto the voucher and
 * store credit -- and what, if anything, still stops the button (`problem`, in words).
 */
export function returnMoney({ exchange, selection, quote, newLines, newQuote, info, customer, method, reference, reason }) {
  // A bill paid partly in points: the points share goes back AS POINTS (Inventory does that), so only
  // the money share is refunded here (contract §10.5). On any other bill the two are the same.
  const credit = selection.length > 0 && quote ? (quote.moneyBackPaise ?? quote.totalPaise) : 0
  const pointsBack = selection.length > 0 && quote ? (quote.pointsBack ?? 0) : 0
  const newTotal = basketTotals(newLines, 0, newQuote?.byCode).totalPaise
  // Positive: the customer pays. Negative: the shop gives back. Only meaningful in an exchange.
  const difference = exchange ? newTotal - credit : -credit
  const giveBack = Math.max(0, -difference)
  const owner = info.customer ?? customer

  // --- what would stop the button, said before it is pressed -----------------------------------
  // What of this goes back onto the gift voucher(s) that paid the bill, whatever way is chosen (19 Oct).
  const ontoVoucher = Math.min(Math.max(0, giveBack), info.voucherRefundablePaise ?? 0)
  // What was paid with store credit goes back as store credit by itself (3 Dec), in Inventory's proportion --
  // the server works it out (quote.creditBackPaise) and does the same when the return is saved.
  // On an exchange the share is worked on what is LEFT after the new goods, as Inventory does (3 Dec).
  const shareOf = (x) => {
    const b = quote?.creditBasis
    if (!b || b.creditPaise <= 0 || b.wholePaise <= 0 || x <= 0) return 0
    const upTo = (v) => Math.floor((b.creditPaise * Math.max(0, Math.min(b.wholePaise, v))) / b.wholePaise)
    return Math.min(x, Math.max(0, upTo(b.beforePaise + x) - upTo(b.beforePaise)))
  }
  // An exchange of a voucher-paid bill goes the same way (Inventory records an exchange's split as sent, 3 Dec).
  const ontoCredit = method && method !== 'STORE_CREDIT' && method !== 'VOUCHER' && owner
    ? Math.min(Math.max(0, giveBack - ontoVoucher), exchange ? shareOf(giveBack) : (quote?.creditBackPaise ?? 0)) : 0
  const problem = (() => {
    if (selection.length === 0) return 'Choose what is coming back.'
    if (reason.trim().length < 3) return 'Say why it is coming back.'
    if (exchange && newLines.length === 0) return 'Choose what they are taking instead.'
    if (giveBack > 0) {
      if (!method) return exchange ? `Choose how to give back ${rupees(giveBack)}.` : 'Choose how the money goes back.'
      if ((method === 'UPI' || method === 'CARD') && !reference.trim()) return `Add the ${MONEY[method]} refund reference.`
      if (method === 'STORE_CREDIT' && !owner) return 'Add the customer, so the credit has somewhere to go.'
      // Voucher money goes back onto the voucher first, by itself (19 Oct); the chosen way covers the rest.
      if (method === 'VOUCHER' && giveBack > ontoVoucher) {
        return `${rupees(ontoVoucher)} goes back onto the gift voucher by itself. Choose how the other ${rupees(giveBack - ontoVoucher)} goes back.`
      }
      if (method !== 'STORE_CREDIT' && method !== 'VOUCHER' && giveBack - ontoVoucher - ontoCredit > info.moneyRefundablePaise) {
        return info.moneyRefundablePaise === 0
          ? 'Nothing on this bill was paid in money. Give it as store credit.'
          : `Only ${rupees(info.moneyRefundablePaise)} of this bill was paid in money. Give it as store credit.`
      }
    }
    return null
  })()
  return { credit, pointsBack, newTotal, difference, giveBack, owner, ontoVoucher, ontoCredit, problem }
}
