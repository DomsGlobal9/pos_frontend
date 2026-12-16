import { askYesNo } from './Ask.jsx'
import { useHint } from '../lib/hints.js'
import Kbd from './Kbd.jsx'
import useEscape from '../lib/useEscape.js'
import { rupees } from '../lib/api.js'

/*
 * The Sell screen's More menu (lifted out of Till.jsx, engineering audit 7 Dec 2026; markup and order unchanged).
 * `act` carries the screen's own actions; `s` its style sheet, so the menu looks exactly as it did.
 * MORE FOR THIS BILL (redone 9 Oct, seen on a laptop): it was nine identical buttons rising from
 * the bottom, cut off below the screen, far from the More button, saying nothing about what each
 * did -- and Clear bill emptied an ₹81,500 bill at one touch. Now: a titled menu beside the
 * button on a computer (a scrolling sheet on a phone), each choice with a line saying what it
 * does, grouped, and Clear bill apart and asking first.
 */
export default function TillMore({ s, stacked, lines, totals, shop, couponCode, close, act }) {
  const MoreItem = (props) => <MoreItemOf s={s} {...props} />
  return (
    <div style={{ ...s.moreBackdrop, ...(stacked ? s.moreBackdropPhone : s.moreBackdropDesk) }} role="dialog" aria-label="More actions" onClick={() => { close(); act.refocus() }}>
      <div style={{ ...s.moreSheet, ...(stacked ? s.moreSheetPhone : s.moreSheetDesk) }} onClick={e => e.stopPropagation()}>
        <OnEscape run={() => { close(); act.refocus() }} />
        <div style={s.moreHead}>
          <b>More for this bill</b>
          <button type="button" style={s.moreClose} aria-label="Close" onClick={() => { close(); act.refocus() }}>×</button>
        </div>
        {lines.length > 0 && (
          <>
            <div style={s.moreGroup}>Price</div>
            <MoreItem label={totals.discountPaise > 0 ? 'Change discount' : 'Discount'} hint="Take an amount or a percent off the whole bill." keys="F8"
              onClick={() => { close(); act.discount() }} />
            {shop?.inventoryConnected && (
              <MoreItem label={couponCode ? `Coupon ${couponCode}` : 'Coupon code'} hint="The customer has a code from an offer."
                onClick={() => { close(); act.coupon() }} />
            )}
            <div style={s.moreGroup}>Goes home later, or paid later</div>
            <MoreItem label="Keep for customer" hint="Kept in the shop — tailor, fall and pico — with an advance." onClick={act.keep} />
            <MoreItem label="Sell on credit" hint="Goes home now, the rest is paid later (udhaar)." onClick={act.credit} />
          </>
        )}
        <div style={s.moreGroup}>Show or put aside</div>
        {lines.length > 0 && (
          <MoreItem label="Estimate" hint="A quotation to show or send — not a bill." onClick={() => { close(); act.estimate() }} />
        )}
        {lines.length > 0 && <MoreItem label="Park this bill" hint="Put it aside and bill the next customer." keys="F9" onClick={act.park} />}
        <MoreItem label="Parked bills" hint="Bring back a bill that was put aside." keys="F10" onClick={() => { close(); act.held() }} />
        {/* Only where the shop sells them (19 Oct): Inventory's switch, or not said yet (an older Inventory). */}
        {shop?.inventoryConnected && shop?.shop?.giftVouchers?.enabled !== false && (
          <>
            <div style={s.moreGroup}>Gift vouchers</div>
            <MoreItem label="Sell a gift voucher" hint="A code for an amount, spent later at any till of the shop." onClick={() => { close(); act.voucher() }} />
          </>
        )}
        {lines.length > 0 && (
          <div style={s.moreDanger}>
            <MoreItem danger label="Clear bill" hint="Take everything off. Nothing is sold."
              onClick={async () => {
                close()
                if (await askYesNo('Clear this bill?', { note: `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}, ${rupees(totals.totalPaise)}, come off. Nothing was sold.`, confirmLabel: 'Clear bill', danger: true })) act.clear()
                else act.refocus()
              }} />
          </div>
        )}
        {/* The keys, where someone looking for a quicker way will look. Not on a phone. */}
        {!stacked && (
          <p style={s.keysHint}>Keys: F2 pay · F3 search · F4 customer · F8 discount · F9 park · F10 parked bills · Esc close</p>
        )}
      </div>
    </div>
  )
}

function OnEscape({ run }) { useEscape(run); return null }

function MoreItemOf({ s, label, hint: english, onClick, danger = false, keys }) {
  const hint = useHint()(english)
  return (
    <button type="button" onClick={onClick} aria-label={label} title={hint} aria-keyshortcuts={keys}
      style={{ ...s.moreItem, ...(danger ? s.moreItemDanger : {}), ...(keys ? { position: 'relative', paddingRight: 52 } : {}) }}>
      {keys && <span style={{ position: 'absolute', right: 12, top: 12 }}><Kbd>{keys}</Kbd></span>}
      <span style={s.moreItemLabel}>{label}</span>
      <span style={s.moreItemHint} aria-hidden="true">{hint}</span>
    </button>
  )
}
