import type { OwnShip, ShipDetail } from '../../shared/api.ts';
import { FLAG_NAMES } from '../../shared/flags.ts';
import { islandOf } from '../../shared/islands.ts';
import { SHIP_CLASSES, YEAR } from '../../shared/world.ts';
import type { Picked } from './App.tsx';
import { Panel } from './Panel.tsx';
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

interface Props {
  picked: Picked;
  onClose: () => void;
  onRetry: () => void;
  onFind: (() => void) | null;
  onIsland: (id: string) => void;
  onIslands: () => void;
}

/** What the captain says, kept apart from what the ledger says. */
function Choice({ ship, onIsland, onIslands }: { ship: ShipDetail | OwnShip } & Pick<Props, 'onIsland' | 'onIslands'>) {
  const island = ship.island && islandOf(ship.island);
  if (island) return <p className="said">Captain's choice: <button className="link" onClick={() => onIsland(island.id)}>{island.name}</button></p>;
  if (!isOwn(ship) || ship.status === 'collected') return null;
  return <p className="said">Which app does it back? <button className="link" onClick={onIslands}>Choose an island</button></p>;
}

export function ShipPanel({ picked, onClose, onRetry, onFind, onIsland, onIslands }: Props) {
  const { ship, failed } = picked;
  return (
    <Panel label="Ship" onClose={onClose}>
      {ship ? (
        <>
          <div className="who">
            <ShipArt ship={ship} />
            <div>
              <h2>{isOwn(ship) ? pi(ship.amount) : title(ship)}</h2>
              <p>
                {isOwn(ship) || !ship.claimed ? `${ship.ghost ? `Ghost ${SHIP_CLASSES[ship.c]!.toLowerCase()}` : SHIP_CLASSES[ship.c]}. ` : ''}
                {isOwn(ship) ? 'Yours.' : ship.captain ? `Captain ${ship.captain}` : ship.claimed ? 'Its captain prefers not to be named.' : 'Captain unknown.'}
                {ship.f && ` Flying ${ship.f}, ${FLAG_NAMES[ship.f]}.`}
              </p>
            </div>
          </div>
          <Voyage ship={ship} />
          <p className="source">
            {ship.claimed && !isOwn(ship) ? "Read from Pi's public ledger. Claimed ships show only their class and month." : "Read from Pi's public ledger."}
            {!ship.claimed && onFind && <> <button className="link" onClick={onFind}>Is it yours?</button></>}
          </p>
          <Choice ship={ship} onIsland={onIsland} onIslands={onIslands} />
        </>
      ) : failed ? (
        <p className="when">This ship's details did not load. <button className="link" onClick={onRetry}>Try again</button></p>
      ) : (
        <p className="when">Hailing the ship…</p>
      )}
    </Panel>
  );
}
