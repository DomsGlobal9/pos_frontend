/**
 * A WhatsApp message the cashier sends from their own phone or WhatsApp Web, with the words ready.
 *
 * wa.me needs digits with the country code and no plus. Nothing to set up, no daily cap, no linked
 * number to get banned -- the shop's own WhatsApp, the way every Indian shop already talks to its
 * customers. Null when there is no number to send to, so a screen simply shows no button.
 */
export function waLink(phone, text) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (digits.length < 10) return null
  // A bare ten-digit Indian mobile gets its country code; anything else is taken as given.
  const full = digits.length === 10 ? `91${digits}` : digits
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`
}

/**
 * THE SHOP'S NUMBER HAS DROPPED (22 Dec). On 21 Dec it showed "Logged out" for a few minutes and bills quietly stopped
 * going: the till offered Share instead and said nothing, and only Settings knew. Null while it is fine, never linked
 * (that shop shares from the cashier's phone on purpose) or not known; otherwise the words for it.
 */
export function whatsappDropped(shop) {
  if (!shop?.whatsapp?.configured || shop?.shop?.autoSendBill === false) return null
  const status = shop.whatsapp.account?.status
  return status === 'LOGGED_OUT' ? 'logged out' : status === 'DISCONNECTED' ? 'disconnected' : null
}

/** Whether this shop sends each bill, credit note and the like on WhatsApp by itself (20 Dec, owner). */
export const sendsByItself = (shop) => shop?.whatsappReady === true && shop?.shop?.autoSendBill !== false

/** The pop-up when a message should have gone by itself and could not, because the number dropped. */
export const droppedSentence = (dropped, what = 'This bill') =>
  `WhatsApp is ${dropped}, so ${what.charAt(0).toLowerCase() + what.slice(1)} was not sent. Share it from this screen, and ask the owner to link WhatsApp again in Settings.`
