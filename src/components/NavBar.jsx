import { useEffect, useState } from 'react'
import ShopBrand from './ShopBrand.jsx'
import { NavLink } from 'react-router-dom'
import { Home, ScanBarcode, ClipboardList, Users, LayoutGrid, LogOut } from 'lucide-react'
import { isTouchFirst } from '../lib/useMedia.js'

/**
 * The five primary destinations. MASTER.md §16.2 fixes them at five; a sixth needs product
 * approval recorded in the changelog.
 *
 * Bottom bar on phone and tablet, side bar on a computer. Same destinations, same order, so muscle
 * memory carries between a shop's counter machine and the owner's phone.
 *
 * REDONE 17 Nov (owner: "redesign the nav bar"). On a computer, a side bar with the words beside the
 * icons once the screen is wide enough (a narrow rail below 1200 px); on a phone, a floating bar lifted
 * off the edge. Where you are is a deep green tile; Sell -- the one thing a till is for -- always
 * carries the lime, so it is found without reading. The look lives in index.css (.nav-*).
 *
 * THE FOCUS RULE. A barcode scanner is a keyboard and types into whatever holds focus, so nothing
 * here may take focus from the Sell search box on mouse-over or on render. The links are reachable
 * by Tab deliberately -- a keyboard user needs them -- but nothing calls focus() and nothing
 * autofocuses. A scan that lands in a nav link is a scan the cashier does not notice losing.
 */
const TABS = [
  { to: '/', label: 'Home', Icon: Home, end: true },
  { to: '/sell', label: 'Sell', Icon: ScanBarcode, sell: true },
  { to: '/orders', label: 'Orders', Icon: ClipboardList },
  { to: '/customers', label: 'Customers', Icon: Users },
  { to: '/more', label: 'More', Icon: LayoutGrid }
]

/*
 * SIGN OUT has its own place (25 Nov, owner: it was "mixed up" squeezed beside the person's name): at the foot
 * of the side bar on a computer, under who is signed in, apart from the pages. On a phone it is in the top bar's
 * right corner and at the top of More. Not a destination, so it never sits among the five.
 */
/** The wide side bar (1200 px and up, index.css): the shop's name has 172 px there, 66 px in the narrow rail. */
function useWideRail() {
  const ask = () => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1200px)').matches
  const [wide, setWide] = useState(ask)
  useEffect(() => {
    const list = window.matchMedia?.('(min-width: 1200px)')
    const heard = () => setWide(!!list?.matches)
    list?.addEventListener?.('change', heard)
    return () => list?.removeEventListener?.('change', heard)
  }, [])
  return wide
}

export default function NavBar({ device, person, onSignOut, shopName, logoUrl }) {
  const bottom = isTouchFirst(device)
  const wideRail = useWideRail()
  return (
    <nav className={bottom ? 'nav-bottom' : 'nav-rail'} aria-label="Main">
      {!bottom && (
        <div className="nav-brand" aria-hidden="true">
          {/* 28 Dec (owner): ours and the shop's own logo, taking turns every 3 seconds. */}
          <ShopBrand className="in-rail" logoUrl={logoUrl} name={shopName} room={wideRail ? 170 : 64}>
            <span className="nav-brand-ours">
              <img src="/scaleezy-mark.svg" alt="" width="30" height="30" />
              <span className="nav-brand-text"><b>ScaleEzy</b><span>POS</span></span>
            </span>
          </ShopBrand>
        </div>
      )}
      <div className="nav-items">
        {TABS.map(({ to, label, Icon, end, sell }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `nav-item${isActive ? ' active' : ''}${sell ? ' nav-sell' : ''}`}
          >
            {({ isActive }) => (
              <>
                <span className="nav-icon">
                  <Icon size={bottom ? 20 : 19} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                </span>
                <span className="nav-label">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
      {!bottom && onSignOut && (
        <div className="nav-foot">
          {person && <span className="nav-person" title={person}>{person}</span>}
          <button type="button" className="nav-item nav-signout" onClick={onSignOut} title="Sign out: the next person picks their name and PIN">
            <span className="nav-icon"><LogOut size={19} aria-hidden="true" /></span>
            <span className="nav-label">Sign out</span>
          </button>
        </div>
      )}
    </nav>
  )
}
