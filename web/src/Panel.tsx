import { type ReactNode, useEffect, useRef } from 'react';

/** A card over the sea: along the bottom on a phone, beside the sea on a wide screen. */
export function Panel({ label, className = '', onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('keydown', esc);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <section className={`panel ${className}`} role="dialog" aria-label={label}>
      <button className="close" ref={close} onClick={onClose} aria-label="Close">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {children}
    </section>
  );
}
