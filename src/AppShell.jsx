import { Outlet, Link, useLocation } from 'react-router-dom'
import { HelpCircle, LogOut } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from './lib/query.js'
import toast from 'react-hot-toast'
import { health, loadShop, whoAmI, loadInventoryLink, sendReceiptWhatsApp, messageFor } from './lib/api.js'
import { whatsappDropped, sendsByItself } from './lib/whatsapp.js'
import { useDevice, isTouchFirst } from './lib/useMedia.js'
import ShopBrand from './components/ShopBrand.jsx'
import NavBar from './components/NavBar.jsx'
import PhoneGate from './components/PhoneGate.jsx'
import { useTillKeys } from './lib/useTillKeys.js'
import { Suspense, useEffect, useRef, useState } from 'react'
import PageLoading from './components/PageLoading.jsx'
import ScreenBoundary from './components/ScreenBoundary.jsx'
import WaitingForInternet from './components/WaitingForInternet.jsx'
import { checkIn } from './lib/device.js'
import { applyUpdate, updateReady, tillIsIdle } from './lib/update.js'
import { useOutbox, flush, outboxItems, onSaleArrived } from './lib/outbox.js'
import { onSession, tillToken, staffToken, personOut } from './lib/session.js'
import { startLive } from './lib/live.js'
import { OpenTill, WhoAtTill } from './components/TillGate.jsx'
import './lib/useEscape.js' // Esc and Tab in popups, on every screen
import { useScanAnywhere } from './lib/useScanAnywhere.js'

/**
 * The shell every screen sits in. POS-CORE-001.
 *
 * Nav plus a thin header, and nothing else -- the screens own their own content. The shape changes
 * by device but the destinations never do:
 *
 *   phone / tablet   header on top, content, nav along the bottom where a thumb reaches
 *   desktop          nav rail on the left, content beside it
 *
 * The header carries the shop name and the honest connection state, because POS-SYNC-001/002 say a
 * user should always be able to tell whether their work is safe without going looking for it.
 */
// The shop's choice (12 Nov, Settings -> Sign out when idle): 10 minutes unless the owner chose otherwise; 0 = never.
const DEFAULT_IDLE_MINUTES = 10

