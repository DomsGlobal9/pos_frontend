import { useLayoutEffect, useRef, useState } from 'react';
import { LANGUAGES } from '../../help/library';
import { t } from '../../help/ui';

/**
 * THE LANGUAGE ROW (16 Dec, owner: "creative animation while changing from lang to lang", the same as Inventory's
 * How it works). One bead glides from the language left to the one picked; the page's words then write themselves
 * in (useInk). Only on a change, never on opening. Reduced motion: no glide, a short fade.
 */
export function HelpLangs({ lang, setLang }) {
  const row = useRef(null);
  const moved = useRef(false);
  const [bead, setBead] = useState(null);
  useLayoutEffect(() => {
    const on = row.current?.querySelector(`[data-lang="${lang}"]`);
    if (on) setBead({ x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight });
    // On a phone the row scrolls: the language picked is always in view, never cut at the edge.
    const box = row.current;
    if (on && box && (on.offsetLeft < box.scrollLeft || on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth)) {
      box.scrollLeft = Math.max(0, on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
    }
  }, [lang]);
  if (LANGUAGES.length < 2) return null;
  const pick = (code) => { if (code === lang) return; moved.current = true; setLang(code); };
  return (
    <div className="hp-langs" ref={row} role="radiogroup" aria-label={t(lang, 'language')}>
      {bead && (
        <span aria-hidden="true" className={`hp-bead${moved.current ? ' glide' : ''}`}
          style={{ width: bead.w, height: bead.h, transform: `translate(${bead.x}px, ${bead.y}px)` }} />
      )}
      {LANGUAGES.map(l => (
        <button key={l.code} type="button" role="radio" aria-checked={lang === l.code} lang={l.code} data-lang={l.code}
          className={`hp-lang${lang === l.code ? ' on' : ''}${bead ? ' beaded' : ''}`} onClick={() => pick(l.code)}>{l.name}</button>
      ))}
    </div>
  );
}

/** A new key per language once it has changed, so the words re-mount and play the write-in; none on first open. */
export function useInk(lang) {
  const first = useRef(lang);
  const changed = useRef(false);
  if (lang !== first.current) changed.current = true;
  return changed.current ? { key: `ink-${lang}`, className: 'hp-ink' } : { key: 'ink', className: '' };
}
