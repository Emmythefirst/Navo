import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ShipDetail } from '../../shared/api.ts';
import { ListScreen } from './ListScreen.tsx';
import { SeaScreen } from './SeaScreen.tsx';
import { ShipPanel } from './ShipPanel.tsx';
import { count, span } from './format.ts';
import { getShip, live, now } from './live.ts';

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
const canDraw = hasWebGL();

export type Picked = { id: string; ship: ShipDetail | null; failed: boolean };

export function App() {
  const { stats, recent, home, connected } = useSyncExternalStore(live.subscribe, () => live.state);
  const [screen, setScreen] = useState<'sea' | 'list'>(canDraw ? 'sea' : 'list');
  const [drawable, setDrawable] = useState(canDraw);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** a ship the sea should sail to */
  const [target, setTarget] = useState<ShipDetail | null>(null);

  const pick = useCallback((id: string | null) => setPicked(id ? { id, ship: null, failed: false } : null), []);
  const close = useCallback(() => setPicked(null), []);
  const show = useCallback((ship: ShipDetail) => {
    setPicked({ id: ship.id, ship, failed: false });
    setTarget(ship);
    setScreen('sea');
  }, []);

  const pickedId = picked?.id;
  const needsShip = !!picked && !picked.ship && !picked.failed;
  useEffect(() => {
    if (!pickedId || !needsShip) return;
    let stale = false;
    getShip(pickedId).then(
      (ship) => !stale && setPicked({ id: pickedId, ship, failed: false }),
      () => !stale && setPicked({ id: pickedId, ship: null, failed: true }),
    );
    return () => void (stale = true);
  }, [pickedId, needsShip]);

  const age = stats ? now() - stats.readAt : 0;
  const late = !!stats && stats.readAt > 0 && age > 90;

  return (
    <div className="app" data-screen={screen}>
      <header className="top">
        <div className="bar">
          <h1>Navo</h1>
          {drawable && (
            <div className="switch" role="group" aria-label="How to show the ships">
              <button aria-pressed={screen === 'sea'} onClick={() => setScreen('sea')}>Sea</button>
              <button aria-pressed={screen === 'list'} onClick={() => setScreen('list')}>List</button>
            </div>
          )}
        </div>
        <dl className="numbers">
          <div className="big"><dd>{stats ? count(stats.shipsAtSea) : '–'}</dd><dt>ships at sea</dt></div>
          <div className="big"><dd>{stats ? count(stats.piAtSea) : '–'}</dd><dt>Pi at sea</dt></div>
          <div><dd>{stats ? count(stats.leftToday) : '–'}</dd><dt>set sail in last 24h</dt></div>
          <div><dd>{stats ? count(stats.homeToday) : '–'}</dd><dt>home in next 24h</dt></div>
        </dl>
        {!connected ? (
          <p className="notice" role="status">No connection. Showing the last ships we saw.</p>
        ) : stats && !stats.ready ? (
          <p className="notice" role="status">Reading Pi's ledger for the first time. Ships are still being added.</p>
        ) : late ? (
          <p className="notice" role="status">Pi's ledger was last read {span(age)} ago. New ships may be missing.</p>
        ) : null}
      </header>

      <main>
        {screen === 'sea' ? (
          <SeaScreen
            stats={stats}
            recent={recent}
            home={home}
            pickedId={pickedId ?? null}
            target={target}
            onArrived={() => setTarget(null)}
            onPick={pick}
            onShow={show}
            onAll={() => setScreen('list')}
            onBroken={() => {
              setDrawable(false);
              setScreen('list');
            }}
          />
        ) : (
          <ListScreen drawable={drawable} onPick={(ship) => (drawable ? show(ship) : setPicked({ id: ship.id, ship, failed: false }))} />
        )}
      </main>

      {picked && <ShipPanel picked={picked} onClose={close} onRetry={() => pick(picked.id)} />}
    </div>
  );
}
