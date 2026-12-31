import { useEffect, useRef } from 'react';
import type { ShipDetail } from '../../shared/api.ts';
import { SHIP_CLASSES, YEAR } from '../../shared/world.ts';
import type { Picked } from './App.tsx';
import { ShipArt } from './ShipArt.tsx';
import { date, pi, span } from './format.ts';
import { now } from './live.ts';

function headline(ship: ShipDetail, t: number) {
  if (ship.status === 'collected') return 'Home, and its Pi has been collected';
  if (ship.h <= t) return 'Home. Only its owner can collect the Pi';
  if (ship.ghost) return ship.h - t > 100 * YEAR ? 'Locked for more than 100 years' : `Locked for ${span(ship.h - ship.departedAt)}`;
  return `Home in ${span(ship.h - t)}`;
}

function Voyage({ ship }: { ship: ShipDetail }) {
  const t = now();
  const far = ship.h - ship.departedAt > 100 * YEAR;
  const done = Math.min(1, Math.max(0, (t - ship.departedAt) / (ship.h - ship.departedAt || 1)));
  return (
    <>
      <p className="when">{headline(ship, t)}</p>
      <div className="track" aria-hidden="true"><i style={{ width: `${done * 100}%` }} /></div>
      <dl className="dates">
        <div><dt>Set sail</dt><dd>{date(ship.departedAt)}</dd></div>
        <div><dt>Comes home</dt><dd>{far ? 'Not in our lifetime' : date(ship.h)}</dd></div>
      </dl>
    </>
  );
}

export function ShipPanel({ picked, onClose, onRetry }: { picked: Picked; onClose: () => void; onRetry: () => void }) {
  const { ship, failed } = picked;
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
    <section className="panel" role="dialog" aria-label="Ship">
      <button className="close" ref={close} onClick={onClose} aria-label="Close">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {ship ? (
        <>
          <div className="who">
            <ShipArt ship={ship} />
            <div>
              <h2>{pi(ship.amount)}</h2>
              <p>{ship.ghost ? 'Ghost ' : ''}{ship.ghost ? SHIP_CLASSES[ship.c]!.toLowerCase() : SHIP_CLASSES[ship.c]}. Captain unknown.</p>
            </div>
          </div>
          <Voyage ship={ship} />
          <p className="source">Read from Pi's public ledger.</p>
        </>
      ) : failed ? (
        <p className="when">This ship's details did not load. <button className="link" onClick={onRetry}>Try again</button></p>
      ) : (
        <p className="when">Hailing the ship…</p>
      )}
    </section>
  );
}
