import { useEffect, useState } from 'react'

/*
 * An item's picture in a small box (17 Dec, "not enough memory" on Android).
 *
 * The browser holds a picture unpacked at width x height x 4 bytes, however small the box it is shown in: a
 * 3000 x 2250 photo from Inventory is 27 MB, and a list of matches held one per row. So each photo is opened
 * once, one at a time, kept as a 96 px copy, and only that copy is put on screen.
 *
 * A photo that cannot be fetched this way (no network, a host that does not allow it) is shown as it is.
 */
const SIDE = 96
const KEEP = 300
const made = new Map()          // address -> promise of the small copy
let queue = Promise.resolve()   // one photo unpacked at a time

async function shrink(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`picture ${res.status}`)
  const bitmap = await createImageBitmap(await res.blob(), { resizeWidth: SIDE, resizeQuality: 'medium' })
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
  const out = canvas.toDataURL('image/webp', 0.85)
  canvas.width = canvas.height = 0
  return out
}

function smallCopy(url) {
  let copy = made.get(url)
  if (!copy) {
    copy = queue.then(() => shrink(url))
    queue = copy.catch(() => {})
    copy.catch(() => made.delete(url))
    made.set(url, copy)
    if (made.size > KEEP) made.delete(made.keys().next().value)
  }
  return copy
}

export default function Thumb({ src, style }) {
  const [shown, setShown] = useState(null)   // { from, src }
  useEffect(() => {
    let gone = false
    smallCopy(src).then(
      copy => { if (!gone) setShown({ from: src, src: copy }) },
      () => { if (!gone) setShown({ from: src, src }) }
    )
    return () => { gone = true }
  }, [src])
  // The box keeps its size while the copy is being made.
  if (shown?.from !== src) return <span style={{ ...style, background: 'var(--bg)' }} aria-hidden="true" />
  return <img src={shown.src} alt="" style={style} decoding="async" />
}
