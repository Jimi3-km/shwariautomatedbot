/**
 * The Shwari mark: a speech bubble holding an S, with a small reply dot.
 * Drawn inline so it needs no request and stays sharp at any size. The same
 * artwork ships as /favicon.svg and /logo-mark.svg. In dark mode the bubble
 * is a touch lighter (--mark-bubble) so the shape holds against ink.
 */
export function BrandMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <rect x="8" y="6" width="84" height="76" rx="26" fill="var(--mark-bubble, #4B3BDB)" />
      <path d="M26 74 L19 95 L47 79 Z" fill="var(--mark-bubble, #4B3BDB)" stroke="var(--mark-bubble, #4B3BDB)" strokeWidth="4" strokeLinejoin="round" />
      <path d="M63 31 A13 13 0 1 0 50 44 A13 13 0 1 1 42.5 67.65" fill="none" stroke="#F6F5F1" strokeWidth="8.5" strokeLinecap="round" />
      <circle cx="36.5" cy="57" r="4.9" fill="#C8F169" />
    </svg>
  );
}
