import { useEffect, useState } from 'react';
import type { Homecoming, IslandCount, ShipDetail, Stats } from '../../shared/api.ts';
import { islandOf } from '../../shared/islands.ts';
import { SHIP_CLASSES } from '../../shared/world.ts';
import { Panel } from './Panel.tsx';
import { ShipArt } from './ShipArt.tsx';
import { ago, count, date, span, title } from './format.ts';
import { dataUrl } from './art.ts';
import { islandSvg } from './islandArt.ts';
import { getJson, getShips, now, spotShip } from './live.ts';
import type { PlaceId } from './places.ts';

interface Props {
  place: Exclude<PlaceId, 'mine'>;
  stats: Stats | null;
  recent: ShipDetail[];
  home: Homecoming[];
  onShow: (ship: ShipDetail) => void;
  onList: () => void;
  onIsland: (id: string) => void;
  onClose: () => void;
}

export function PlacePanel({ place, onClose, ...rest }: Props) {
  const name = { home: 'Ships home', news: 'Harbour news', lookout: 'Lookout' }[place];
  return (
    <Panel key={place} label={name} className="place" onClose={onClose}>
      <h2>{name}</h2>
      <div className="inside">{place === 'home' ? <Office {...rest} /> : place === 'news' ? <News {...rest} /> : <Lookout {...rest} />}</div>
    </Panel>
  );
}

type Inside = Omit<Props, 'place' | 'onClose'>;

function Office({ stats, onShow, onList }: Inside) {
  const [next, setNext] = useState<ShipDetail[] | 'failed' | null>(null);
  useEffect(() => {
    let gone = false;
    getShips('home', null).then(
      (page) => !gone && setNext(page.ships.filter((s) => s.h > now() && !s.claimed).slice(0, 4)),
      () => !gone && setNext('failed'),
    );
    return () => void (gone = true);
  }, []);
  return (
    <>
      <dl className="totals">
        <div><dd>{stats ? count(stats.inHarbour) : '–'}</dd><dt>home, waiting to be collected</dt></div>
        <div><dd>{stats ? count(stats.homeToday) : '–'}</dd><dt>home in the next 24 hours</dt></div>
      </dl>
      <p>A ship is home when its lock ends. Its Pi then waits here until the owner collects it, and nobody else can.</p>
      <h3>Next ones in</h3>
      {next === 'failed' ? <p className="note">These did not load. Close this and try again.</p> : !next ? <p className="note" role="status">Looking out to sea…</p> : (
        <ul className="mine">
          {next.map((s) => (
            <li key={s.id}><button onClick={() => onShow(s)}><ShipArt ship={s} /><span className="row"><b>{title(s)}</b><span>Home in {span(s.h - now())}</span></span></button></li>
          ))}
        </ul>
      )}
      <button className="more" onClick={onList}>See every ship as a list</button>
    </>
  );
}

/** Real departures and homecomings only, newest first. */
function News({ recent, home, onShow, onList, onIsland }: Inside) {
  const [islands, setIslands] = useState<IslandCount[]>([]);
  useEffect(() => void getJson<IslandCount[]>('/api/islands').then(setIslands, () => {}), []); // the ships are news enough without them
  const firsts = islands.filter((i) => i.firstAt).toSorted((a, b) => b.firstAt! - a.firstAt!).slice(0, 5);
  const events = [
    ...recent.map((ship) => ({ at: ship.departedAt, key: ship.id, ship, docked: null })),
    ...home.map((docked) => ({ at: docked.at, key: docked.key, ship: null, docked })),
  ].toSorted((a, b) => b.at - a.at);
  const t = now();
  return (
    <>
      {!events.length && <p className="note">Nothing yet. The next ship to leave or come home shows up here.</p>}
      <ul className="mine">
        {firsts.map((i) => (
          <li key={i.id}>
            <button onClick={() => onIsland(i.id)}>
              <img className="art" src={dataUrl(islandSvg(i.id, 1))} alt="" />
              <span className="row"><b>{islandOf(i.id)?.name} got its first captain</b><span>{ago(t - i.firstAt!)}</span></span>
            </button>
          </li>
        ))}
        {events.map(({ key, at, ship, docked }) => (
          <li key={key}>
            {ship ? (
              <button onClick={() => onShow(ship)}>
                <ShipArt ship={ship} />
                <span className="row"><b>{title(ship)} set sail</b><span>{ago(t - at)}</span><span>{ship.ghost ? 'Locked for over 10 years' : `Home on ${date(ship.h)}`}</span></span>
              </button>
            ) : (
              // Not a button: in public, a finished stake has no details to open.
              <div>
                <ShipArt ship={docked} />
                <span className="row"><b>A {SHIP_CLASSES[docked.c]!.toLowerCase()} came home</b><span>{ago(t - at)}</span><span>After {span(docked.voyage)} at sea</span></span>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button className="more" onClick={onList}>See every ship as a list</button>
    </>
  );
}

const HOLDS = ['Under 10 Pi', '10 to 100 Pi', '100 to 1,000 Pi', '1,000 to 10,000 Pi', '10,000 to 100,000 Pi', '100,000 Pi or more'];
const KINDS = [
  ...SHIP_CLASSES.map((name, c) => ({ what: c as number | 'ghost', c, name: name as string, holds: HOLDS[c]!, ghost: undefined as 1 | undefined })),
  { what: 'ghost' as const, c: 3, name: 'Ghost ship', holds: 'Locked for over 10 years', ghost: 1 as const },
];

function Lookout({ onShow }: Inside) {
  const [busy, setBusy] = useState<number | 'ghost' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const find = async (what: number | 'ghost', name: string) => {
    setBusy(what);
    setProblem(null);
    try {
      onShow(await spotShip(what));
    } catch {
      setBusy(null);
      setProblem(`No ${name.toLowerCase()} in sight. Try again in a moment.`);
    }
  };
  return (
    <>
      <p>The size of a ship shows how much Pi is staked. Pick a kind and sail to one.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <ul className="kinds">
        {KINDS.map(({ what, c, name, holds, ghost }) => (
          <li key={what}>
            <button onClick={() => void find(what, name)} disabled={busy !== null}>
              <ShipArt ship={{ c, ...(ghost ? { ghost } : {}) }} />
              <b>{name}</b>
              <small>{busy === what ? 'Looking…' : holds}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export const lastNews = (recent: ShipDetail[], home: Homecoming[]) => Math.max(recent[0]?.departedAt ?? 0, home[0]?.at ?? 0);