export default function AppShell() {
  const device = useDevice()
  // The screen now showing: the key of the safety net around it, so going elsewhere clears a failure.
  const { pathname: screenPath } = useLocation()
  const bottomNav = isTouchFirst(device)

  const queryClient = useQueryClient()

  /*
   * Is someone at this till? POS-CORE-002.
   *
   *   ok     somebody is signed in (or, in development only, the seeded dev user answers)
   *   open   the till is closed on this device: an owner or manager opens it
   *   who    the till is open, nobody is billing: choose your name, enter your PIN
   *
   * If the server cannot be reached at all, the till carries on: sales are kept on the device
   * (Phase 11), and nobody is locked out of their own counter by a dropped line.
   */
  const [gate, setGate] = useState('checking')
  useEffect(() => {
    let alive = true
    whoAmI()
      .then(() => alive && setGate('ok'))
      .catch(err => { if (alive) setGate(err?.response?.status === 401 ? (tillToken() ? 'who' : 'open') : 'ok') })
    const off = onSession(st => {
      if (!st.tillToken) setGate('open')
      else if (!st.staffToken) setGate('who')
      else { setGate('ok'); queryClient.invalidateQueries() }
    })
    return () => { alive = false; off() }
  }, [queryClient])

  // Signed in: hear every change in this shop the moment it happens (12 Nov). lib/live.js.
  useEffect(() => (gate === 'ok' ? startLive(queryClient) : undefined), [gate, queryClient])

  // A scan on any screen opens Sell with the item in (8 Dec). Only once someone is at the till. lib/useScanAnywhere.js.
  useScanAnywhere({ on: gate === 'ok' })
  // Sell's keys on every screen (16 Dec): F2, F3, F4, F8, F9, F10 open Sell and do it there. lib/useTillKeys.js.
  useTillKeys({ on: gate === 'ok' })

  const { items: waiting } = useOutbox()
  const { data: status, isError: unreachable, refetch: recheck } = useQuery({
    queryKey: ['health'], queryFn: health, refetchInterval: 30_000, retry: false
  })
  const [online, setOnline] = useState(() => navigator.onLine)
  const { data: shop } = useQuery({ queryKey: ['shop'], queryFn: loadShop, staleTime: Infinity, enabled: gate === 'ok' })
  /*
   * A BILL KEPT ON THIS DEVICE GOES ON WHATSAPP WHEN IT REACHES THE SERVER (22 Dec), as it would have right after the
   * sale. The same once-key as that screen's, so a bill is never sent twice; one at a time, since the service paces
   * them anyway. The shop's settings are asked for if this screen has not got them yet. A dropped number is said once.
   */
  const sending = useRef(Promise.resolve())
  useEffect(() => onSaleArrived(({ saleId, invoiceNo, hasCustomer }) => {
    if (!hasCustomer) return
    sending.current = sending.current.then(async () => {
      const now = await queryClient.fetchQuery({ queryKey: ['shop'], queryFn: loadShop, staleTime: 60_000 }).catch(() => null)
      const dropped = whatsappDropped(now)
      if (dropped) { toast.error(`WhatsApp is ${dropped}, so ${invoiceNo} was not sent. Ask the owner to link WhatsApp again in Settings, then send it from the bill.`, { id: 'wa-dropped', duration: 9000 }); return }
      if (!sendsByItself(now)) return
      try {
        const { send } = await sendReceiptWhatsApp(saleId, `auto-bill-${saleId}`)
        toast.success(`${invoiceNo} sent to ${send.to} on WhatsApp.`)
      } catch (error) {
        if (error?.response?.data?.details?.code !== 'NO_CUSTOMER') toast.error(`${invoiceNo} was not sent on WhatsApp: ${messageFor(error)}`)
      }
      queryClient.invalidateQueries({ queryKey: ['sends', saleId] })
    })
  }), [queryClient])
  // Sending to Inventory can stop mid-day while everything on the till is saved (live 8 Oct): looked at every minute.
  const { data: link } = useQuery({ queryKey: ['inventory-link'], queryFn: loadInventoryLink, refetchInterval: 60_000, enabled: gate === 'ok' && shop?.inventoryConnected === true })

  /*
   * A TILL LEFT ALONE ASKS FOR A PIN AGAIN (found 9 Oct: the live till sat signed in as the owner, and a
   * name-and-PIN turn lasts 12 hours -- anyone at the counter could approve, discount or write off as them).
   * Ten minutes with no tap or key (a scanner types), and only when nothing is in progress. The last touch
   * is shared by every tab: Switch clears them all, so a forgotten tab must not sign out a busy one.
   */
  const idleMinutes = useRef(DEFAULT_IDLE_MINUTES)
  idleMinutes.current = shop?.shop?.idleSignOutMinutes ?? DEFAULT_IDLE_MINUTES
  useEffect(() => {
    const KEY = 'pos.lastTouch'
    let wrote = 0
    const touch = () => {
      const now = Date.now()
      if (now - wrote > 5_000) { wrote = now; try { localStorage.setItem(KEY, String(now)) } catch { /* private window */ } }
    }
    touch()
    window.addEventListener('pointerdown', touch, true)
    window.addEventListener('keydown', touch, true)
    const t = setInterval(() => {
      let last = wrote
      try { last = Math.max(last, Number(localStorage.getItem(KEY)) || 0) } catch { /* this tab's own */ }
      const minutes = idleMinutes.current
      if (minutes > 0 && staffToken() && Date.now() - last > minutes * 60_000 && tillIsIdle()) {
        personOut()
        const span = minutes >= 60 ? `${minutes / 60} hour${minutes > 60 ? 's' : ''}` : `${minutes} minutes`
        toast(`Signed out after ${span} with nothing happening. Choose your name to carry on.`, { id: 'idle-out', duration: 10_000 })
      }
    }, 30_000)
    return () => { clearInterval(t); window.removeEventListener('pointerdown', touch, true); window.removeEventListener('keydown', touch, true) }
  }, [])

  // This device checks in when the till opens and every minute after. Never blocks anything.
  useEffect(() => {
    checkIn()
    const t = setInterval(checkIn, 60_000)
    return () => clearInterval(t)
  }, [])

  /*
   * Send what this till is holding. POS-SYNC-005.
   *
   * When the till opens, every fifteen seconds, and the moment the browser says the line is back.
   * flush() runs one at a time however many of these fire together, and sending the same sale twice
   * is safe -- the server answers the second with the first bill.
   */
  useEffect(() => {
    let alive = true
    const send = async () => {
      if (!outboxItems().some(i => i.state === 'waiting')) return
      const went = await flush()
      // Tell the server what is still here -- sent, or refused and needing a look -- straight away,
      // not at the next minute's check-in: the day close reads it.
      checkIn()
      if (!alive || went === 0) return
      queryClient.invalidateQueries()
      toast.success(went === 1 ? '1 waiting sale sent.' : `${went} waiting sales sent.`)
    }
    const up = () => { setOnline(true); recheck(); send() }
    const down = () => { setOnline(false); recheck() }
    send()
    const t = setInterval(send, 15_000)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      alive = false
      clearInterval(t)
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [queryClient, recheck])

  if (gate === 'checking') return <div style={s.page} aria-busy="true" />
  if (gate === 'open') return <OpenTill />
  if (gate === 'who') return <WhoAtTill />

  // A phone gets the sign-in screens above and nothing past them (17 Dec, owner).
  return (
    <PhoneGate>
    <div style={{ ...s.page, flexDirection: bottomNav ? 'column' : 'row' }} className="app-page">
      {!bottomNav && <NavBar device={device} person={shop?.cashier?.name ?? null} onSignOut={tillToken() ? () => personOut() : null} shopName={shop?.shop?.shopName} logoUrl={shop?.shop?.logoUrl} />}

      <div style={s.main} className="app-main">
        <header style={bottomNav ? { ...s.header, ...s.headerPhone } : s.header} className="app-header no-print">
          <div style={bottomNav ? { ...s.brand, gap: 8 } : s.brand}>
            {/* On a phone the rail is gone, so the mark lives here instead. */}
            {bottomNav && (
              <ShopBrand className="in-topbar" compact logoUrl={shop?.shop?.logoUrl} shopName={shop?.shop?.shopName}>
                <img src="/scaleezy-mark.svg" alt="" width="26" height="26" />
              </ShopBrand>
            )}
            <div style={{ minWidth: 0 }}>
              <strong style={s.shop}>{shop?.shop?.shopName ?? 'ScaleEzy POS'}</strong>
              {shop?.cashier?.name && (
                <div style={s.who}>
                  <span style={s.whoName}>{shop.cashier.name}</span>
                </div>
              )}
            </div>
          </div>
          <Connection status={status} offline={!online || unreachable} waiting={waiting.length} inventory={shop?.inventoryConnected === true} inventoryStopped={!!link?.blocked} compact={bottomNav} />
          {/* Sign out on a phone: its own button in the corner, apart from the name (25 Nov). On a computer it is at
              the foot of the side bar. */}
          {bottomNav && tillToken() && shop?.cashier?.name && (
            <button type="button" style={s.switchIcon} onClick={() => personOut()} aria-label="Sign out" title="Sign out: the next person picks their name and PIN">
              <LogOut size={16} aria-hidden="true" />
            </button>
          )}
          <HelpButton />
        </header>
        {/* Under the header, not in it (17 Nov): squeezed in beside the status it pushed the shop's name to "S." on a phone. */}
        <UpdateReady />

        <div style={s.content} className="shell-content">
          {/* Each screen loads its own file the first time; the header and the bar stay put meanwhile. */}
          <WaitingForInternet />
          <ScreenBoundary key={screenPath} onRetry={() => queryClient.removeQueries({ type: 'inactive' })}>
            <Suspense fallback={<PageLoading />}>
              <Outlet context={{ device, shop }} />
            </Suspense>
          </ScreenBoundary>
        </div>
      </div>

      {bottomNav && <NavBar device={device} />}
    </div>
    </PhoneGate>
  )
}

/**
 * The guide for THIS screen (as Inventory's): /help?from=<where you are> opens the page whose `app:`
 * is that screen. A new tab, so a bill in progress is never left.
 */
function HelpButton() {
  const { pathname } = useLocation()
  return (
    <a href={`/help?from=${encodeURIComponent(pathname)}`} target="_blank" rel="noreferrer" style={s.help}
      aria-label="Help for this screen" title="Help for this screen">
      <HelpCircle size={20} aria-hidden="true" />
    </a>
  )
}

/**
 * Whether the work is safe, in words.
 *
 * MASTER.md §9: every expected error says what happened, whether the user's work is safe, and what
 * to do next. That applies to a status line as much as to an error, so this never says "503" or
 * "ECONNREFUSED" -- and it distinguishes the server being unreachable from the server being up
 * with a database problem, because those need different people to fix them.
 */
/** A new version is waiting: it goes in by itself when this bill is done, or now on a tap. */
function UpdateReady() {
  const [ready, setReady] = useState(updateReady())
  useEffect(() => {
    const on = () => setReady(true)
    window.addEventListener('pos:update-ready', on)
    return () => window.removeEventListener('pos:update-ready', on)
  }, [])
  if (!ready) return null
  return (
    <div style={s.updateBar} role="status" className="no-print">
      <span>A new version is ready. It goes in by itself when the till is free.</span>
      <button type="button" onClick={applyUpdate} style={s.updateBtn}>Update now</button>
    </div>
  )
}

function Connection({ status, offline, waiting, inventory, inventoryStopped, compact }) {
  // Sales on this till that the server has not got. POS-SYNC-003: never "All saved" while any are.
  const held = waiting > 0 && (
    <Link to="/sync" className="chip warn" style={s.state}>
      <Dot color="var(--warn)" /> {waiting === 1 ? '1 sale' : `${waiting} sales`} {compact ? 'to send' : 'waiting to send'}
    </Link>
  )
  if (offline) {
    return held || (
      <span className="chip bad" style={s.state}>
        {/* Short on a phone (17 Nov): the long sentence squeezed the shop's name to "Laksh...". */}
        <Dot color="var(--bad)" /> {compact ? 'Offline' : 'No connection. Sales are kept on this till.'}
      </span>
    )
  }
  if (held) return held
  if (!status) {
    return <span className="chip" style={s.state}>Checking…</span>
  }
  if (status.database !== 'up') {
    return (
      <span className="chip bad" style={s.state}>
        <Dot color="var(--bad)" /> {compact ? 'Saving paused · nothing lost' : 'Saving is paused. Nothing you have entered is lost.'}
      </span>
    )
  }
  // Saved here, but not reaching Inventory: never "All saved · Inventory connected" while that is so.
  if (inventory && inventoryStopped) {
    return (
      <Link to="/inventory-link" className="chip warn" style={s.state}>
        <Dot color="var(--warn)" /> All saved · Sending to Inventory has stopped
      </Link>
    )
  }
  return (
    <span className="chip good" style={{ ...s.state, whiteSpace: 'nowrap' }}>
      {/* "Inventory connected" only when this shop's own link is on -- never from the server's setting. */}
      {/* On a phone, the short form: the long one wrapped to three lines and hid the shop's name (17 Nov). */}
      <Dot color="var(--good)" /> {inventory ? (compact ? 'Saved · Inventory on' : 'All saved · Inventory connected') : (compact ? 'Saved' : 'All saved')}
    </span>
  )
}

const Dot = ({ color }) => <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: color, display: 'inline-block' }} />

