import type { ReactNode } from 'react';

export function Card({
  title,
  hint,
  action,
  className = '',
  children,
  id,
}: {
  title?: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className={`card ${className}`} id={id}>
      {(title || action) && (
        <header className="card__head">
          <div>
            {title && <h2 className="card__title">{title}</h2>}
            {hint && <p className="card__hint">{hint}</p>}
          </div>
          {action}
        </header>
      )}
      <div className="card__body">{children}</div>
    </section>
  );
}

export type PillTone = 'neutral' | 'accent' | 'warn' | 'neg' | 'pos' | 'info';

export function Pill({ tone = 'neutral', children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}

/**
 * Caps a very long list and says plainly what is held back.
 *
 * Nothing is hidden silently: the count is stated and one click reveals the
 * rest. A dataset with a thousand filings otherwise produces a page hundreds
 * of thousands of pixels tall, which is not a usable document.
 */
export function ShowMore({
  shown,
  total,
  noun,
  expanded,
  onToggle,
  position = 'first',
}: {
  shown: number;
  total: number;
  noun: string;
  expanded: boolean;
  onToggle: () => void;
  /** Which end of the list is kept when capped. */
  position?: 'first' | 'latest';
}) {
  if (total <= shown) return null;
  const which = position === 'latest' ? 'most recent' : 'first';
  return (
    <div className="more">
      <span className="more__text">
        {expanded
          ? `Showing all ${total.toLocaleString('en-IN')} ${noun}.`
          : `Showing the ${which} ${shown.toLocaleString('en-IN')} of ${total.toLocaleString(
              'en-IN',
            )} ${noun}. The other ${(total - shown).toLocaleString('en-IN')} are loaded and counted — only their display is held back.`}
      </span>
      <button className="btn btn--sm" onClick={onToggle}>
        {expanded
          ? `Show only the ${which} ${shown}`
          : `Show all ${total.toLocaleString('en-IN')}`}
      </button>
    </div>
  );
}
