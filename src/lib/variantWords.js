/**
 * What a search row that stands for several pieces says about them (20 Dec). 2 colours x 4 sizes is
 * "2 colours · 4 sizes", never "8 colours". A server without the split counts falls back to the total.
 */
export function variantWords(item) {
  const c = item.colourCount ?? 0
  const z = item.sizeCount ?? 0
  const parts = []
  if (c > 0) parts.push(`${c} ${c === 1 ? 'colour' : 'colours'}`)
  if (z > 0) parts.push(`${z} ${z === 1 ? 'size' : 'sizes'}`)
  return parts.length ? parts.join(' · ') : `${item.variantCount} choices`
}
