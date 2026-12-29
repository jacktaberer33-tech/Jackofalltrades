import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useRouter } from '../router';
import { useStore } from '../store';
import { LogoMark } from './Cards';

type Here = 'landing' | 'services' | 'blog';
type Intent = 'how' | 'tiers' | 'signin' | 'joinfree';

// The public pages share one header. Links to the join page's sections work from any page: the
// section (or Sign in, or joining free) is remembered for a moment, and the join page picks it up when it opens.
const INTENT_KEY = 'joat:landing-intent';
export function setLandingIntent(intent: Intent) {
  try { sessionStorage.setItem(INTENT_KEY, intent); } catch { /* private mode: they land at the top */ }
}
export function takeLandingIntent(): Intent | null {
  try {
    const v = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    return v === 'how' || v === 'tiers' || v === 'signin' || v === 'joinfree' ? v : null;
  } catch {
    return null;
  }
}

const plainClick = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);

export function PublicHeader({ here, onSignIn }: { here: Here; onSignIn?: () => void }) {
  const { navigate } = useRouter();
  const { state } = useStore();
  const member = state.member;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const toSection = (id: 'how' | 'tiers') => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    setOpen(false);
    if (here === 'landing') document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else { setLandingIntent(id); navigate('/'); }
  };
  const toPage = (path: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    setOpen(false);
    navigate(path);
  };
  const signIn = () => {
    setOpen(false);
    if (onSignIn) onSignIn();
    else if (member) navigate('/app');
    else { setLandingIntent('signin'); navigate('/'); }
  };

  const links = (cls: string): ReactNode => (
    <>
      <a href="#how" className={cls} onClick={toSection('how')}>How it works</a>
      <a href="#/services" className={cls} onClick={toPage('/services')} aria-current={here === 'services' ? 'page' : undefined}>Advice &amp; services</a>
      <a href="#/blog" className={cls} onClick={toPage('/blog')} aria-current={here === 'blog' ? 'page' : undefined}>Blog</a>
      <a href="#tiers" className={cls} onClick={toSection('tiers')}>Membership</a>
    </>
  );

  return (
    <header className="site-header" ref={wrap}>
      <div className="wrap site-header__inner">
        {here === 'landing' ? (
          <button type="button" className="brand" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <LogoMark />
            <span>Jack of All Trades</span>
          </button>
        ) : (
          <a href="#/" className="brand" onClick={toPage('/')}>
            <LogoMark />
            <span>Jack of All Trades</span>
          </a>
        )}
        <nav className="site-nav" aria-label="Site">
          {links('link-btn')}
          <button type="button" className="btn btn--outline btn--sm" onClick={signIn}>
            {member ? <>Open<span className="hide-small"> the app</span></> : 'Sign in'}
          </button>
          <button
            type="button"
            className="site-nav__menu"
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((o) => !o)}
          >
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            <span className="sr-only">{open ? 'Close menu' : 'Menu'}</span>
          </button>
        </nav>
      </div>
      {open && (
        <nav id="site-menu" className="site-menu" aria-label="Menu">
          <div className="wrap site-menu__inner">{links('site-menu__link')}</div>
        </nav>
      )}
    </header>
  );
}
