import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { QrCode, Boxes, Monitor, Image as ImageIcon, ImagePlus, Receipt, Wallet } from 'lucide-react'
import CardMachinesSettings from '../components/CardMachinesSettings.jsx'
import WhatsAppSettings from '../components/WhatsAppSettings.jsx'
import ShopDetailsSettings from '../components/ShopDetailsSettings.jsx'
import IdleSignOutSettings from '../components/IdleSignOutSettings.jsx'
import { setShopUpi, setShopLogo, setShopGst, setShopPaymentMethods, messageFor } from '../lib/api.js'
import { BackButton } from '../components/NavLinks.jsx'

/**
 * Shop settings. POS-SET-003 (partly), POS-PAY-012.
 *
 * Only what the till needs today and nothing that pretends to be more: the UPI ID the payment QR
 * points at, and links to the Inventory link and the devices. Everything else about the shop is
 * still set up by ScaleEzy and says so.
 */
export default function Settings() {
  const { shop } = useOutletContext() ?? {}
  const queryClient = useQueryClient()
  const current = shop?.shop?.upiId ?? ''
  const [upi, setUpi] = useState(current)
  const [busy, setBusy] = useState(false)
  const owner = (shop?.permissions ?? []).includes('settings:manage')
  const logo = shop?.shop?.logoUrl ?? null
  const registration = shop?.shop?.gstRegistration ?? 'REGULAR'
  const connected = shop?.inventoryConnected === true
  const [busyGst, setBusyGst] = useState(false)

  /*
   * What was just saved, into the till's own copy of the shop at once (8 Dec). Only asking the server again left
   * the screen showing the OLD answer until it replied: on a slow line the owner pressed Save, read "Saved", and
   * saw their change undone for a second or two -- the payment-methods check caught it under load. The refetch
   * still follows, so whatever the server made of it has the last word.
   */
  const remember = (patch) => queryClient.setQueryData(['shop'], old => (old?.shop ? { ...old, shop: { ...old.shop, ...patch } } : old))

  async function saveGst(value) {
    if (value === registration) return
    setBusyGst(true)
    try {
      await setShopGst(value)
      remember({ gstRegistration: value })
      toast.success('Saved. Bills from now on follow it; bills already given out stay as they were.')
      queryClient.invalidateQueries({ queryKey: ['shop'] })
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusyGst(false)
    }
  }
  const [busyLogo, setBusyLogo] = useState(false)

  async function saveLogo(value) {
    setBusyLogo(true)
    try {
      await setShopLogo(value)
      toast.success(value ? 'Saved. It prints at the top of every bill from now.' : 'Removed. Bills show the shop name only.')
      queryClient.invalidateQueries({ queryKey: ['shop'] })
    } catch (err) {
      toast.error(err?.response ? messageFor(err) : err.message)
    } finally {
      setBusyLogo(false)
    }
  }
  async function pickLogo(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) await saveLogo(await toJpeg(file).catch(err => { toast.error(err.message); return null }) ?? undefined)
  }

  /*
   * WAYS TO PAY (found 9 Oct, writing the help: they were fixed at setup, with no screen to change).
   * Cash, UPI and card only -- points and store credit are the customer's own balance. At least one stays on.
   */
  const PAY = [['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card on a swiping machine'], ['BANK_TRANSFER', 'Bank transfer (NEFT, IMPS, RTGS)'], ['CHEQUE', 'Cheque']]
  const onNow = shop?.shop?.enabledPaymentMethods?.length ? shop.shop.enabledPaymentMethods : ['CASH', 'UPI', 'CARD']
  const [pay, setPay] = useState(null)
  const chosen = pay ?? onNow
  const [busyPay, setBusyPay] = useState(false)
  async function savePay() {
    setBusyPay(true)
    try {
      await setShopPaymentMethods(chosen)
      remember({ enabledPaymentMethods: [...chosen] })
      toast.success('Saved. The payment screen offers only these.')
      queryClient.invalidateQueries({ queryKey: ['shop'] })
      setPay(null)
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusyPay(false)
    }
  }

  async function save(value) {
    setBusy(true)
    try {
      await setShopUpi(value)
      remember({ upiId: value })
      toast.success(value ? 'Saved. The payment screen will show a QR for UPI.' : 'Removed. No QR will be shown.')
      queryClient.invalidateQueries({ queryKey: ['shop'] })
      if (!value) setUpi('')
    } catch (err) {
      toast.error(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen"><BackButton />
      <div className="screen-head"><h1>Settings</h1></div>

      <ShopDetailsSettings shop={shop} owner={owner} connected={connected} />

      {/* Two cards to a row on a wide screen, one on a tablet (7 Dec). */}
      <div className="cols even">
      <section style={s.card} aria-label="UPI payments">
        <div style={s.head}><span style={s.icon}><QrCode size={18} aria-hidden="true" /></span><b>UPI payments</b></div>
        <p style={s.muted}>
          With your UPI ID here, the payment screen shows a QR code with the amount already filled in. The customer
          scans it with any UPI app. The cashier still types the UPI reference, as today.
        </p>
        <label style={s.label}>
          UPI ID
          <input value={upi} onChange={e => setUpi(e.target.value)} placeholder="lakshmisilks@okhdfcbank" aria-label="UPI ID" disabled={!owner} />
        </label>
        {owner ? (
          <div style={s.actions}>
            <button style={s.primary} disabled={busy || !upi.trim() || upi.trim().toLowerCase() === current} onClick={() => save(upi.trim())}>Save</button>
            {current && <button disabled={busy} onClick={() => save(null)} aria-label="Remove the UPI QR">Remove</button>}
          </div>
        ) : <p style={s.muted}>Only the owner can change this.</p>}
      </section>

      <WhatsAppSettings />

      <CardMachinesSettings owner={owner} counters={shop?.counters ?? []} />

      <IdleSignOutSettings shop={shop} owner={owner} />

      <section style={s.card} aria-label="Ways customers pay">
        <div style={s.head}><span style={s.icon}><Wallet size={18} aria-hidden="true" /></span><b>Ways customers pay</b></div>
        <p style={s.muted}>
          What the payment screen offers. Points and store credit come with the Inventory link and are not
          switched here. Turned off, a way is refused on every till.
        </p>
        {PAY.map(([key, label]) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15 }}>
            <input type="checkbox" checked={chosen.includes(key)} disabled={!owner || busyPay}
              onChange={e => setPay(e.target.checked ? [...chosen, key] : chosen.filter(m => m !== key))} />
            {label}
          </label>
        ))}
        {owner ? (
          <div>
            <button style={s.primary} onClick={savePay}
              disabled={busyPay || chosen.length === 0 || [...chosen].sort().join() === [...onNow].sort().join()}>
              {busyPay ? 'Saving…' : 'Save'}
            </button>
            {chosen.length === 0 && <p style={s.muted}>Keep at least one switched on.</p>}
          </div>
        ) : <p style={s.muted}>Only the owner can change this.</p>}
      </section>

      <section style={s.card} aria-label="GST registration">
        <div style={s.head}><span style={s.icon}><Receipt size={18} aria-hidden="true" /></span><b>GST registration</b></div>
        <p style={s.muted}>
          Decides what every bill is: a tax invoice, a Bill of Supply (composition -- no GST charged), or a plain
          receipt. Bills already given out keep what they were issued as.
        </p>
        <div style={s.actions} className="btn-row" role="radiogroup" aria-label="How the shop is registered for GST">
          {[['REGULAR', 'GST registered'], ['COMPOSITION', 'Composition'], ['UNREGISTERED', 'Not registered']].map(([value, label]) => (
            <button key={value} role="radio" aria-checked={registration === value}
              style={registration === value ? s.primary : undefined}
              disabled={busyGst || connected || !owner} onClick={() => saveGst(value)}>{label}</button>
          ))}
        </div>
        {connected
          ? <p style={s.muted}>Set in Inventory (Settings → Name, logo and bill details). It reaches the till with the next item refresh.</p>
          : !owner && <p style={s.muted}>Only the owner can change this.</p>}
        {/* GST is optional: no GSTIN is a normal shop, not a problem -- said once, quietly. */}
        {!shop?.shop?.gstin && (
          <p style={s.muted}>No GSTIN on file, so every bill is a plain receipt with no GST. That is fine -- GST is optional.</p>
        )}
      </section>

      <section style={s.card} aria-label="Logo on the bill">
        <div style={s.head}><span style={s.icon}><ImageIcon size={18} aria-hidden="true" /></span><b>Logo on the bill</b></div>
        <p style={s.muted}>
          Printed at the top of every bill and credit note, and on the PDF sent on WhatsApp. It prints about 4 cm across,
          so a simple mark reads better than fine detail.
        </p>
        {logo && <img src={logo} alt="The logo as it will print" style={s.logoPreview} />}
        {/* 25 Nov: Inventory's logo (a web address) wins; with none there, the shop chooses its own here -- a
            boutique-run shop has no Inventory login, so this is its only way to a logo. */}
        {connected && (logo ?? '').startsWith('https://') ? (
          <p style={s.muted}>
            Comes from Inventory (Settings → Name, logo and bill details), like the items and prices. It reaches
            the till with the next item refresh.
          </p>
        ) : owner ? (
          <>
          {connected && <p style={s.muted}>Inventory has no logo for this shop, so the picture chosen here prints. A logo set in Inventory later takes its place.</p>}
          <div style={s.actions}>
            <label className="btn-file" aria-disabled={busyLogo || undefined}>
              <ImagePlus size={18} aria-hidden="true" />
              {busyLogo ? 'Saving…' : logo ? 'Choose another picture' : 'Choose a picture'}
              <input type="file" accept="image/*" className="sr-only" aria-label="Choose a logo picture" onChange={pickLogo} disabled={busyLogo} />
            </label>
            {logo && <button disabled={busyLogo} onClick={() => saveLogo(null)} aria-label="Remove the logo">Remove</button>}
          </div>
          </>
        ) : <p style={s.muted}>Only the owner can change this.</p>}
      </section>

      </div>

      <div className="cols even">
        <Link to="/inventory-link" style={s.row}><span style={s.icon}><Boxes size={18} aria-hidden="true" /></span>Inventory link</Link>
        <Link to="/devices" style={s.row}><span style={s.icon}><Monitor size={18} aria-hidden="true" /></span>Devices</Link>
      </div>

      <p style={s.muted}>
        {connected
          ? 'Shop name, address, phone, GSTIN, receipt footer and discount limits come from Inventory (Settings → Name, logo and bill details), with the next item refresh. Invoice numbering is set up by ScaleEzy.'
          : 'Invoice numbering is set up by ScaleEzy, so a year’s bills stay one unbroken series.'}
      </p>
    </div>
  )
}

