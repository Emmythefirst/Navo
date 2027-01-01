import { useEffect, useRef, useState } from 'react';
import type { Homecoming, OwnShip, ShipDetail, Stats } from '../../shared/api.ts';
import { DAY, SCALE_MARKS, SHIP_CLASSES, YEAR, yToSeconds } from '../../shared/world.ts';
import { lastNews } from './PlacePanel.tsx';
import { ShipArt } from './ShipArt.tsx';
import { ago, count, date, span, title } from './format.ts';
import { live, now } from './live.ts';
import { PLACES, PLACE_FOOT, type PlaceId } from './places.ts';
import { motion } from './motion.ts';
import type { Look, SeaEngine } from './sea/engine.ts';

const STOPS = SCALE_MARKS.filter((m) => m.label !== '100 years');

/** Where a distance from the harbour falls on the evenly spaced rail, 0 at home to 1 at ten years. */
function onRail(y: number) {
  const last = STOPS.length - 1;
  const next = STOPS.findIndex((s) => s.y > y);
  if (next === -1) return 1;
  if (next === 0) return 0;
  const a = STOPS[next - 1]!.y;
  return (next - 1 + (y - a) / (STOPS[next]!.y - a)) / last;
}

function describe(look: Look | null) {
  if (look && look.zoom < 0.42) return 'Every light is one real stake. The red ones hold 10,000 Pi or more.';
  if (!look || look.y < 60) return 'The nearer the harbour, the sooner home.';
  const seconds = yToSeconds(look.middle);
  if (seconds > 100 * YEAR) return 'Ships out here are locked for more than 100 years.';
  if (seconds > 10 * YEAR) return `Ghost waters. Ships here are locked for about ${span(seconds)}.`;
  return `Ships here are home in about ${span(Math.max(seconds, DAY / 24))}.`;
}

interface Props {
  stats: Stats | null;
  recent: ShipDetail[];
  home: Homecoming[];
  pickedId: string | null;
  target: ShipDetail | OwnShip | null;
  mine: OwnShip[];
  onArrived: () => void;
  onPick: (id: string | null) => void;
  onShow: (ship: ShipDetail) => void;
  /** a card is open */
  busy: boolean;
  onPlace: (id: PlaceId) => void;
  onBroken: () => void;
}

