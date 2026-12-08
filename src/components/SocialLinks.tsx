import { SOCIAL } from '../config';

type SocialId = (typeof SOCIAL)[number]['id'];

/** Simple brand marks, drawn in the current text colour. */
export function SocialIcon({ id, size = 20 }: { id: SocialId; size?: number }) {
  if (id === 'instagram') {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} style={{ flex: 'none' }}>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4.2" />
        <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ flex: 'none' }}>
      <path d="M12 2a10 10 0 0 0-1.56 19.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.78-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 12 2z" />
    </svg>
  );
}

/** Links to Jack of All Trades on Instagram and Facebook. */
export function SocialLinks({ className = '', linkClassName = '' }: { className?: string; linkClassName?: string }) {
  return (
    <nav className={className} aria-label="Jack of All Trades on social media">
      {SOCIAL.map((s) => (
        <a key={s.id} className={linkClassName} href={s.url} target="_blank" rel="noopener noreferrer">
          <SocialIcon id={s.id} />
          <span>{s.label}<span className="sr-only"> ({s.handle}, opens in a new tab)</span></span>
        </a>
      ))}
    </nav>
  );
}