/*
 * Any picture becomes a small JPEG here, in the browser. 400 px across is more than a 42 mm print
 * can show, and JPEG is the one format the receipt PDF carries without an image library on either
 * side. Drawn on white first, so a transparent PNG does not come out on black.
 */
function toJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 400 / img.width, 200 / img.height)
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.width * scale))
      c.height = Math.max(1, Math.round(img.height * scale))
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      const out = c.toDataURL('image/jpeg', 0.85)
      // The picked photo and the canvas let go of their memory at once (17 Dec, Android).
      c.width = c.height = 0
      img.onload = img.onerror = null
      img.src = ''
      resolve(out)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture the browser can read.')) }
    img.src = url
  })
}

const s = {
  page: { padding: '20px 20px 28px', display: 'grid', gap: 14, maxWidth: 760, alignContent: 'start' },
  card: { display: 'grid', gap: 10, alignContent: 'start', minWidth: 0, padding: 16, borderRadius: 16, background: 'var(--panel)', border: '1px solid var(--line)', boxShadow: 'var(--shadow)' },
  head: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 16 },
  icon: { display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 12, background: 'var(--brand-tint)', color: 'var(--brand-deep)', flex: 'none' },
  label: { display: 'grid', gap: 6, fontSize: 13, color: 'var(--ink-soft)' },
  // Short buttons keep their words together; the row wraps instead (17 Nov: 'GST / registered' on phones).
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  primary: { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' },
  row: {
    display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 14, background: 'var(--panel)',
    border: '1px solid var(--line)', boxShadow: 'var(--shadow)', textDecoration: 'none', color: 'var(--ink)', fontWeight: 600
  },
  muted: { color: 'var(--ink-soft)', fontSize: 13, margin: 0 },
  logoPreview: { maxWidth: 160, maxHeight: 80, objectFit: 'contain', background: '#fff', border: '1px solid var(--line)', borderRadius: 8, padding: 6 }
}