export function SeaScreen({ stats, recent, home, pickedId, target, mine, onArrived, onPick, onShow, busy, onPlace, onBroken }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<SeaEngine | null>(null);
  const marks = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);
  const signs = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const [caption, setCaption] = useState(() => describe(null));
  const [whole, setWhole] = useState(false);

  const calls = useRef({ onPick, onPlace, onBroken });
  calls.current = { onPick, onPlace, onBroken };

  useEffect(() => {
    let gone = false;
    const onLook = (look: Look) => {
      const place = (y: number) => look.height - (y - look.y) * look.zoom;
      for (const el of marks.current?.children ?? []) {
        const at = place(Number((el as HTMLElement).dataset.y));
        (el as HTMLElement).style.transform = `translateY(${at}px)`;
        (el as HTMLElement).style.visibility = at > -20 && at < look.height + 20 ? 'visible' : 'hidden';
      }
      if (pointer.current) pointer.current.style.bottom = `${onRail(look.y < 60 ? 0 : look.middle) * 100}%`;
      // Signposts shrink a little with the sea, so neighbours never overlap, and go once they are too small to read.
      const size = Math.min(1, look.zoom / 1.3);
      const at = place(PLACE_FOOT) + 4;
      for (const [i, el] of [...(signs.current?.children ?? [])].entries()) {
        const across = look.width / 2 + (PLACES[i]!.x - look.x) * look.zoom;
        (el as HTMLElement).style.transform = `translate(${across}px, ${at}px) translateX(-50%) scale(${size})`;
        (el as HTMLElement).style.visibility = at < look.height && look.zoom > 0.95 && across > -50 && across < look.width + 50 ? 'visible' : 'hidden';
      }
      setCaption(describe(look));
      setWhole(look.zoom < 0.42);
    };
    // The drawing code is loaded on its own, so the numbers are on screen before it arrives.
    import('./sea/engine.ts')
      .then(({ SeaEngine }) => SeaEngine.create(host.current!, { still: motion.still(), onLook, onTap: (id) => calls.current.onPick(id), onPlace: (id) => calls.current.onPlace(id) }))
      .then((made) => {
        if (gone) return made.destroy();
        engine.current = made;
        // ?probe lets the browser checks see where ships are drawn. It holds only what is on screen.
        if (new URLSearchParams(location.search).has('probe')) Object.assign(window, { sea: made });
        setReady(true);
      })
      .catch((e) => {
        console.error('The sea could not be drawn:', e);
        if (!gone) calls.current.onBroken();
      });
    return () => {
      gone = true;
      engine.current?.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => motion.subscribe(() => engine.current?.setStill(motion.still())), []);
  useEffect(() => engine.current?.setMine(mine), [mine, ready]);

  // Open with the last few real departures, so the first seconds are never empty.
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || opened.current || !recent.length) return;
    opened.current = true;
    if (target) return;
    if (home[0]) engine.current?.dock(home[0]);
    for (const ship of recent.slice(0, 2).toReversed()) engine.current?.launch(ship);
  }, [ready, recent, home, target]);
  useEffect(() => live.onLeft((ship) => engine.current?.launch(ship)), []);
  useEffect(() => live.onHome((ship) => engine.current?.dock(ship)), []);

  useEffect(() => {
    if (!ready || !target) return;
    engine.current?.goToShip(target);
    onArrived();
  }, [ready, target, onArrived]);
  useEffect(() => engine.current?.select(pickedId), [pickedId, ready]);

  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const last = recent[0];
  const docked = home[0];
  const homeIsNewer = !!docked && docked.at > (last?.departedAt ?? 0);

  const news = lastNews(recent, home);
  const under: Record<PlaceId, string> = {
    mine: mine.length ? `${count(mine.length)} at sea` : 'Find it',
    home: stats ? count(stats.inHarbour) : '–',
    news: news ? ago(now() - news).replace(/ (second|minute|hour)s?/, (_, u: string) => ({ second: ' sec', minute: ' min', hour: ' hr' })[u]!) : 'Quiet',
    lookout: 'Spot a ship',
  };

  const onKey = (e: React.KeyboardEvent) => {
    const sea = engine.current;
    const move = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!sea || !(move || ['+', '=', '-'].includes(e.key))) return;
    e.preventDefault();
    if (move) sea.nudge(move[0]!, move[1]!);
    else sea.zoomBy(e.key === '-' ? 1 / 1.3 : 1.3);
  };

  // On a phone a card lies over these, so nobody should land on them unseen.
  const covered = busy && !window.matchMedia('(min-width: 1100px)').matches;
  return (
    <div className="sea">
      <div
        className="water"
        ref={host}
        tabIndex={0}
        role="application"
        aria-roledescription="sea"
        aria-label="A live sea of ships. Arrow keys move around it, plus and minus zoom. The List button shows the same ships as text."
        onKeyDown={onKey}
      />
      <div className="marks" ref={marks} aria-hidden="true">
        {SCALE_MARKS.slice(1).map((m) => (
          <div key={m.y} data-y={m.y}><span>{m.label} from home</span></div>
        ))}
      </div>
      <nav className="signs" ref={signs} aria-label="Harbour" inert={covered}>
        {PLACES.map((p) => <button key={p.id} onClick={() => onPlace(p.id)}><b>{p.name}</b><small>{under[p.id]}</small></button>)}
      </nav>
      <p className="caption" aria-live="polite">{ready ? caption : 'Putting the ships to sea…'}</p>

      <nav className="rail" aria-label="Time until home" inert={covered}>
        <span className="pointer" ref={pointer} aria-hidden="true" />
        {STOPS.toReversed().map((s) => (
          <button key={s.y} onClick={() => engine.current?.goTo(s.y)} disabled={!ready}>{s.label}</button>
        ))}
      </nav>
      <div className="foot" data-busy={busy || undefined}>
        <div className="tools">
          <div className="zoom" role="group" aria-label="Zoom">
            <button onClick={() => engine.current?.zoomStep(1 / 1.5)} disabled={!ready} aria-label="Zoom out"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg></button>
            <button onClick={() => engine.current?.zoomStep(1.5)} disabled={!ready} aria-label="Zoom in"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M10 4v12" /></svg></button>
          </div>
          <button className="whole" onClick={() => engine.current?.toggleWhole()} disabled={!ready}>
            {whole ? 'Sail closer' : 'See every ship'}
          </button>
        </div>
        {last && (
          <div className="departures">
            {homeIsNewer ? (
              // Not a button: in public, a finished stake has no details to open.
              <p className="last" key={docked.key}>
                <ShipArt ship={docked} />
                <span><b>A {SHIP_CLASSES[docked.c]!.toLowerCase()} came home</b><small>{ago(now() - docked.at).replace('just', 'Just')}, after {span(docked.voyage)}</small></span>
              </p>
            ) : (
            <button className="last" key={last.id} onClick={() => onShow(last)}>
              <ShipArt ship={last} />
              <span><b>{title(last)}</b> set sail {ago(now() - last.departedAt)}<small>{last.ghost ? 'Locked for over 10 years' : `Home on ${date(last.h)}`}</small></span>
            </button>
            )}
            <button className="all" onClick={() => onPlace('news')}>News</button>
          </div>
        )}
      </div>
    </div>
  );
}
