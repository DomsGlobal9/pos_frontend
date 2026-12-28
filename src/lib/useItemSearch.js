import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useQuery } from './query.js'
import { searchItems, loadScanIndex, messageFor } from './api.js'
import { isMeasured } from './units.js'
import { readyToSuggest, SUGGEST_DELAY_MS } from './suggest.js'

/*
 * The Sell screen's item box: what is typed, what it matches, and scans (lifted out of Till.jsx, engineering
 * audit 7 Dec 2026; the same rules, comments and timing). `onFound(item, searched)` puts an item on the bill --
 * the screen's own addItem, which calls `afterAdd` back; `onMiss` puts the cursor back with the text selected;
 * `paused` while money is being taken, a receipt shows, or an order is being kept.
 */
export function useItemSearch({ onFound, onMiss, paused }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  // What the last pause's search found nothing for, so the box can say so under itself (7 Dec).
  const [noMatch, setNoMatch] = useState(null)
  const [busy, setBusy] = useState(false)
  // The screen's own add, always the latest one.
  const latestAdd = useRef(onFound)
  latestAdd.current = onFound
  const addItem = (item, q) => latestAdd.current(item, q)
  const refocusSelected = () => onMiss()

  /*
   * SEARCH AS YOU TYPE, AND ADD BY ITSELF (7 Oct, asked for at the counter: "typing a code did nothing
   * until Enter"). A pause of a third of a second after typing looks the text up: names show their
   * matches straight away, and a code that is exactly one item goes into the basket on its own.
   *
   * Not when that code is also the start of longer ones -- "COT-01" while "COT-010" exists -- because
   * the cashier may only have paused halfway through the longer code. Those show as a result, and Enter
   * or a tap adds them. A scanner never waits for the pause: it ends with Enter, which runs at once.
   *
   * Never twice: if Enter is pressed while the pause's own lookup is still out, Enter waits for that
   * one rather than asking again, and does nothing more if it already added the item. Two scans of the
   * same code still add two -- each Enter is its own lookup.
   */
  const episode = useRef(0)
  const pending = useRef(null)

  /*
   * THE SCAN LIST (25 Nov, owner: "within milliseconds, like DMart's scanner"). Every item's code, barcode and SKU,
   * loaded once when the till opens and again the moment items change (the live 'items' message invalidates
   * ['items', ...]). A scan that matches exactly one item goes into the bill straight from here -- no round trip,
   * so a scanner can fire codes back to back and none waits for, or joins, another's lookup. Anything else (a
   * name, half a code, a code two items share) still asks the server.
   */
  const { data: scanList } = useQuery({ queryKey: ['items', 'scan-index'], queryFn: loadScanIndex, staleTime: 5 * 60_000, retry: 1 })
  const scanMap = useMemo(() => {
    const m = new Map()
    const put = (k, it) => { if (!k) return; const key = String(k).trim().toLowerCase(); m.set(key, [...(m.get(key) ?? []), it]) }
    for (const it of scanList?.items ?? []) {
      put(it.barcode, it)
      const own = new Set([String(it.barcode ?? '').trim().toLowerCase()])
      if (!own.has(String(it.code ?? '').trim().toLowerCase())) put(it.code, it)
      own.add(String(it.code ?? '').trim().toLowerCase())
      // 28 Dec: the sticker from the shop's old software. A SKU that is also another item's code or barcode gives
      // that key two items, so the scan asks the server and the cashier picks -- never a silent wrong piece.
      if (it.sku && !own.has(String(it.sku).trim().toLowerCase())) put(it.sku, it)
    }
    return m
  }, [scanList])
  const queryNow = useRef('')
  queryNow.current = query
  useEffect(() => {
    const q = query.trim()
    setNoMatch(null)
    // The shared rule (lib/suggest.js): 2 letters, or 4 digits for a number.
    if (!readyToSuggest(q)) { if (!q) setResults([]); return }
    if (paused) return
    const ep = episode.current
    const timer = setTimeout(async () => {
      const entry = { q, episode: ep, added: false, promise: searchItems(q) }
      pending.current = entry
      try {
        const found = await entry.promise
        if (episode.current !== ep || queryNow.current.trim() !== q) return
        if (found.exact && found.items.length === 1 && !found.prefixOfOthers) {
          entry.added = true
          addItem(found.items[0], q)
        } else {
          setResults(found.items)
          setNoMatch(found.items.length === 0 ? q : null)
        }
      } catch { /* still typing; Enter says what went wrong */ } finally {
        if (pending.current === entry) pending.current = null
      }
    }, SUGGEST_DELAY_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, paused])

  /*
   * Answers what happened, for the camera (25 Nov: it keeps scanning while items go straight in):
   * 'added' (with the item), 'measuring' or 'choose' (a choice is needed on screen), 'none' or 'error'.
   */
  async function find(event, typed, { quiet = false } = {}) {
    event?.preventDefault?.()
    const q = (typed ?? query).trim()
    if (!q) return { status: 'none' }
    // A scan of a known code: straight in, from the till's own list (milliseconds, no lookup to wait on or join).
    const local = scanMap.get(q.toLowerCase())
    if (local?.length === 1) {
      const item = local[0]
      addItem(item, q)
      return { status: isMeasured(item.unit) ? 'measuring' : 'added', item }
    }
    // The pause's lookup for this same text is already out: wait for it, and stop if it added the item.
    const joined = pending.current && pending.current.q === q && pending.current.episode === episode.current ? pending.current : null
    setBusy(true)
    try {
      const found = joined ? await joined.promise : await searchItems(q)
      if (joined?.added) return { status: 'added', item: found?.items?.[0] }
      if (found.exact && found.items.length === 1) {
        // Straight into the basket. Asking the cashier to click the only result is a click a sale,
        // all day.
        const item = found.items[0]
        addItem(item, q)
        return { status: isMeasured(item.unit) ? 'measuring' : 'added', item }
      } else if (found.items.length === 0) {
        // The box keeps what was typed: a scan that read badly is usually retyped, not re-scanned.
        if (!quiet) toast.error(`Nothing found for "${q}"`)
        setResults([])
        refocusSelected()
        return { status: 'none' }
      } else {
        setResults(found.items)
        return { status: 'choose' }
      }
    } catch (error) {
      // Same as nothing-found: the typed code stays, so the next scan must replace it, not append.
      if (!quiet) toast.error(messageFor(error))
      refocusSelected()
      return { status: 'error', message: messageFor(error) }
    } finally {
      setBusy(false)
    }
  }


  /** After an add: a new "typing episode" (a lookup started before it is about old text), and the box cleared. */
  function afterAdd(searched) {
    episode.current++
    /*
     * Clear the box only if it still holds the code that was looked up. On a slow line a scanner can
     * already be typing the NEXT code when this lookup comes back; clearing then wiped its first
     * digits, and the rest became a code nobody has -- a lost scan at a busy counter (QA-SELL-01).
     */
    setQuery(current => (searched === undefined || current.trim() === searched ? '' : current))
    setResults([])
  }

  // How many items the shop sells: null until the list is here (or when it could not be had).
  return { query, setQuery, results, setResults, noMatch, busy, find, afterAdd, itemCount: scanList?.items ? scanList.items.length : null }
}
