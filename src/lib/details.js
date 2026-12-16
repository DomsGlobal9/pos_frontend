/**
 * WHAT THE FABRIC IS (16 Dec): Inventory's details under a search match -- "Kanchipuram, Rich / grand pallu, Pure".
 * On screen only; the bill stays short (owner). The ones matching what was typed come first, so "rich pallu" shows
 * why the saree was found.
 */
export function detailsLine(details, query = '') {
  if (!Array.isArray(details) || !details.length) return ''
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean)
  const hits = (d) => words.some(w => d.value.toLowerCase().includes(w))
  return [...details.filter(hits), ...details.filter(d => !hits(d))].map(d => d.value).join(', ')
}

/** The same, as "Label: value" lines, for a tooltip. */
export const detailsTitle = (details) => (Array.isArray(details) ? details.map(d => `${d.label}: ${d.value}`).join('\n') : '')
