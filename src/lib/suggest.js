import { useEffect, useState } from 'react'

/*
 * SUGGEST AS YOU TYPE, the same in every module (7 Dec 2026, owner via Inventory: "whenever I am searching for a
 * customer or anything, even entering half a number, it should suggest"). Inventory, CRM and the till share it:
 *   - starts after 2 letters, or 4 digits for a number, about 250 ms after the last key
 *   - at most 8 suggestions under the box; arrow keys move, Enter picks, Escape closes
 *   - a number is compared by its digits, anywhere in it; words by "contains", ignoring case (server side)
 *   - nothing found: one plain line, never an empty box
 */
export const SUGGEST_MAX = 8
export const SUGGEST_DELAY_MS = 250

/** Is what was typed enough to suggest from? 4 digits for a number (trunk 0 dropped), else 2 characters. */
export function readyToSuggest(text) {
  const t = String(text ?? '').trim()
  if (/^[+\d\s\-.()]+$/.test(t)) {
    let digits = t.replace(/\D/g, '')
    if (/^0[6-9]/.test(digits)) digits = digits.slice(1)
    return digits.length >= 4
  }
  return t.length >= 2
}

/** The one line shown when a search found nothing. */
export const nothingMatches = (text) => `Nothing matches '${String(text ?? '').trim()}'`

/**
 * Arrow keys, Enter and Escape for a list of suggestions under a box. Put onKeyDown on the box.
 *   count   how many suggestions are showing
 *   onPick  (index) => void, for Enter on a highlighted suggestion
 *   onClose () => void, for Escape while suggestions are showing
 * Enter with nothing highlighted is left to the box's own form, so a scan or a typed code still works.
 * Escape that closes the list goes no further: the sheet behind it stays open.
 */
export function useSuggestKeys(count, onPick, onClose) {
  const [active, setActive] = useState(-1)
  useEffect(() => { setActive(-1) }, [count])
  function onKeyDown(event) {
    if (count === 0) return
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min(count - 1, i + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(-1, i - 1)) }
    else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); onPick(active) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setActive(-1); onClose?.() }
  }
  return { active, setActive, onKeyDown }
}
