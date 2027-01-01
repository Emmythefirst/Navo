import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { OwnShip, ShipDetail } from '../../shared/api.ts';
import { IslandPanel } from './IslandPanel.tsx';
import { IslandsScreen } from './IslandsScreen.tsx';
import { ListScreen } from './ListScreen.tsx';
import { MeScreen } from './MeScreen.tsx';
import { PlacePanel } from './PlacePanel.tsx';
import { SeaScreen } from './SeaScreen.tsx';
import { ShipPanel } from './ShipPanel.tsx';
import { Welcome, welcomed } from './Welcome.tsx';
import { count, span } from './format.ts';
import { getShip, live, now } from './live.ts';
import { captain } from './me.ts';
import type { PlaceId } from './places.ts';

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
const canDraw = hasWebGL();

type Screen = 'sea' | 'list' | 'islands' | 'me';
export type Picked = { id: string; ship: ShipDetail | OwnShip | null; failed: boolean };

export function App() {
  const { stats, recent, home, connected } = useSyncExternalStore(live.subscribe, () => live.state);
  const [screen, setScreen] = useState<Screen>(canDraw ? 'sea' : 'list');
  const [drawable, setDrawable] = useState(canDraw);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** a ship the sea should sail to */
  const [target, setTarget] = useState<ShipDetail | OwnShip | null>(null);
  const [place, setPlace] = useState<Exclude<PlaceId, 'mine'> | null>(null);
  const [island, setIsland] = useState<string | null>(null);
  const [welcome, setWelcome] = useState(() => !welcomed());
  const { me } = useSyncExternalStore(captain.subscribe, () => captain.state);
  const mine = useMemo(() => me?.ships.filter((s) => s.status === 'at-sea') ?? [], [me]);

  const pick = useCallback((id: string | null) => {
    setPlace(null);
    setIsland(null);
    setPicked(id ? { id, ship: mine.find((s) => s.id === id) ?? null, failed: false } : null);
  }, [mine]);
  const close = useCallback(() => setPicked(null), []);
  const leave = useCallback(() => setPlace(null), []);
  const depart = useCallback(() => setIsland(null), []);
  const show = useCallback((given: ShipDetail | OwnShip) => {
    const ship = mine.find((s) => s.id === given.id) ?? given; // a captain sees their own ship exactly
    setPlace(null);
    setIsland(null);
    setPicked({ id: ship.id, ship, failed: false });
    setTarget(ship);
    setScreen(drawable ? 'sea' : 'list');
  }, [drawable, mine]);
  const open = (next: Screen) => {
    setPicked(null);
    setPlace(null);
    setIsland(null);
    setScreen(next === 'sea' && !drawable ? 'list' : next);
  };
  const visit = (id: PlaceId) => {
    if (id === 'mine') return open('me');
    setPicked(null);
    setPlace(id);
  };

  /** An island can be opened from anywhere, and always shows among the others. */
  const land = (id: string) => {
    open('islands');
    setIsland(id);
  };

  const onWater = screen === 'sea' || screen === 'list';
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

  // A screen reader follows the focus and the title, so neither may be left behind on a new screen.
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = { sea: 'Navo', list: 'Ships, Navo', islands: 'Islands, Navo', me: 'Me, Navo' }[screen];
    if (document.activeElement === document.body && !document.querySelector('dialog[open]')) main.current?.focus({ preventScroll: true });
  }, [screen]);

  const age = stats ? now() - stats.readAt : 0;
  const late = !!stats && stats.readAt > 0 && age > 90;

  return (
    <div className="app" data-screen={screen}>
      <header className="top">
        <div className="bar">
          <h1>Navo</h1>
          <div className="tools">
            {drawable && onWater && (
              <div className="switch" role="group" aria-label="How to show the ships">
                <button aria-pressed={screen === 'sea'} onClick={() => open('sea')}>Sea</button>
                <button aria-pressed={screen === 'list'} onClick={() => open('list')}>List</button>
              </div>
            )}
            <button className="help" onClick={() => setWelcome(true)} aria-label="How Navo works">?</button>
          </div>
        </div>
        {onWater && <dl className="numbers">
          <div className="big"><dd>{stats ? count(stats.shipsAtSea) : '–'}</dd><dt>ships at sea</dt></div>
          <div className="big"><dd>{stats ? count(stats.piAtSea) : '–'}</dd><dt>Pi at sea</dt></div>
          <div><dd>{stats ? count(stats.leftToday) : '–'}</dd><dt>set sail in last 24h</dt></div>
          <div><dd>{stats ? count(stats.homeToday) : '–'}</dd><dt>home in next 24h</dt></div>
        </dl>}
        {!connected ? (
          <p className="notice" role="status">No connection. Showing the last ships we saw.</p>
        ) : stats && !stats.ready ? (
          <p className="notice" role="status">Reading Pi's ledger for the first time. Ships are still being added.</p>
        ) : late ? (
          <p className="notice" role="status">Pi's ledger was last read {span(age)} ago. New ships may be missing.</p>
        ) : null}
      </header>

      <main ref={main} tabIndex={-1}>
        {screen === 'me' ? (
          <MeScreen onSea={show} onIsland={land} onIslands={() => open('islands')} />
        ) : screen === 'islands' ? (
          <IslandsScreen changed={me} signedIn={!!me} onOpen={setIsland} onFind={() => open('me')} />
        ) : screen === 'sea' ? (
          <SeaScreen
            stats={stats}
            recent={recent}
            home={home}
            pickedId={pickedId ?? null}
            target={target}
            mine={mine}
            onArrived={() => setTarget(null)}
            onPick={pick}
            onShow={show}
            busy={!!picked || !!place}
            onPlace={visit}
            onBroken={() => {
              setDrawable(false);
              setScreen('list');
            }}
          />
        ) : (
          <ListScreen drawable={drawable} onPick={(ship) => (drawable ? show(ship) : setPicked({ id: ship.id, ship, failed: false }))} />
        )}
      </main>

      {picked && <ShipPanel picked={picked} onClose={close} onRetry={() => pick(picked.id)} onFind={me ? null : () => open('me')} onIsland={land} onIslands={() => open('islands')} />}
      {island && <IslandPanel key={island} id={island} me={me} onShow={show} onFind={() => open('me')} onClose={depart} />}

      {place && <PlacePanel place={place} stats={stats} recent={recent} home={home} onShow={show} onList={() => open('list')} onIsland={land} onClose={leave} />}
      {welcome && <Welcome signedIn={!!me} onClose={() => setWelcome(false)} onFind={() => { setWelcome(false); open('me'); }} />}

      <nav className="tabs" aria-label="Screens">
        <button aria-current={onWater ? 'page' : undefined} onClick={() => open('sea')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9q2.500-3 5 0t5 0 5 0 5 0M2 16q2.500-3 5 0t5 0 5 0 5 0" /></svg>Sea
        </button>
        <button aria-current={screen === 'islands' ? 'page' : undefined} onClick={() => open('islands')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18q9-6 18 0M12 15q-1-5 1-9M13 6q-4-3-7 1M13 6q4-3 7 1M13 6q-3 1-4 5M13 6q3 1 4 5M2 21h20" /></svg>Islands
        </button>
        <button aria-current={screen === 'me' ? 'page' : undefined} onClick={() => open('me')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11M12 4 6 13h6M4 16h16q-2 5-5 5H9q-3 0-5-5z" /></svg>Me
        </button>
      </nav>
    </div>
  );
}
