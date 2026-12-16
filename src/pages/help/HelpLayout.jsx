import { useEffect, useRef, useState, useCallback } from 'react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Search, Menu, X, ChevronDown, Home, ArrowRight, Languages, Check } from 'lucide-react';
import { tillToken } from '../../lib/session.js';
import { SECTIONS } from '../../help/sections';
import { pagesIn, sectionTitle, LANGUAGES, loadLanguage } from '../../help/library';
import { t } from '../../help/ui';
import HelpSearch from './HelpSearch';
import './help.css';

const LANG_KEY = 'scaleezy_help_lang';

function initialLanguage(params) {
  const wanted = params.get('lang');
  let saved = null;
  try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage unavailable */ }
  const pick = wanted || saved || 'en';
  return LANGUAGES.some(l => l.code === pick) ? pick : 'en';
}

/**
 * The public Help Center at /help. Nobody needs to be signed in to read it; a signed-in person gets
 * "Open the app" instead of "Sign in", and each page's "Open this screen" goes straight there.
 */
export default function HelpLayout() {
  // The till is open on this device: "Open the till" rather than "Sign in". (No theme switch: the till follows the device.)
  const isAuthenticated = Boolean(tillToken());
  const location = useLocation();
  const [params] = useSearchParams();
  const [searchOpen, setSearchOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [lang, setLangState] = useState(() => initialLanguage(params));
  // One section of the menu is open at a time: with 13 sections, several open lists push the rest off the
  // screen. The section of the page being read opens itself.
  const sectionOfPath = (path) => SECTIONS.find(s => path.startsWith(`/help/${s.id}/`))?.id || null;
  const [openSection, setOpenSection] = useState(() => sectionOfPath(location.pathname));
  const scrollRef = useRef(null);

  const setLang = useCallback((code) => {
    setLangState(code);
    try { localStorage.setItem(LANG_KEY, code); } catch { /* storage unavailable */ }
    // Everything open in this tab follows (Inventory's pop-ups listen for the same).
    window.dispatchEvent(new CustomEvent('scaleezy-help-lang', { detail: code }));
  }, []);

  // One choice everywhere (16 Dec): another tab, or Inventory's pop-ups in this one, changing it moves this too.
  useEffect(() => {
    const fromStorage = (e) => { if (e.key === LANG_KEY && e.newValue && LANGUAGES.some(l => l.code === e.newValue)) setLangState(e.newValue); };
    const fromHere = (e) => { if (LANGUAGES.some(l => l.code === e.detail)) setLangState(e.detail); };
    window.addEventListener('storage', fromStorage);
    window.addEventListener('scaleezy-help-lang', fromHere);
    return () => { window.removeEventListener('storage', fromStorage); window.removeEventListener('scaleezy-help-lang', fromHere); };
  }, []);

  // A language's pages are fetched when it is chosen; the page redraws in it once they are in.
  const [, setReady] = useState(0);
  useEffect(() => {
    let alive = true;
    loadLanguage(lang).then(got => { if (got && alive) setReady(n => n + 1); });
    return () => { alive = false; };
  }, [lang]);

  // Ctrl K / ⌘K / "/" opens search from anywhere in the guide.
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A new page starts at its top, and the phone menu closes. (A #part of a page is handled by the page.)
  useEffect(() => {
    setNavOpen(false);
    const section = sectionOfPath(location.pathname);
    if (section) setOpenSection(section);
    if (!location.hash) scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    // sectionOfPath only reads SECTIONS, which never changes.
  }, [location.pathname, location.hash]);

  const openSearch = useCallback(() => setSearchOpen(true), []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  return (
    <div className="hp-root" ref={scrollRef} data-help-scroll lang={lang}>

      <header className="hp-header">
        <button type="button" className="hp-icon-btn hp-menu-btn" aria-label={navOpen ? t(lang, 'closeMenu') : t(lang, 'openMenu')} aria-expanded={navOpen} onClick={() => setNavOpen(o => !o)}>
          {navOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <Link to="/help" className="hp-brand" aria-label={`ScaleEzy ${t(lang, 'helpCenterHome')}`}>
          <b className="hp-brand-name">ScaleEzy POS</b>
          <span className="hp-brand-sep" aria-hidden="true" />
          <span className="hp-brand-label">{t(lang, 'helpCenter')}</span>
        </Link>
        <button type="button" className="hp-search-btn" onClick={openSearch} aria-label={t(lang, 'search')}>
          <Search size={17} />
          <span>{t(lang, 'search')}</span>
          <kbd className="hp-kbd">Ctrl K</kbd>
        </button>
        <div className="hp-header-actions">
          {/* Shown only once a second language has pages. On a phone it lives in the menu instead. */}
          {LANGUAGES.length > 1 && <LanguageMenu lang={lang} setLang={setLang} />}
          {isAuthenticated
            ? <Link to="/" className="hp-cta" aria-label={t(lang, 'openApp')}><span className="hp-cta-text">{t(lang, 'openApp')}</span> <ArrowRight size={15} /></Link>
            : <Link to="/" className="hp-cta">{t(lang, 'signIn')}</Link>}
        </div>
      </header>

      <div className="hp-shell">
        {navOpen && <div className="hp-nav-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />}
        <nav className={`hp-nav${navOpen ? ' open' : ''}`} aria-label={t(lang, 'helpCenter')}>
          {LANGUAGES.length > 1 && <LanguageList lang={lang} setLang={setLang} />}
          <NavLink to="/help" end className="hp-nav-home"><Home size={16} /> {t(lang, 'helpCenterHome')}</NavLink>
          {SECTIONS.map(section => (
            <NavGroup
              key={section.id}
              section={section}
              lang={lang}
              open={openSection === section.id}
              onToggle={() => setOpenSection(id => (id === section.id ? null : section.id))}
            />
          ))}
        </nav>
        <main className="hp-main" id="help-main">
          <Outlet context={{ openSearch, lang, setLang }} />
        </main>
      </div>

      {searchOpen && <HelpSearch lang={lang} onClose={() => setSearchOpen(false)} />}
    </div>
  );
}

/**
 * Language menu for the top bar: a button with the current language in its own script, opening a list that
 * shows each language in its own script with its English name under it. Keyboard: Enter/Space/↓ opens,
 * ↑ ↓ move, Enter chooses, Esc closes and returns focus to the button.
 */
function LanguageMenu({ lang, setLang }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => Math.max(0, LANGUAGES.findIndex(l => l.code === lang)));
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const current = LANGUAGES.find(l => l.code === lang) || LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, LANGUAGES.findIndex(l => l.code === lang)));
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    requestAnimationFrame(() => listRef.current?.focus());
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, lang]);

  const choose = (code) => {
    setLang(code);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onListKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % LANGUAGES.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + LANGUAGES.length) % LANGUAGES.length); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(LANGUAGES.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(LANGUAGES[active].code); }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); buttonRef.current?.focus(); }
  };

  return (
    <div className="hp-langmenu" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="hp-langmenu-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t(lang, 'language')}: ${current.name}`}
        onClick={() => setOpen(o => !o)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
      >
        <Languages size={17} aria-hidden="true" />
        <span lang={current.code}>{current.name}</span>
        <ChevronDown size={15} aria-hidden="true" className="hp-langmenu-chev" />
      </button>
      {open && (
        <ul
          ref={listRef}
          className="hp-langmenu-list"
          role="listbox"
          tabIndex={-1}
          aria-label={t(lang, 'language')}
          aria-activedescendant={`hp-lang-${LANGUAGES[active]?.code}`}
          onKeyDown={onListKey}
        >
          {LANGUAGES.map((l, i) => (
            <li
              key={l.code}
              id={`hp-lang-${l.code}`}
              data-code={l.code}
              role="option"
              aria-selected={l.code === lang}
              className={`hp-langmenu-item${i === active ? ' active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(l.code)}
            >
              <span className="hp-langmenu-names">
                <strong lang={l.code}>{l.name}</strong>
                {l.code !== 'en' && <small>{l.english}</small>}
              </span>
              {l.code === lang && <Check size={16} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The same choice inside the phone menu: every language as a button, the current one highlighted. */
function LanguageList({ lang, setLang }) {
  return (
    <div className="hp-langlist" role="radiogroup" aria-label={t(lang, 'language')}>
      <p className="hp-langlist-title"><Languages size={14} aria-hidden="true" /> {t(lang, 'language')}</p>
      <div className="hp-langlist-grid">
        {LANGUAGES.map(l => (
          <button
            key={l.code}
            type="button"
            data-code={l.code}
            role="radio"
            aria-checked={l.code === lang}
            className={`hp-langlist-btn${l.code === lang ? ' on' : ''}`}
            onClick={() => setLang(l.code)}
            lang={l.code}
          >
            {l.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function NavGroup({ section, lang, open, onToggle }) {
  const pages = pagesIn(section.id, lang);
  if (pages.length === 0) return null;
  return (
    <div className="hp-nav-group">
      <button type="button" className="hp-nav-group-btn" aria-expanded={open} onClick={onToggle}>
        {sectionTitle(section, lang)}
        <ChevronDown size={15} />
      </button>
      {open && (
        <ul className="hp-nav-list">
          {pages.map(p => (
            <li key={p.slug}><NavLink to={p.path} className={({ isActive }) => (isActive ? 'active' : '')}>{p.title}</NavLink></li>
          ))}
        </ul>
      )}
    </div>
  );
}
