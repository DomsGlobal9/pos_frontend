import { useQuery } from '../lib/query.js'
import { loadAudit, messageFor, rupees } from '../lib/api.js'
import { BackButton } from '../components/NavLinks.jsx'

/**
 * Who did what. POS-CORE-010. Owner and managers only.
 *
 * The question an owner brings here is never "did someone give a discount" -- the bill shows that.
 * It is "who keeps giving them, and what reason keeps being given". So each row leads with the
 * person and the reason, and the amount comes after.
 *
 * A cashier who opens this gets one plain sentence from the server (POS-APR-006) rather than a
 * status code -- and the list itself, because it names people, is not theirs to read.
 */
const LABEL = {
  'sale.discount_over_limit': 'Discount over the limit',
  'sale.price_override': 'Price changed',
  'approval.granted': 'Manager approved',
  'approval.refused': 'Approvals locked after wrong PINs',
  'auth.pin_locked': 'PIN locked after wrong tries',
  'sale.offline_cash_over_limit': 'Offline sale over the cash limit',
  'payment.unconfirmed': 'Payment not confirmed',
  'payment.resolved': 'Payment checked',
  'bill.reprinted': 'Bill reprinted',
  'sale.completed': 'Sale',
  'return.created': 'Return',
  'exchange.created': 'Exchange',
  'store_credit.spent': 'Store credit spent',
  'shift.opened': 'Shift opened',
  'shift.closed': 'Shift closed',
  'shift.count_mismatch': "Drawer count didn't match",
  'cash.in': 'Cash in',
  'cash.out': 'Cash out',
  'day.closed': 'Day closed',
  'day.reclosed': 'Day closed again',
  'inventory.connected': 'Connected to Inventory',
  'inventory.disconnected': 'Disconnected from Inventory',
  'inventory.retried': 'Inventory sending retried',
  'inventory.resent': 'Bills sent again to Inventory',
  'inventory.skipped': 'Bill left out of Inventory',
  'inventory.catalogue_synced': 'Items refreshed from Inventory',
  'inventory.shop_moved': 'Moved to its new Inventory shop',
  /*
   * The rest of what the server actually records. Fifteen of these were missing, so the owner's
   * Activity screen showed them raw -- "shop.upi_set", "till.opened" -- next to rows in English
   * (found on the live till, 5 Oct). An unknown action still falls back to its code below, which
   * is the right last resort: it names exactly what to add here.
   */
  'till.opened': 'Till opened',
  'till.closed': 'Till closed',
  'staff.added': 'Person added',
  'staff.changed': 'Person changed',
  'device.updated': 'Device changed',
  'shop.upi_set': 'UPI ID set',
  'whatsapp.link_started': 'WhatsApp linking started',
  'whatsapp.unlinked': 'WhatsApp number unlinked',
  'module.linked': 'Linked to the Boutique app',
  'module.changed': 'POS switched on or off by ScaleEzy or the Boutique app',
  'shop.payment_methods_set': 'Ways to pay changed',
  'shop.logo_set': 'Logo changed',
  'sale.offers_applied': 'Offers applied',
  'shop.auto_send_set': 'Sending bills by itself changed',
  'items.imported': 'Items imported from a file',
  'receipt.sent': 'Bill sent to the customer',
  'receipt.failed': 'Bill did not reach the customer',
  'credit.paid_out': 'Store credit paid out in money',
  'order.handed_over_with_due': 'Kept order handed over with money still owed',
  'order.written_off': 'Balance written off as never paid',
  'api_key.created': 'Key made for your other software',
  'api_key.revoked': 'Key stopped',
  'webhook.created': 'Updates address added',
  'webhook.updated': 'Updates address changed',
  'webhook.deleted': 'Updates address removed',
  'webhook.resent': 'Update sent again',
  // 22 Oct: recorded, but shown raw until now.
  'voucher.sold': 'Gift voucher sold',
  'card_machine.added': 'Card machine added',
  'card_machine.changed': 'Card machine changed',
  'stock.received': 'Stock received',
  'stock.adjusted': 'Stock adjusted',
  'stock.counted': 'Stock counted',
  'shop.details_set': 'Shop details changed',
  'shop.idle_set': 'Sign-out-when-idle time changed',
  'customer.erased': 'Customer erased (asked by Inventory)',
  'customer.restored': 'Customer brought back',
  'customer.restore_stopped': 'Customer not brought back',
  'customer.merged': 'Customers joined (ScaleEzy CRM)',
  'customer.unmerged': 'Customers separated again (ScaleEzy CRM)',
  'customer.updated': 'Customer details changed',
  'item.added': 'Item added',
  'item.changed': 'Item changed',
  'shop.gst_registration_set': 'GST registration changed'
}

