import { useCallback, useEffect, useRef, useState } from 'react';
import type { Docked, IslandRecord, Me, OwnShip, ShipDetail } from '../../shared/api.ts';
import { STAGES, islandOf, stageOf } from '../../shared/islands.ts';
import { SHIP_CLASSES } from '../../shared/world.ts';
import { Note } from './Note.tsx';
import { Panel } from './Panel.tsx';
import { ShipArt } from './ShipArt.tsx';
import { count, date, pi } from './format.ts';
import { islandSvg } from './islandArt.ts';
import { getJson, now } from './live.ts';
import { captain } from './me.ts';
import { motion } from './motion.ts';

interface Props {
  id: string;
  me: Me | null;
  onShow: (ship: ShipDetail | OwnShip) => void;
  onFind: () => void;
  onClose: () => void;
}

const nameOf = (d: Docked) => d.captain ? `Captain ${d.captain}` : d.gone ? 'A captain who has since left Navo' : 'A captain who prefers not to be named';

function Scene({ id, record, fresh }: { id: string; record: IslandRecord | null; fresh: boolean }) {
  const ships = record?.lately.flatMap((d) => (d.ship ? [d.ship] : [])).slice(0, 4) ?? [];
  return (
    <div className={`shore${fresh ? ' fresh' : ''}`} aria-hidden="true">
      <div className="land" dangerouslySetInnerHTML={{ __html: islandSvg(id, record?.captains ?? 0, fresh) }} />
      <div className="moored">{ships.map((s) => <ShipArt key={s.id} ship={s} />)}</div>
    </div>
  );
}

/** What to say about the next step up. */
function growth(captains: number) {
  const stage = stageOf(captains);
  const next = STAGES[stage + 1];
  if (!captains) return 'An empty beach. The first captain to dock raises the first house.';
  const here = `A ${STAGES[stage]!.name.toLowerCase()}, with ${count(captains)} captain${captains === 1 ? '' : 's'}.`;
  return next ? `${here} It becomes a ${next.name.toLowerCase()} at ${next.from}.` : here;
}

/** Docking is someone's own word, so this whole box looks different from what comes off the ledger. */
function Choice({ id, name, me, onDone, onFind }: { id: string; name: string; me: Me | null; onDone: (docked: boolean) => void; onFind: () => void }) {
  const afloat = me?.ships.filter((s) => s.status !== 'collected') ?? [];
  const here = afloat.filter((s) => s.island === id);
  const others = afloat.filter((s) => s.island !== id);
  const free = others.filter((s) => !s.stuckUntil || s.stuckUntil <= now());
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ship = free.find((s) => s.id === picked) ?? free.find((s) => !s.island) ?? free[0];

  const dock = async (which: OwnShip, island: string | null) => {
    setBusy(true);
    const wrong = await captain.dock(which.id, island);
    setBusy(false);
    setProblem(wrong);
    if (!wrong) onDone(island !== null);
  };
  const describe = (s: OwnShip) => `${pi(s.amount)}, ${s.status === 'home' ? 'home since' : 'home'} ${date(s.h)}`;
  return (
    <section className="choice">
      <h3>{here.length ? 'You docked here' : `Do you back ${name}?`}</h3>
      {here.map((s) => (
        <div className="berth" key={s.id}>
          <ShipArt ship={s} />
          <span>{describe(s)}</span>
          <button className="link" disabled={busy} onClick={() => void dock(s, null)}>Leave</button>
        </div>
      ))}
      {!me ? (
        <>
          <p>If your Pi is staked behind this app, dock your ship here. Navo has to find it first.</p>
          <button className="go" onClick={onFind}>Find my ship</button>
        </>
      ) : !afloat.length ? (
        <p>Only a ship on Pi's ledger can dock, and you have none there now.</p>
      ) : ship ? (
        <>
          {free.length > 1 && (
            <label>Which ship?
              <select value={ship.id} onChange={(e) => setPicked(e.target.value)} disabled={busy}>
                {free.map((s) => <option key={s.id} value={s.id}>{describe(s)}{s.island ? `, now at ${islandOf(s.island)?.name}` : ''}</option>)}
              </select>
            </label>
          )}
          <button className={here.length ? 'go second' : 'go'} disabled={busy} onClick={() => void dock(ship, id)}>{busy ? 'Docking…' : free.length > 1 ? 'Dock it here' : `Dock my ${pi(ship.amount)} ship here`}</button>
        </>
      ) : others.length > 0 && !here.length ? (
        <p>{others.length === 1 ? 'Your ship can' : 'The first of your ships can'} move here from {date(Math.min(...others.map((s) => s.stuckUntil ?? 0)))}.</p>
      ) : null}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="small">This is the captain's choice. Pi's ledger doesn't record which app a stake backs. Everyone can see it. You can change it within an hour, and after that once every 30 days.</p>
    </section>
  );
}

function Line({ docked, me, onShow }: { docked: Docked } & Pick<Props, 'me' | 'onShow'>) {
  const { ship } = docked;
  const words = (
    <span className="row">
      <b>{ship && me?.ships.some((s) => s.id === ship.id) ? 'You' : nameOf(docked)}</b>
      <span>{ship ? `${SHIP_CLASSES[ship.c]}, docked` : 'Docked'} {date(docked.at)}</span>
    </span>
  );
  return ship?.status === 'at-sea' ? <button onClick={() => onShow(ship)}><ShipArt ship={ship} />{words}</button> : <div>{ship && <ShipArt ship={ship} />}{words}</div>;
}

export function IslandPanel({ id, me, onShow, onFind, onClose }: Props) {
  const island = islandOf(id)!;
  const [record, setRecord] = useState<IslandRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [fresh, setFresh] = useState(false);
  const signedIn = !!me;
  const title = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setFailed(false);
    await getJson<IslandRecord>(`/api/islands/${id}`).then(setRecord, () => setFailed(true));
  }, [id]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (signedIn) void captain.visit(id);
  }, [id, signedIn]);

  return (
    <Panel label={island.name} className="place island" onClose={onClose}>
      <div className="inside">
        <Scene id={id} record={record} fresh={fresh} />
        <h2 ref={title} tabIndex={-1}>{island.name}</h2>
        <p className="kind">{island.local && <><span lang="zh-Hans">{island.local}</span>. </>}{island.category}</p>
        <p>{island.about}</p>
        {record && <p className="growth" role="status">{growth(record.captains)}</p>}
        {failed && <p className="problem" role="alert">The captains did not load. <button className="link" onClick={() => void load()}>Try again</button></p>}
        <Choice
          id={id}
          name={island.name}
          me={me}
          onFind={onFind}
          onDone={(docked) => void load().then(() => {
            setFresh(docked);
            // The button that was pressed may be gone, so start again from the name.
            title.current?.focus({ preventScroll: true });
            title.current?.parentElement?.scrollTo({ top: 0, behavior: motion.still() ? 'auto' : 'smooth' });
          })}
        />
        {record?.first && (
          <>
            <h3>First to dock here</h3>
            <ul className="mine"><li><Line docked={record.first} me={me} onShow={onShow} /></li></ul>
          </>
        )}
        {record && record.lately.length > 1 && (
          <>
            <h3>Docked lately</h3>
            <ul className="mine">{record.lately.map((d, i) => <li key={i}><Line docked={d} me={me} onShow={onShow} /></li>)}</ul>
          </>
        )}
        <div className="wrong">
          <Note about={id} ask="Something wrong here?" label="What is wrong? A false claim, or a mistake about this app." signedIn={signedIn} onFind={onFind} />
        </div>
      </div>
    </Panel>
  );
}
