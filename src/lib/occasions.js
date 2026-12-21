/**
 * "Birthday today" on the customer's chip (21 Dec, from Inventory's wallet `occasions`: kind, today, inDays; never a year).
 * Today, or coming within a week; a missing field is no badge.
 */
export function occasionBadges(occasions) {
  if (!Array.isArray(occasions)) return []
  return occasions.flatMap(o => {
    const name = o?.kind === 'ANNIVERSARY' ? 'Anniversary' : o?.kind === 'BIRTHDAY' ? 'Birthday' : null
    if (!name) return []
    if (o.today === true || o.inDays === 0) return [`${name} today`]
    return Number.isInteger(o.inDays) && o.inDays > 0 && o.inDays <= 7 ? [`${name} in ${o.inDays} ${o.inDays === 1 ? 'day' : 'days'}`] : []
  })
}
