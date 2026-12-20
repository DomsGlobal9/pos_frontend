import { useEffect, useMemo, useRef, useState } from 'react'
import useEscape from '../lib/useEscape.js'
import { rupees } from '../lib/api.js'
import UpiQr from './UpiQr.jsx'
import RazorpayQr from './RazorpayQr.jsx'
import CardMachinePay, { cancelOnce, keepRequest } from './CardMachinePay.jsx'
import { closeUpiQr, checkVoucher, messageFor } from '../lib/api.js'
import toast from 'react-hot-toast'
import { Banknote, QrCode, CreditCard, Wallet, Star, Landmark, FileText, Gift } from 'lucide-react'
import Kbd from './Kbd.jsx'
import { tellUser } from './Ask.jsx'

/**
 * WF-PAY-01. POS-PAY-001..010.
 *
 * Taking the money: cash, UPI, card, or any split across them.
 *
 * THE ONE THING THIS SCREEN MUST NOT DO is make a cashier ask a customer to pay twice. A UPI
 * transfer that has not reached the shop's phone yet may well have arrived, and a till with only
 * "paid" and "not paid" forces the cashier to either wave them off or ask again -- and asking
 * again is what makes a shop look like it is trying it on.
 *
 * So there is a third answer: "not confirmed yet". The sale completes, the customer leaves with
 * their saree, and the payment goes on a list to settle against the bank. Cash is deliberately
 * excluded from it -- cash is in the drawer or it is not, and the person holding it is standing
 * right there.
 *
 * The remaining figure drives everything. It starts as the whole bill, each row eats into it, and
 * Complete stays disabled until it is right -- the server checks the same thing, so this is a
 * courtesy rather than the control.
 *
 * THREE MODES, matching the server's:
 *
 *   EXACT    a normal sale: the whole bill, to the paisa
 *   ADVANCE  keeping goods for a customer: anything from nothing up to the bill (POS-ORD-002)
 *   COLLECT  money coming in later against a kept order: something, never more than is owed
 */
const LABELS = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', CREDIT: 'Store credit', POINTS: 'Points', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', VOUCHER: 'Gift voucher' }
// Counted only when the bank says so (10 Oct): always waits under Payment checks, never "confirmed" here.
const CLEARS_LATER = ['BANK_TRANSFER', 'CHEQUE']
const NEEDS_REFERENCE = ['UPI', 'CARD']
const ICONS = { CASH: Banknote, UPI: QrCode, CARD: CreditCard, CREDIT: Wallet, POINTS: Star, BANK_TRANSFER: Landmark, CHEQUE: FileText, VOUCHER: Gift }

const COPY = {
  EXACT: { heading: 'To pay', confirm: 'Complete sale', remaining: 'Still to pay' },
  ADVANCE: { heading: 'Bill', confirm: 'Keep for customer', remaining: 'Balance they will owe' },
  COLLECT: { heading: 'Owed', confirm: 'Take payment', remaining: 'Still owed after this' },
  // A credit sale (udhaar): an advance in every rule, but the goods go home now.
  CREDIT: { heading: 'Bill', confirm: 'Sell on credit', remaining: 'Owed on credit' }
}
// Credit and advance take the same rules: whatever is paid now, nothing included, up to the bill.
const advanceLike = (mode) => mode === 'ADVANCE' || mode === 'CREDIT'

