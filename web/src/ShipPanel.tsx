import { useEffect, useRef } from 'react';
import type { OwnShip, ShipDetail } from '../../shared/api.ts';
import { SHIP_CLASSES, YEAR } from '../../shared/world.ts';
import type { Picked } from './App.tsx';
import { ShipArt } from './ShipArt.tsx';
import { date, homeMonth, month, pi, span, title } from './format.ts';
import { now } from './live.ts';

const isOwn = (ship: ShipDetail | OwnShip): ship is OwnShip => 'collectedAt' in ship;

function headline(ship: ShipDetail | OwnShip, t: number) {
  if (ship.claimed && !isOwn(ship) && !ship.ghost) return ship.h <= t ? 'Home' : `Home in ${homeMonth(ship.h)}`;
  if (ship.status === 'collected') return 'Home, and its Pi has been collected';
  if (ship.h <= t) return 'Home. Only its owner can collect the Pi';
  if (ship.ghost) return ship.h - t > 100 * YEAR ? 'Locked for more than 100 years' : `Locked for ${span(ship.h - ship.departedAt)}`;
  return `Home in ${span(ship.h - t)}`;
}

function Voyage({ ship }: { ship: ShipDetail | OwnShip }) {
  const t = now();
  const far = ship.h - ship.departedAt > 100 * YEAR;
  const vague = ship.claimed && !isOwn(ship);
  const done = Math.min(1, Math.max(0, (t - ship.departedAt) / (ship.h - ship.departedAt || 1)));
  return (
    <>
      <p className="when">{headline(ship, t)}</p>
      <div className="track" aria-hidden="true"><i style={{ width: `${done * 100}%` }} /></div>
      <dl className="dates">
        <div><dt>Set sail</dt><dd>{vague ? month(ship.departedAt) : date(ship.departedAt)}</dd></div>
        <div><dt>Comes home</dt><dd>{far ? 'Not in our lifetime' : vague ? homeMonth(ship.h) : date(ship.h)}</dd></div>
      </dl>
    </>
  );
}

export function ShipPanel({ picked, onClose, onRetry, onFind }: { picked: Picked; onClose: () => void; onRetry: () => void; onFind: (() => void) | null }) {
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
              <h2>{isOwn(ship) ? pi(ship.amount) : title(ship)}</h2>
              <p>
                {isOwn(ship) || !ship.claimed ? `${ship.ghost ? `Ghost ${SHIP_CLASSES[ship.c]!.toLowerCase()}` : SHIP_CLASSES[ship.c]}. ` : ''}
                {isOwn(ship) ? 'Yours.' : ship.captain ? `Captain ${ship.captain}` : ship.claimed ? 'Its captain prefers not to be named.' : 'Captain unknown.'}
              </p>
            </div>
          </div>
          <Voyage ship={ship} />
          <p className="source">
            {ship.claimed && !isOwn(ship) ? "Read from Pi's public ledger. Claimed ships show only their class and month." : "Read from Pi's public ledger."}
            {!ship.claimed && onFind && <> <button className="link" onClick={onFind}>Is it yours?</button></>}
          </p>
        </>
      ) : failed ? (
        <p className="when">This ship's details did not load. <button className="link" onClick={onRetry}>Try again</button></p>
      ) : (
        <p className="when">Hailing the ship…</p>
      )}
    </section>
  );
}
