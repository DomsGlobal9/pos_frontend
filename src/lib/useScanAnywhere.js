import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'

/*
 * A SCAN ON ANY SCREEN SELLS (8 Dec, owner: "while viewing any page, when the scanner is pointed at a barcode it
 * goes to Sell and adds it -- like DMart's red scanner"). A handheld scanner is a keyboard that types very fast
 * and presses Enter. Before this, a scan anywhere but Sell was lost: it typed into nothing, and its Enter pressed
 * whatever link or button last had focus.
 *
 * Told apart from a person by speed: at least MIN characters, each within GAP ms of the last, then Enter (or Tab,
 * which some scanners send instead). A person does not type four keys 60 ms apart; a scanner types 5 to 30.
 *
 * Where it goes, in order:
 *   - on Sell: nowhere -- Sell's own box has it (pages/Till.jsx).
 *   - into a box being typed in: that box -- a scan there is meant for it (an item's Code, a search).
 *   - a screen with its own scan box (data-scan-box: taking a piece back): into that box, wherever focus is,
 *     so a half-done return is never left for Sell.
 *   - a popup open: kept where it is, and the cashier is told -- leaving would drop what the popup was asking.
 *   - anywhere else: Sell opens and the item goes in, as if scanned there.
 */
const GAP = 60
const MIN = 4

const typingIn = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

export function useScanAnywhere({ on }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const where = useRef(pathname)
  where.current = pathname

  useEffect(() => {
    if (!on) return undefined
    let code = ''
    let last = 0
    const onKey = (e) => {
      if (where.current === '/sell' || e.ctrlKey || e.altKey || e.metaKey) { code = ''; return }
      if (typingIn(e.target)) { code = ''; return }
      const now = e.timeStamp || performance.now()
      if (e.key.length === 1) {
        code = now - last <= GAP ? code + e.key : e.key
        last = now
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && code.length >= MIN && now - last <= GAP * 2) {
        const scanned = code
        code = ''
        // The scan's Enter must not also press the button or link that happens to have focus.
        e.preventDefault()
        e.stopPropagation()
        const box = document.querySelector('input[data-scan-box]')
        if (box) {
          box.value = scanned
          box.focus()
          box.form?.requestSubmit()
          return
        }
        // The same test Sell's keys use (pages/Till.jsx): most of the till's popups are role="dialog" without aria-modal.
        if (document.querySelector('[role="dialog"], .ask-panel')) {
          toast(`Scanned ${scanned}. Close this window first, then scan it again to sell it.`, { id: 'scan-held' })
          return
        }
        navigate('/sell', { state: { scan: scanned } })
        return
      }
      if (e.key !== 'Shift') code = ''
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [on, navigate])
}