export default function PaymentPanel({ totalPaise, enabledMethods, onCancel, onConfirm, mode = 'EXACT', creditPaise = 0, heading, confirmLabel, subtitle, upi, points = null, walletNote = null, upiQr = false, vouchers = false }) {
  // Contract §10. Points are offered only when Inventory says some can be used on THIS bill; the
  // server holds them in Inventory at Complete, so this figure is a guide and Inventory has the last word.
  const pointStep = points?.pointValuePaise ?? 100
  const pointsUsable = points?.usablePaise ?? 0
  // POS-PAY-016. Store credit is offered only when this customer has some. The server takes it
  // from their live balance, so this figure is a guide and the server has the last word.
  const methods = [
    ...(enabledMethods?.length ? enabledMethods : ['CASH', 'UPI', 'CARD']).filter(m => LABELS[m] && m !== 'CREDIT'),
    ...(creditPaise > 0 ? ['CREDIT'] : []),
    ...(pointsUsable > 0 ? ['POINTS'] : []),
    // Gift vouchers (16 Oct): held in Inventory, so only where the till is connected and online.
    ...(vouchers ? ['VOUCHER'] : [])
  ]
  const copy = COPY[mode] ?? COPY.EXACT

  // An advance starts EMPTY -- the cashier types what the customer is paying now. Defaulting it to
  // the whole bill would make a kept order silently fully paid whenever nobody noticed the field.
  const [rows, setRows] = useState(() => [blank(methods[0] ?? 'CASH', advanceLike(mode) ? 0 : totalPaise)])
  const [saving, setSaving] = useState(false)
  const firstBox = useRef(null)

  useEffect(() => { firstBox.current?.focus() }, [])

  const allocated = rows.reduce((sum, r) => sum + (toPaise(r.amount) ?? 0), 0)
  const remaining = totalPaise - allocated

  // In ADVANCE mode a row left empty -- or a 0 typed for "nothing today" (live, 8 Oct) -- is simply
  // "nothing paid now", not a mistake.
  const nothing = (r) => String(r.amount ?? '').trim() === '' || toPaise(r.amount) === 0
  const counted = advanceLike(mode) ? rows.filter(r => !nothing(r)) : rows
  const creditUsed = rows.filter(r => r.method === 'CREDIT').reduce((sum, r) => sum + (toPaise(r.amount) ?? 0), 0)
  const pointsUsed = rows.filter(r => r.method === 'POINTS').reduce((sum, r) => sum + (toPaise(r.amount) ?? 0), 0)
  // Income-tax 269ST: under ₹2,00,000 in cash on one bill. Said here too, so a sale made offline is warned.
  const cashUsed = rows.filter(r => r.method === 'CASH').reduce((sum, r) => sum + (toPaise(r.amount) ?? 0), 0)
  const problems = useMemo(() => rows.map(row => (
    advanceLike(mode) && nothing(row) ? null
      : row.method === 'CASH' && cashUsed >= 20_000_000
        ? 'The law (Income Tax, section 269ST) allows under ₹2,00,000 in cash on one bill. Take the rest by UPI or card.'
      : row.method === 'CREDIT' && creditUsed > creditPaise
        ? `Only ${rupees(creditPaise)} of store credit is available.`
        : row.method === 'POINTS' && pointsUsed > pointsUsable
          ? `Only ${rupees(pointsUsable)} in points can be used on this bill.`
          : row.method === 'POINTS' && (toPaise(row.amount) ?? 0) % pointStep !== 0
            ? `Points come in steps of ${rupees(pointStep)}.`
            : rowProblem(row)
  )), [rows, mode, cashUsed, creditUsed, creditPaise, pointsUsed, pointsUsable, pointStep])

  const amountsFit =
    mode === 'EXACT' ? remaining === 0
    : advanceLike(mode) ? remaining >= 0
    : allocated > 0 && remaining >= 0
  // A bill discounted to nothing: nothing to take, and Complete is the only thing to press.
  const free = mode === 'EXACT' && totalPaise === 0
  const canComplete = free ? !saving : amountsFit && problems.every(p => !p) && !saving

  const update = (index, patch) =>
    setRows(current => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  /*
   * A scan landing in a money box (found 9 Oct: the next saree scanned with this box open made the amount
   * 8498901234599991). Eight or more rupee digits is a crore -- never one payment at a counter -- so it is
   * a barcode. The box empties and lets go: the rest of the scan lands nowhere, and its Enter cannot
   * complete a sale with an empty amount (putting the old amount back would sell without that saree).
   */
  const money = (index, field) => e => {
    if (/^\d{8,}/.test(e.target.value)) {
      update(index, { [field]: '' })
      e.target.blur()
      toast.error('That was a barcode. To add an item, press Back first.', { id: 'scan-in-pay' })
      return
    }
    update(index, { [field]: e.target.value })
  }

  // What a row can hold on this method: store credit and points only as far as the customer has them
  // (points in whole steps). Switching a row to Points keeps no amount it could never take.
  const fit = (method, paise) => method === 'CREDIT' ? Math.min(paise, creditPaise)
    : method === 'POINTS' ? Math.floor(Math.min(paise, pointsUsable) / pointStep) * pointStep
    : paise

  function addRow() {
    // A second row starts on a different method from the first, because a split across two cash
    // payments is not a thing anyone does.
    const used = new Set(rows.map(r => r.method))
    const next = methods.find(m => !used.has(m)) ?? methods[0]
    setRows(current => [...current, blank(next, fit(next, Math.max(0, remaining)))])
  }

  const removeRow = (index) => setRows(current => current.filter((_, i) => i !== index))

  // A gift voucher is checked with Inventory before it is taken: what it is good for on this bill.
  async function checkCode(index) {
    const row = rows[index]
    update(index, { voucherBusy: true, voucherCheck: null })
    try {
      const v = await checkVoucher(row.voucherCode, totalPaise)
      const room = Math.max(0, remaining + (toPaise(row.amount) ?? 0))
      update(index, {
        voucherBusy: false, voucherCheck: v,
        ...(v.usablePaise > 0 ? { amount: String(Math.min(v.usablePaise, room) / 100), voucherCode: v.code } : {})
      })
      // 20 Dec: a blocked voucher said so twice, in red text. Once, as a pop-up.
      if (!(v.usablePaise > 0)) tellUser(v.reason ?? 'This voucher cannot be used.')
    } catch (err) {
      update(index, { voucherBusy: false })
      toast.error(messageFor(err))
    }
  }

  /*
   * A Razorpay QR the customer has just paid completes the sale by itself when nothing else is left
   * to do -- the cashier was waiting for exactly that. The server checks the payment again anyway.
   */
  const qrJustPaid = rows.some(r => r.qrId && r.qrPaid)
  useEffect(() => {
    if (qrJustPaid && canComplete && !saving) confirm()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrJustPaid])
  // The same for a card the machine has just approved (24 Oct).
  const cardJustApproved = rows.some(r => r.cardRequestId && r.cardApproved)
  useEffect(() => {
    if (cardJustApproved && canComplete && !saving) confirm()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardJustApproved])

  /*
   * Leaving while a QR is up: close it first. If the customer paid in that very moment, the panel stays
   * -- that money is this bill's, and walking away from it would leave a payment with no bill.
   */
  useEscape(() => cancel())
  async function cancel() {
    for (const [index, row] of rows.entries()) {
      if (row.qrId && !row.qrPaid) {
        const s = await closeUpiQr(row.qrId).catch(() => null)
        if (s?.status === 'PAID') {
          update(index, { qrPaid: true, reference: s.utr ?? s.paymentId ?? '' })
          return
        }
      }
      if (row.cardRequestId && !row.cardApproved) {
        const s = await cancelOnce(row.cardRequestId).catch(() => null)
        if (s?.status === 'APPROVED') {
          update(index, { cardApproved: true, cardLast4: s.last4 ?? '', approvalCode: s.approvalCode ?? '' })
          return
        }
      }
    }
    onCancel()
  }

  async function confirm(event) {
    event?.preventDefault()
    if (!canComplete) return
    setSaving(true)
    // Saved with the bill: left on the machine for the customer, not cancelled as the box closes.
    for (const row of rows) if (row.cardRequestId) keepRequest(row.cardRequestId)
    try {
      await onConfirm(free ? [] : counted.map(row => toPayment(row, pointStep)))
    } finally {
      // Stays open on failure, with everything typed still there. A save that failed must never
      // look like a sale that happened.
      setSaving(false)
    }
  }

  return (
    <div style={s.backdrop} role="dialog" aria-label="Take payment">
      {/*
        * 8 Dec: on a computer the ways to pay run down the left of each payment and what to type for it sits
        * on the right; the panel is wider so nothing needs scrolling. On a tablet it is the one narrow column
        * it always was (pay-* rules in index.css).
        */}
      <form style={s.panel} className="pay-panel" onSubmit={confirm}>
        <div style={s.head}>
          <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
            <span>{heading ?? copy.heading}</span>
            {subtitle && <span style={s.muted}>{subtitle}</span>}
          </div>
          <b style={s.big}>{rupees(totalPaise)}</b>
        </div>
        {walletNote && <p style={s.muted} role="status">{walletNote}</p>}
        {mode === 'ADVANCE' && (
          <p style={s.muted}>
            Take whatever they are paying now — nothing is fine too. The rest is collected when they
            come for it.
          </p>
        )}
        {mode === 'CREDIT' && (
          <p style={s.muted}>
            The goods go home now. Take whatever they are paying today — nothing is fine too. The rest is
            owed, and shows under Orders → Due. A cashier needs a manager to sell on credit.
          </p>
        )}

        {free && <p style={s.muted}>Nothing to pay: the bill comes to ₹0. Complete it to record the pieces going out.</p>}
        {!free && rows.map((row, index) => (
          <div key={index} style={s.block} className="pay-block">
            {rows.length > 1 && (
              <div style={s.blockHead}>
                <span style={s.muted}>Payment {index + 1}</span>
                <button type="button" style={s.remove} onClick={() => removeRow(index)} aria-label={`Remove payment ${index + 1}`}>Remove</button>
              </div>
            )}

            <div style={methods.length <= 3 ? { ...s.methods, gridTemplateColumns: `repeat(${methods.length}, minmax(0, 1fr))` } : s.methods} className="pay-methods" role="group" aria-label="Payment method">
              {methods.map(method => (
                <button
                  key={method}
                  type="button"
                  aria-pressed={row.method === method}
                  className="pay-method"
                  style={{ ...s.method, ...(row.method === method ? s.methodOn : null) }}
                  onClick={() => {
                    const was = toPaise(row.amount)
                    const now = was === null ? null : fit(method, was)
                    update(index, { method, unconfirmed: false, reference: '', cardLast4: '', approvalCode: '', chequeNo: '', bank: '', tendered: '', ...(now !== null && now !== was ? { amount: now > 0 ? String(now / 100) : '' } : {}) })
                  }}
                >
                  {(() => { const Icon = ICONS[method]; return Icon ? <Icon size={18} aria-hidden="true" className="pay-method-icon" /> : null })()}
                  {LABELS[method]}
                  {/* What the customer has to spend, beside the way to spend it. */}
                  {method === 'CREDIT' && <span className="pay-method-note" aria-hidden="true">{rupees(creditPaise)}</span>}
                  {method === 'POINTS' && <span className="pay-method-note" aria-hidden="true">{rupees(pointsUsable)}</span>}
                </button>
              ))}
            </div>

            <div className="pay-fields">

            <label style={s.label}>
              Amount
              <input
                ref={index === 0 ? firstBox : undefined}
                inputMode="decimal"
                value={row.amount}
                onChange={money(index, 'amount')}
                onFocus={e => e.target.select()}
                aria-label={`Amount for payment ${index + 1}`}
              />
            </label>

            {row.method === 'CASH' && (
              <>
                <label style={s.label}>
                  Cash handed over
                  <input
                    inputMode="decimal"
                    value={row.tendered}
                    onChange={money(index, 'tendered')}
                onFocus={e => e.target.select()}
                    placeholder="Optional"
                  />
                </label>
                <div style={s.quick}>
                  {notesAbove(toPaise(row.amount) ?? 0).map(amount => (
                    <button key={amount} type="button"
                      onClick={() => update(index, { tendered: String(amount / 100) })}>
                      {rupees(amount)}
                    </button>
                  ))}
                  <button type="button" onClick={() => update(index, { tendered: row.amount })}>
                    Exact
                  </button>
                </div>
                {changeFor(row) > 0 && (
                  <div style={{ ...s.row, ...s.change }} role="status">
                    <span>Give back</span>
                    <b style={s.big}>{rupees(changeFor(row))}</b>
                  </div>
                )}
              </>
            )}

            {/* PLAN-payments Step 2: the shop switched on UPI that confirms itself (Razorpay, in Inventory). */}
            {row.method === 'UPI' && upiQr && !row.unconfirmed && (
              <RazorpayQr
                key={`qr-${index}`}
                amountPaise={toPaise(row.amount) ?? 0}
                onChange={qr => update(index, qr ? { qrId: qr.qrId, qrPaid: qr.paid, ...(qr.paid ? { reference: qr.utr ?? '' } : {}) } : { qrId: null, qrPaid: false })}
              />
            )}
            {/* POS-PAY-012. With the shop's UPI ID set, a QR for exactly this row's amount. */}
            {row.method === 'UPI' && upi?.upiId && !row.unconfirmed && !row.qrId && (
              <UpiQr upiId={upi.upiId} name={upi.name} amountPaise={toPaise(row.amount) ?? 0} note={upi.note} />
            )}

            {row.method === 'CREDIT' && (
              <p style={s.muted}>{rupees(creditPaise)} available. It comes off their balance when the sale is saved.</p>
            )}

            {row.method === 'POINTS' && (
              <p style={s.muted}>
                {points.customerName ? `${points.customerName} has ` : ''}{points.balance} points; up to {rupees(pointsUsable)} on this bill.
                {' '}Check the name with the customer. Held in Inventory when the sale is saved.
              </p>
            )}

            {/* 24 Oct: the shop's card machine, set up in Settings. Typing the slip stays for every other machine. */}
            {row.method === 'CARD' && (!row.unconfirmed || row.cardRequestId) && (
              <CardMachinePay
                key={`card-${index}`}
                amountPaise={toPaise(row.amount) ?? 0}
                onChange={c => update(index, c ? { cardRequestId: c.cardRequestId, cardApproved: c.approved, ...(c.approved ? { cardLast4: c.last4 ?? '', approvalCode: c.approvalCode ?? '' } : {}) } : { cardRequestId: null, cardApproved: false })}
              />
            )}

            {NEEDS_REFERENCE.includes(row.method) && (
              <>
                {/* PLAN-payments Step 1: what a real reference looks like, so a made-up one is caught here. */}
                {row.method === 'UPI' && row.qrId ? null : row.method === 'UPI' ? (
                  <label style={s.label}>
                    UPI reference (12-digit UTR from the customer's app)
                    <input
                      value={row.reference}
                      onChange={e => update(index, { reference: e.target.value.replace(/[^0-9 ]/g, '').slice(0, 15) })}
                      inputMode="numeric"
                      placeholder={row.unconfirmed ? 'Add it later' : '12 digits'}
                      disabled={row.unconfirmed}
                      aria-label="UPI reference"
                    />
                  </label>
                ) : row.cardRequestId ? null : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <label style={{ ...s.label, flex: 1 }}>
                      Card last 4
                      <input
                        value={row.cardLast4}
                        onChange={e => update(index, { cardLast4: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) })}
                        inputMode="numeric"
                        placeholder={row.unconfirmed ? 'Later' : '4 digits'}
                        disabled={row.unconfirmed}
                        aria-label="Card last 4 digits"
                      />
                    </label>
                    <label style={{ ...s.label, flex: 1 }}>
                      Approval code
                      <input
                        value={row.approvalCode}
                        onChange={e => update(index, { approvalCode: e.target.value.replace(/[^0-9a-zA-Z]/g, '').toUpperCase().slice(0, 6) })}
                        placeholder={row.unconfirmed ? 'Later' : 'On the slip'}
                        disabled={row.unconfirmed}
                        aria-label="Card approval code"
                      />
                    </label>
                  </div>
                )}
                {/* The whole reason this phase exists. */}
                <label style={s.check}>
                  <input
                    type="checkbox"
                    checked={row.unconfirmed}
                    aria-label="Not confirmed yet"
                    onChange={e => update(index, { unconfirmed: e.target.checked, reference: '', cardLast4: '', approvalCode: '' })}
                    style={s.checkbox}
                  />
                  <span>
                    <b>Not confirmed yet</b>
                    <div style={s.muted}>
                      The sale is saved and the customer can go. It goes on a list to check against
                      the bank — never ask them to pay again.
                    </div>
                  </span>
                </label>
              </>
            )}

            {row.method === 'VOUCHER' && (
              <>
                <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
                  <label style={{ ...s.label, flex: 1 }}>
                    Voucher code
                    <input value={row.voucherCode} placeholder="GV-7KQ2-9XMA" aria-label="Gift voucher code" autoCapitalize="characters"
                      onChange={e => update(index, { voucherCode: e.target.value.toUpperCase().slice(0, 14), voucherCheck: null })} />
                  </label>
                  <button type="button" onClick={() => checkCode(index)} disabled={row.voucherBusy || row.voucherCode.replace(/[^A-Z0-9]/g, '').length < 8}>
                    {row.voucherBusy ? 'Checking…' : 'Check'}
                  </button>
                </div>
                {row.voucherCheck && (row.voucherCheck.usablePaise > 0 ? (
                  <p style={s.muted} role="status">
                    {rupees(row.voucherCheck.balancePaise)} on it{row.voucherCheck.buyerName ? `, from ${row.voucherCheck.buyerName}` : ''}
                    {row.voucherCheck.expiresAt ? ` · valid till ${new Date(row.voucherCheck.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
                    {' '}Held in Inventory when the sale is saved.
                  </p>
                ) : null)}
              </>
            )}

            {row.method === 'CHEQUE' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <label style={{ ...s.label, flex: 1 }}>
                  Cheque number
                  <input value={row.chequeNo} inputMode="numeric" placeholder="6 digits" aria-label="Cheque number"
                    onChange={e => update(index, { chequeNo: e.target.value.replace(/[^0-9]/g, '').slice(0, 6) })} />
                </label>
                <label style={{ ...s.label, flex: 1 }}>
                  Bank
                  <input value={row.bank} placeholder="HDFC, SBI…" aria-label="Cheque bank"
                    onChange={e => update(index, { bank: e.target.value.replace(/[^A-Za-z0-9 .@_-]/g, '').slice(0, 30) })} />
                </label>
              </div>
            )}
            {row.method === 'BANK_TRANSFER' && (
              <label style={s.label}>
                UTR from the bank (if they have it)
                <input value={row.reference} placeholder="12 to 22 letters and numbers" aria-label="Bank transfer UTR"
                  onChange={e => update(index, { reference: e.target.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 22) })} />
              </label>
            )}
            {CLEARS_LATER.includes(row.method) && (
              <p style={s.muted}>
                Counted when it {row.method === 'CHEQUE' ? 'clears' : 'arrives'}: the bill is saved and the customer can go, and
                it waits under Payment checks until you mark it.
              </p>
            )}

            {problems[index] && <p style={s.problem}>{problems[index]}</p>}
            </div>
          </div>
        ))}

        {remaining !== 0 && (
          <div style={{ ...s.row, ...s.remaining }}>
            <span>{remaining > 0 ? copy.remaining : 'Over by'}</span>
            <b>{rupees(Math.abs(remaining))}</b>
          </div>
        )}

        {remaining > 0 && rows.length < methods.length && (
          <button type="button" onClick={addRow}>Split — add another payment</button>
        )}

        <div style={s.actions}>
          <button type="button" onClick={cancel} aria-keyshortcuts="Escape" style={s.footBtn}>Back<Kbd>Esc</Kbd></button>
          <button type="submit" style={{ ...s.confirm, ...s.footBtn }} disabled={!canComplete} aria-keyshortcuts="Enter">
            {saving ? 'Saving…' : confirmLabel ?? copy.confirm}
            {!saving && <Kbd tone="on-dark">Enter</Kbd>}
          </button>
        </div>
      </form>
    </div>
  )
}

const blank = (method, amountPaise) => ({
  method,
  amount: amountPaise > 0 ? String(amountPaise / 100) : '',
  reference: '',
  qrId: null,
  qrPaid: false,
  cardRequestId: null,
  cardApproved: false,
  cardLast4: '',
  approvalCode: '',
  chequeNo: '',
  bank: '',
  tendered: '',
  unconfirmed: false,
  voucherCode: '',
  voucherCheck: null,
  voucherBusy: false
})

/** One sentence naming what is wrong with this row, or null. Mirrors the server's rules so the
 * cashier finds out before pressing Complete, not after. */
function rowProblem(row) {
  const amount = toPaise(row.amount)
  if (amount === null || amount <= 0) return 'Enter an amount.'
  if (row.method === 'CASH') {
    const tendered = toPaise(row.tendered)
    if (tendered !== null && tendered < amount) return 'That is less than the amount being paid.'
    return null
  }
  if (row.method === 'CREDIT' || row.method === 'POINTS') return null
  if (row.method === 'VOUCHER') {
    if (!row.voucherCheck) return 'Type the voucher code and press Check.'
    if (row.voucherCheck.usablePaise <= 0) return 'Use another voucher, or another way to pay.'   // the reason itself was shown once, as a pop-up
    if (amount > row.voucherCheck.usablePaise) return `Only ${rupees(row.voucherCheck.usablePaise)} of this voucher can be used.`
    return null
  }
  if (row.method === 'CHEQUE') {
    if (!/^\d{6}$/.test(row.chequeNo ?? '')) return 'Type the 6-digit cheque number.'
    if ((row.bank ?? '').trim().length < 2) return 'Type the bank the cheque is drawn on.'
    return null
  }
  if (row.method === 'BANK_TRANSFER') {
    return !row.reference || /^[A-Z0-9]{12,22}$/.test(row.reference) ? null : 'A UTR is 12 to 22 letters and numbers. Leave it empty if they do not have it.'
  }
  if (row.unconfirmed) return null
  if (row.method === 'UPI' && row.qrId) {
    return row.qrPaid ? null : 'Waiting for the customer to pay the QR — or tick "not confirmed yet" and let them go.'
  }
  if (row.method === 'UPI') {
    const utr = row.reference.replace(/\s+/g, '')
    if (!utr) return 'Add the UPI reference, or tick "not confirmed yet".'
    if (!/^\d{12}$/.test(utr)) return 'A UPI reference is the 12-digit UTR in the customer\'s UPI app.'
    return null
  }
  if (row.method === 'CARD' && row.cardRequestId) {
    return row.cardApproved ? null : 'Waiting for the card on the machine — or tick "not confirmed yet" and let them go.'
  }
  if (row.method === 'CARD') {
    if (!/^\d{4}$/.test(row.cardLast4)) return 'Type the card\'s last 4 digits from the slip, or tick "not confirmed yet".'
    if (!/^[A-Z0-9]{6}$/.test(row.approvalCode)) return 'Type the 6-character approval code from the slip.'
    return null
  }
  return null
}

function toPayment(row, pointStep = 100) {
  const amountPaise = toPaise(row.amount) ?? 0
  const tenderedPaise = toPaise(row.tendered)
  return {
    method: row.method,
    amountPaise,
    // How many points: the server asks Inventory to hold exactly these, and checks they are worth this.
    ...(row.method === 'POINTS' ? { points: Math.round(amountPaise / pointStep) } : {}),
    ...(row.method === 'CASH' && tenderedPaise !== null ? { tenderedPaise } : {}),
    // A QR payment sends only its QR: the server asks Razorpay (through Inventory) what was paid.
    ...(row.method === 'UPI' && row.qrId ? { qrId: row.qrId } : {}),
    ...(row.method === 'UPI' && !row.qrId && row.reference.trim() ? { reference: row.reference.replace(/\s+/g, '') } : {}),
    // A card sent to the machine sends only its request: the server asks the machine what was paid.
    ...(row.method === 'CARD' && row.cardRequestId ? { cardRequestId: row.cardRequestId } : {}),
    ...(row.method === 'CARD' && !row.cardRequestId && !row.unconfirmed ? { cardLast4: row.cardLast4, approvalCode: row.approvalCode } : {}),
    // "004512 / HDFC": Inventory keeps letters, digits, spaces and . / @ _ - only.
    ...(row.method === 'CHEQUE' ? { reference: `${row.chequeNo} / ${row.bank.trim()}` } : {}),
    ...(row.method === 'BANK_TRANSFER' && row.reference ? { reference: row.reference } : {}),
    // The code as Inventory confirmed it on Check.
    ...(row.method === 'VOUCHER' ? { reference: row.voucherCheck?.code ?? row.voucherCode } : {}),
    ...(NEEDS_REFERENCE.includes(row.method) && row.unconfirmed ? { unconfirmed: true } : {})
  }
}

function changeFor(row) {
  const amount = toPaise(row.amount)
  const tendered = toPaise(row.tendered)
  if (amount === null || tendered === null) return 0
  return Math.max(0, tendered - amount)
}

/** Rupees typed by a person to integer paise. Null for anything that is not a number, so the
 * caller can tell "nothing typed yet" from "zero". */
function toPaise(text) {
  // "1,299", "₹ 500": the ways a person writes rupees are understood (3 Dec), as on the voucher screen.
  const trimmed = String(text ?? '').replace(/[₹,\s]/g, '')
  if (!trimmed) return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.round(value * 100)
}

/** The notes a customer actually hands over: the next 100, 500 and 2,000 above the amount. */
function notesAbove(amountPaise) {
  const out = []
  for (const note of [10000, 50000, 200000]) {
    const up = Math.ceil(amountPaise / note) * note
    if (up > amountPaise && !out.includes(up)) out.push(up)
  }
  return out.slice(0, 3)
}

const s = {
  backdrop: {
    position: 'fixed', inset: 0, background: 'rgba(16,24,14,0.4)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    // Long splits on a short phone must still reach the Complete button.
    overflow: 'auto'
  },
  panel: {
    background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 20, boxShadow: 'var(--shadow-lift)',
    padding: 20, width: 760, maxWidth: '100%', maxHeight: '100%', overflow: 'auto',
    display: 'grid', gap: 12, alignContent: 'start'
  },
  row: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 12, borderBottom: '1px solid var(--line)' },
  footBtn: { display: 'inline-flex', alignItems: 'center', gap: 10 },
  big: { fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' },
  block: {
    display: 'grid', gap: 10, padding: 12, border: '1px solid var(--line)', borderRadius: 10
  },
  blockHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  remove: { minHeight: 36, padding: '0 10px', fontSize: 13, fontWeight: 400 },
  // A grid that wraps (10 Oct: five ways to pay pushed the box off its own left edge in one row).
  methods: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(86px, 1fr))', gap: 6 },
  method: { minHeight: 48, minWidth: 0 },
  methodOn: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  label: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)' },
  // An even row of quick amounts (17 Nov): wrapped, 'Exact' sat alone on a line of its own on a phone.
  quick: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(86px, 1fr))', gap: 8 },
  change: { alignItems: 'center', background: 'var(--good-tint)', color: 'var(--good)', borderRadius: 12, padding: '10px 16px', fontWeight: 700 },
  check: { display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' },
  checkbox: { width: 22, height: 22, minHeight: 22, marginTop: 2, flex: '0 0 auto' },
  remaining: { color: 'var(--warn)', fontWeight: 600 },
  problem: { margin: 0, color: 'var(--bad)', fontSize: 13 },
  muted: { color: 'var(--ink-soft)', fontSize: 12, fontWeight: 400 },
  /*
   * STICKY. A three-way split on a phone makes the panel taller than the screen, and measuring it
   * showed Complete sitting below the fold -- a cashier scrolls looking for the button and, worse,
   * may decide the till is stuck. MASTER.md §19 asks for a sticky primary action on phone; it
   * costs nothing on a counter machine where the panel never scrolls anyway.
   */
  actions: {
    display: 'flex', gap: 8, justifyContent: 'flex-end',
    position: 'sticky', bottom: -20, background: 'var(--panel)',
    paddingTop: 10, marginTop: -2,
    borderTop: '1px solid var(--line)'
  },
  confirm: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' }
}
