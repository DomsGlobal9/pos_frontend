import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * THE TILL'S KEYS ON EVERY SCREEN (16 Dec, owner: "when I am in another page why shortcuts are not working").
 * F2 pay, F3 search, F4 customer, F8 discount, F9 park, F10 parked bills are Sell's keys. Pressed on any other till
 * screen they open Sell and do the same there (Till.jsx reads `state.key`), so a cashier never has to go to Sell
 * first. Never behind a popup, never on Help (it has its own keys), and only once someone is at the till.
 */
export const TILL_KEYS = ['F2', 'F3', 'F4', 'F8', 'F9', 'F10']

export function useTillKeys({ on }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (!on || pathname === '/sell' || pathname.startsWith('/help')) return undefined
    const onKey = (e) => {
      if (!TILL_KEYS.includes(e.key) || e.repeat) return
      if (document.querySelector('[role="dialog"], .ask-panel')) return
      e.preventDefault()
      navigate('/sell', { state: { key: e.key } })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on, pathname, navigate])
}