const s = {
  help: { display: 'grid', placeItems: 'center', minWidth: 40, minHeight: 40, borderRadius: 999, color: 'var(--brand-deep)', flexShrink: 0 },
  page: { height: '100%', display: 'flex', background: 'var(--bg)' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    minHeight: 60, padding: '8px 20px', background: 'var(--panel)', borderBottom: '1px solid var(--line)'
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 auto' },
  shop: { display: 'block', fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  headerPhone: { gap: 8, padding: '8px 12px 8px 14px' },
  who: { fontSize: 12, color: 'var(--ink-soft)', display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
  whoName: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 },
  switch: { display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 26, padding: '0 10px', fontSize: 12, fontWeight: 600, borderRadius: 99, flexShrink: 0, color: 'var(--brand-deep)' },
  switchIcon: { display: 'grid', placeItems: 'center', minHeight: 40, height: 40, width: 40, padding: 0, borderRadius: 99, flexShrink: 0, color: 'var(--brand-deep)', background: 'var(--brand-tint)', borderColor: 'transparent', boxShadow: 'none' },
  state: { fontSize: 12, textAlign: 'right', whiteSpace: 'normal', flex: '0 1 auto' },
  updateBar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
    padding: '6px 20px', fontSize: 13, background: 'var(--brand-tint)', borderBottom: '1px solid var(--line)'
  },
  updateBtn: { minHeight: 30, padding: '0 12px', fontSize: 13, fontWeight: 600 },
  content: { flex: 1, minHeight: 0, overflow: 'auto' }
}
