/**
 * What a bill IS under GST (backend services/shop/gst-document.ts; Inventory's own words, verbatim).
 * Fixed on the bill when it was issued -- a later change of registration never rewrites it.
 */
export const HEADING = { TAX_INVOICE: 'TAX INVOICE', BILL_OF_SUPPLY: 'BILL OF SUPPLY', RECEIPT: 'RECEIPT' }
export const COMPOSITION_DECLARATION = 'Composition taxable person, not eligible to collect tax on supplies.'
export const kindOf = (doc) => doc?.documentKind ?? 'TAX_INVOICE'

/** GST state codes (a GSTIN's first two digits) to names -- the same list as backend services/shop/gst-states.ts. */
const GST_STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory'
}
/** "Telangana (36)" from the shop's GSTIN, or null. */
export const stateOf = (gstin) => {
  const code = (gstin ?? '').trim().slice(0, 2)
  return GST_STATES[code] ? `${GST_STATES[code]} (${code})` : null
}

/** Rule 46: an unregistered customer's name and address are needed on a tax invoice of this taxable value or more. */
export const LARGE_B2C_PAISE = 5_000_000

/**
 * GST ON READYMADE CLOTHES (16 Dec, owner: "fix gst and all and add how it works wherever needed").
 *
 * The rate of a stitched piece depends on its price: 5% if ONE piece is Rs 2,500 or less before GST, 18% above
 * (from 22 Sep 2025), worked out after every discount. The server decides it (services/money pieceRate, Inventory's
 * own rule); this is the same rule for what the screen estimates, and the words the screens say -- the same words
 * Inventory's screens use.
 */
export const GST_HOW = 'Clothes: 5% if one piece is ₹2,500 or less before GST, 18% above. A discount can lower the rate. Sarees and cloth: always 5%.'

/** The rate of one piece at this price (GST included), as the server works it out. */
export function pieceRate(netPerPiecePaise, slab) {
  return Math.round(netPerPiecePaise * 100 / (100 + slab.lowRate)) <= slab.thresholdPaise ? slab.lowRate : slab.highRate
}

/** The slab an item or basket line carries, when it is a readymade garment sold by the piece. */
export const slabOf = (x) => x?.taxSlabbed && x.taxLowRate != null && x.taxHighRate != null && x.taxThresholdPaise
  ? { lowRate: x.taxLowRate, highRate: x.taxHighRate, thresholdPaise: x.taxThresholdPaise }
  : null
