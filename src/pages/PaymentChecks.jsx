import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '../lib/query.js'
import toast from 'react-hot-toast'
import { loadAwaitingCheck, resolvePayment, rupees, messageFor } from '../lib/api.js'
import ApprovalSheet from '../components/ApprovalSheet.jsx'
import { askText } from '../components/Ask.jsx'
import { BackButton } from '../components/NavLinks.jsx'

const NAME = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque' }

/**
 * WF-PAY-02. POS-PAY-010, -011.
 *
 * Payments nobody is sure about yet.
 *
 * This screen is the whole reason the "not confirmed yet" option is safe to offer. A state nobody
 * ever looks at is just a quieter way of losing the money — so every unconfirmed payment lands
 * here, with the bill it belongs to, until someone settles it against the bank.
 *
 * Two answers, and both are recorded: the money arrived (with the reference that is finally
 * available), or it never did and the bill is genuinely short. There is no third option and no way
 * to make the row disappear, because a row that can be dismissed is a row that will be.
 */
export default function PaymentChecks() {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(null)
  // "Never arrived" by someone who may not do it alone: the manager's PIN, with the reason given.
  const [need, setNeed] = useState(null)
  const [approvalError, setApprovalError] = useState('')

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['awaiting-check'],
    queryFn: loadAwaitingCheck
  })

  async function settle(payment, arrived) {
    let body
    // Plain words, never BANK_TRANSFER (live 12 Oct).
    const what = NAME[payment.method] ?? payment.method
    if (arrived && (payment.method === 'CHEQUE' || payment.reference)) {
      // A cheque's number and bank, or a reference typed at the counter: nothing more to ask (live 12 Oct:
      // the box asked again for a UTR the bill already had).
      body = { arrived }
    } else if (arrived) {
      // Asked for, not demanded: the whole point is that a reference may still not exist.
      const reference = await askText(`Reference for the ${rupees(payment.amountPaise)} ${what} payment, if you have one:`, '', {
        note: payment.method === 'UPI'
          ? 'The 12-digit UTR from the bank statement or the customer UPI app. If there is none, a manager or the owner can leave it empty.'
          : payment.method === 'BANK_TRANSFER'
          ? 'The UTR from the bank statement (12 to 22 letters and numbers). If there is none, a manager or the owner can leave it empty.'
          : 'For a card: last 4 and approval code, like 4321/AB12C3. If there is none, a manager or the owner can leave it empty.',
        confirmLabel: 'It arrived'
      })
      if (reference === null) return
      body = { arrived, ...(reference.trim() ? { reference: reference.trim() } : {}) }
    } else {
      // Always a reason: this makes the customer owe the money again, on a bill already closed.
      const cheque = payment.method === 'CHEQUE'
      const why = await askText(cheque ? `Why did this ${rupees(payment.amountPaise)} cheque not clear?` : `Why do you say this ${rupees(payment.amountPaise)} ${what} payment never arrived?`, '', {
        note: cheque ? 'For example: bounced, insufficient funds. The customer will owe it again.' : 'For example: not in the bank statement. The customer will owe it again.',
        placeholder: cheque ? 'bounced, insufficient funds' : 'not in the bank statement',
        confirmLabel: cheque ? 'It bounced' : 'It never arrived',
        danger: true
      })
      if (why === null) return
      if (why.trim().length < 4) { toast.error('Write why, in a few words.'); return }
      body = { arrived, note: why.trim() }
    }
    await send(payment, body)
  }

  async function send(payment, body, approval) {
    setBusy(payment.id)
    try {
      await resolvePayment(payment.id, { ...body, ...(approval ? { approval } : {}) })
      toast.success(body.arrived ? 'Marked as received.' : payment.method === 'CHEQUE' ? 'Marked as bounced. The customer owes it again.' : 'Marked as never arrived.')
      setNeed(null)
      queryClient.invalidateQueries({ queryKey: ['awaiting-check'] })
      queryClient.invalidateQueries({ queryKey: ['bill', payment.saleId] })
    } catch (err) {
      const details = err?.response?.data?.details
      if (details?.code === 'APPROVAL_REQUIRED' && !approval) { setApprovalError(''); setNeed({ ...details, payment, body }) }
      else if (approval) setApprovalError(messageFor(err))
      else toast.error(messageFor(err))
    } finally {
      setBusy(null)
    }
  }

  const payments = data ?? []

  return (
    <div className="screen"><BackButton />
      <div className="screen-head"><h1>Payments to check</h1></div>
      <p style={s.intro}>
        These were taken without confirmation. Check each one against the bank, then say what you
        found. <b>Never ask the customer to pay again</b> — the money may already be in.
      </p>

      {isError && <p style={s.bad}>{messageFor(error)}</p>}
      {isLoading && <p style={s.muted}>Loading…</p>}

      {!isLoading && payments.length === 0 && (
        <p style={s.muted}>Nothing to check. Every payment is confirmed.</p>
      )}

      {need && (
        <ApprovalSheet
          need={need}
          error={approvalError}
          busy={busy === need.payment.id}
          initialReason={need.body.note ?? ''}
          onCancel={() => setNeed(null)}
          onApprove={(yes) => send(need.payment, { ...need.body, note: yes.reason }, yes)}
        />
      )}

      <ul style={s.list} className="card-list">
        {payments.map(payment => (
          <li key={payment.id} style={s.row}>
            <div style={s.detail}>
              <div>
                <b>{rupees(payment.amountPaise)}</b>
                <span style={s.muted}> · {NAME[payment.method] ?? payment.method}</span>
              </div>
              <div style={s.muted}>
                <Link to={`/bills/${payment.saleId}`} style={s.link}>{payment.invoiceNo}</Link>
                {' · '}{new Date(payment.createdAt).toLocaleString('en-IN')}
                {payment.reference ? ` · ${payment.reference}` : ''}
              </div>
            </div>
            <div style={s.actions} className="btn-row">
              <button
                disabled={busy === payment.id}
                onClick={() => settle(payment, true)}
              >
                {payment.method === 'CHEQUE' ? 'It cleared' : 'It arrived'}
              </button>
              <button
                disabled={busy === payment.id}
                style={s.never}
                onClick={() => settle(payment, false)}
              >
                {payment.method === 'CHEQUE' ? 'It bounced' : 'Never arrived'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  title: { margin: 0, fontSize: 22 },
  intro: { margin: 0, lineHeight: 1.6, fontSize: 14, color: 'var(--ink-soft)' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  row: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    flexWrap: 'wrap', padding: '12px 0', borderBottom: '1px solid var(--line)'
  },
  detail: { minWidth: 0 },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  never: { color: 'var(--bad)' },
  link: { color: 'var(--brand-deep)', fontWeight: 600 },
  muted: { color: 'var(--ink-soft)', fontSize: 12 },
  bad: { color: 'var(--bad)', margin: 0 }
}