/*
 * 21 Dec: a send that FAILED was listed as "Bill sent to the customer", and so were credit notes, gift vouchers
 * and "your order is ready". The row already keeps both facts; this reads them. No `document` means a bill.
 */
const SENDS = {
  CREDIT_NOTE: ['Credit note sent to the customer', 'Credit note not sent', 'Credit note did not reach the customer'],
  GIFT_VOUCHER: ['Gift voucher sent to the buyer', 'Gift voucher not sent', 'Gift voucher did not reach the buyer'],
  ORDER_READY: ['Customer told the order is ready', 'Order message not sent', 'Order message did not reach the customer']
}
// 22 Dec: receipt.failed is WhatsApp saying, later, that one it had taken never arrived.
const labelOf = (row) => {
  if (row.action !== 'receipt.sent' && row.action !== 'receipt.failed') return LABEL[row.action] ?? row.action
  const [sent, notSent, lost] = SENDS[row.detail?.document] ?? [LABEL['receipt.sent'], 'Bill not sent', LABEL['receipt.failed']]
  return row.action === 'receipt.failed' ? lost : row.detail?.status === 'FAILED' ? notSent : sent
}

export default function Audit() {
  const { data, isLoading, isError, error } = useQuery({ queryKey: ['audit'], queryFn: loadAudit })

  return (
    <div className="screen"><BackButton />
      <div className="screen-head"><h1>Activity</h1></div>
      <p style={s.muted}>Discounts over the limit, price changes and approvals — newest first.</p>

      {isLoading && <p style={s.muted}>Loading…</p>}
      {isError && <p style={s.bad}>{messageFor(error)}</p>}
      {!isLoading && !isError && (data ?? []).length === 0 && (
        <p style={s.muted}>Nothing to show yet.</p>
      )}

      <ul style={s.list} className="card-list">
        {(data ?? []).map(row => {
          const d = row.detail ?? {}
          return (
            <li key={row.id} style={s.row} className="act-row">
              <div>
                <b>{labelOf(row)}</b>
                {row.subject && <span style={s.muted}> · {row.subject}</span>}
              </div>
              <div style={s.muted}>
                {row.actorName ?? 'Someone'}
                {d.approvedBy ? ` asked · ${d.approvedBy} approved` : d.byOwnAuthority ? ' on their own authority' : ''}
                {d.discountPaise ? ` · ${rupees(d.discountPaise)} off` : ''}
                {!d.discountPaise && d.amountPaise ? ` · ${rupees(d.amountPaise)}` : ''}
                {d.fields?.includes('creditLimitPaise') ? ` · credit allowed ${d.creditLimitPaise === null ? 'none' : rupees(d.creditLimitPaise)}` : ''}
                {d.reason ? ` · "${d.reason}"` : ''}
                {d.lockedForSeconds ? ` · ${d.wrongTries} wrong PINs typed, no approvals for ${Math.round(d.lockedForSeconds / 60)} min` : ''}
              </div>
              <div style={s.muted} className="act-when">{new Date(row.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  title: { margin: 0, fontSize: 22 },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 },
  row: { display: 'grid', gap: 2, padding: '10px 0', borderBottom: '1px solid var(--line)' },
  muted: { color: 'var(--ink-soft)', fontSize: 12, margin: 0 },
  bad: { color: 'var(--bad)', margin: 0 }
}
