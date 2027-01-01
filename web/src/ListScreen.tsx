import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShipDetail } from '../../shared/api.ts';
import { SHIP_CLASSES, YEAR } from '../../shared/world.ts';
import { ShipArt } from './ShipArt.tsx';
import { ago, date, homeMonth, month, span, title } from './format.ts';
import { getShips, live, now } from './live.ts';

type Order = 'left' | 'home';

function due(ship: ShipDetail) {
  const wait = ship.h - now();
  if (wait <= 0) return 'Home';
  if (ship.claimed && !ship.ghost) return `Home in ${homeMonth(ship.h)}`;
  if (wait > 100 * YEAR) return 'Locked for more than 100 years';
  if (ship.ghost) return `Locked for ${span(ship.h - ship.departedAt)}`;
  return `Home in ${span(wait)}, on ${date(ship.h)}`;
}

export function ListScreen({ drawable, onPick }: { drawable: boolean; onPick: (ship: ShipDetail) => void }) {
  const [order, setOrder] = useState<Order>('left');
  const [ships, setShips] = useState<ShipDetail[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const asked = useRef(0);

  const load = useCallback((which: Order, after: string | null) => {
    const ask = ++asked.current;
    setState('loading');
    getShips(which, after).then(
      (page) => {
        if (ask !== asked.current) return;
        setShips((old) => {
          if (!after) return page.ships;
          const known = new Set(old.map((s) => s.id));
          return [...old, ...page.ships.filter((s) => !known.has(s.id))];
        });
        setNext(page.next);
        setState('ready');
      },
      () => ask === asked.current && setState('failed'),
    );
  }, []);

  useEffect(() => load(order, null), [order, load]);
  useEffect(
    () => live.onLeft((ship) => order === 'left' && setShips((old) => (old.some((s) => s.id === ship.id) ? old : [ship, ...old]))),
    [order],
  );

  const choose = (o: Order) => {
    if (o === order) return;
    setShips([]);
    setNext(null);
    setOrder(o);
  };

  return (
    <div className="list">
      {!drawable && <p className="plain">This phone can't draw the sea, so here are the same ships as a list.</p>}
      <div className="orders" role="group" aria-label="Order">
        <button aria-pressed={order === 'left'} onClick={() => choose('left')}>Just set sail</button>
        <button aria-pressed={order === 'home'} onClick={() => choose('home')}>Home soonest</button>
      </div>
      <ul>
        {ships.map((ship) => (
          <li key={ship.id}>
            <button onClick={() => onPick(ship)}>
              <ShipArt ship={ship} />
              <span className="row">
                <b>{title(ship)}</b>
                <span>{ship.claimed ? `${ship.captain ? `Captain ${ship.captain}` : 'Has a captain'}, set sail in ${month(ship.departedAt)}` : `${SHIP_CLASSES[ship.c]}, set sail ${ago(now() - ship.departedAt)}`}</span>
                <span>{due(ship)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {state === 'loading' && <p className="plain" role="status">Loading ships…</p>}
      {state === 'failed' && (
        <p className="plain" role="alert">The ships did not load. <button className="link" onClick={() => load(order, ships.at(-1)?.id ?? null)}>Try again</button></p>
      )}
      {state === 'ready' && next && <button className="more" onClick={() => load(order, next)}>Show more ships</button>}
      {state === 'ready' && !ships.length && <p className="plain">No ships at sea yet.</p>}
    </div>
  );
}
