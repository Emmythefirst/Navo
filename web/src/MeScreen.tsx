import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Me, OwnShip } from '../../shared/api.ts';
import { ISLANDS, islandOf } from '../../shared/islands.ts';
import { SHIP_CLASSES, YEAR } from '../../shared/world.ts';
import { Flags } from './Flags.tsx';
import { ShipArt } from './ShipArt.tsx';
import { dataUrl } from './art.ts';
import { count, date, pi, span } from './format.ts';
import { islandSvg } from './islandArt.ts';
import { now } from './live.ts';
import { canSignIn, captain, loadPi } from './me.ts';
import { newsFor } from './since.ts';

const className = (s: OwnShip) => `${s.ghost ? 'Ghost ' : ''}${s.ghost ? SHIP_CLASSES[s.c]!.toLowerCase() : SHIP_CLASSES[s.c]}`;
const far = (s: OwnShip) => s.h - s.departedAt > 100 * YEAR;

function SignedOut({ busy, error }: { busy: boolean; error: string | null }) {
  useEffect(() => {
    if (canSignIn) loadPi().catch(() => {}); // ready before the tap
  }, []);
  return (
    <section className="ashore">
      <h2>Is one of these ships yours?</h2>
      <p>If you ever staked Pi behind an app, your stake is a ship. Sign in with Pi and Navo finds it: the day it set sail, the day it comes home, and any Pi already waiting for you.</p>
      {canSignIn ? (
        <button className="go" onClick={() => void captain.signIn()} disabled={busy}>{busy ? 'Looking for your ships…' : 'Find my ship'}</button>
      ) : (
        <p className="plainly">To find your ship, open Navo in Pi Browser. Pi sign-in only works there.</p>
      )}
      {error && <p className="problem" role="alert">{error}</p>}
      <ul className="promises">
        <li>Navo asks Pi for your username and public wallet address. It never asks for your passphrase.</li>
        <li>Navo can't hold, move or unlock your Pi.</li>
        <li>Once a ship is yours, others see only its class and month. Your name stays hidden unless you choose to show it.</li>
      </ul>
      <a className="link" href="/privacy">How Navo handles your privacy</a>
    </section>
  );
}

const WHY: Record<Exclude<Me['walletAccess'], 'granted'>, [string, string]> = {
  'no-permission': ['Navo needs your wallet address', 'Without it there is no way to tell which ship is yours. Sign in again and allow the wallet address.'],
  'app-not-approved': ["Pi hasn't opened this to Navo yet", 'You are signed in, but Pi has to approve Navo before it can tell us which wallet is yours. Your ships are safe where they are.'],
  'none-found': ['Pi found no wallet for you', 'Create your wallet in Pi first, then come back and sign in again.'],
};

/** The voyage as a line, with the ship where it is today. */
function Journey({ ship }: { ship: OwnShip }) {
  const t = now();
  const done = ship.status === 'at-sea' ? Math.min(0.97, Math.max(0.03, (t - ship.departedAt) / (ship.h - ship.departedAt || 1))) : 1;
  return (
    <div className="journey">
      <div className="course" style={{ '--at': done } as React.CSSProperties}>
        <i />
        <span><ShipArt ship={ship} /></span>
      </div>
      <dl className="dates">
        <div><dt>Set sail</dt><dd>{date(ship.departedAt)}</dd></div>
        <div><dt>{ship.status === 'at-sea' ? 'Comes home' : 'Came home'}</dt><dd>{far(ship) ? 'Not in our lifetime' : date(ship.h)}</dd></div>
      </dl>
    </div>
  );
}

function Hero({ ship, fresh, onSea }: { ship: OwnShip; fresh: boolean; onSea: (s: OwnShip) => void }) {
  const t = now();
  const home = ship.status === 'home';
  return (
    <section className={`hero${fresh ? ' fresh' : ''}`}>
      <h2>{fresh ? 'This ship is yours.' : home ? 'Your Pi is home.' : ship.status === 'at-sea' ? 'Your next ship home' : 'Your last voyage'}</h2>
      <p className="amount">{pi(ship.amount)}</p>
      <p className="state">
        {home
          ? <>{className(ship)}, home since {date(ship.h)}. <b>{pi(ship.amount)} is waiting for you.</b></>
          : ship.status === 'collected'
            ? <>{className(ship)}, home and collected.</>
            : ship.ghost
              ? <>{className(ship)}, {far(ship) ? 'locked for more than 100 years' : `locked for ${span(ship.h - ship.departedAt)}`}.</>
              : <>{className(ship)}, home in {span(ship.h - t)}.</>}
      </p>
      <Journey ship={ship} />
      {ship.status === 'at-sea' && <button className="go" onClick={() => onSea(ship)}>See it on the sea</button>}
      {home && <p className="care">Only you can collect it. Navo never holds or moves your Pi.</p>}
    </section>
  );
}

/** The reason to come back: what changed since the last visit. Nothing to tell, no card. */
function Since({ me, onSea, onIsland }: { me: Me; onSea: (s: OwnShip) => void; onIsland: (id: string) => void }) {
  const news = newsFor(me, now());
  if (!news.length) return null;
  return (
    <section className="since">
      <h2>Since you were last here</h2>
      <ul className="mine">
        {news.map(({ words, ship, island }) => {
          const body = (
            <>
              {ship ? <ShipArt ship={ship} /> : <img className="art" src={dataUrl(islandSvg(island!, 1))} alt="" />}
              <span>{words}</span>
            </>
          );
          const go = island ? () => onIsland(island) : ship?.status === 'at-sea' ? () => onSea(ship) : null;
          return <li key={words}>{go ? <button onClick={go}>{body}</button> : <div>{body}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

function Ships({ ships, onSea }: { ships: OwnShip[]; onSea?: (s: OwnShip) => void }) {
  const t = now();
  return (
    <ul className="mine">
      {ships.map((s) => {
        const body = (
          <>
            <ShipArt ship={s} />
            <span className="row">
              <b>{pi(s.amount)}</b>
              <span>{className(s)}, set sail {date(s.departedAt)}</span>
              <span>
                {s.status === 'home' ? `Home since ${date(s.h)}`
                  : s.status === 'collected' ? `Collected ${date(s.collectedAt!)}, after ${span(s.h - s.departedAt)} at sea`
                  : far(s) ? 'Locked for more than 100 years'
                  : `Home in ${span(s.h - t)}, on ${date(s.h)}`}
              </span>
            </span>
          </>
        );
        return <li key={s.id}>{onSea ? <button onClick={() => onSea(s)}>{body}</button> : <div>{body}</div>}</li>;
      })}
    </ul>
  );
}

/** Where this captain's ships are docked, and what they were first to do. */
function Docks({ me, onIsland, onIslands }: { me: Me; onIsland: (id: string) => void; onIslands: () => void }) {
  const docked = me.ships.filter((s) => s.island && s.status !== 'collected');
  const at = [...new Set(docked.map((s) => s.island!))];
  const { first, visited } = me.islands;
  if (!me.ships.length) return null;
  return (
    <section>
      <h3>Your islands</h3>
      {!at.length && <p className="note">Each island is a Pi app. Dock your ship at the one your Pi backs, and help it grow.</p>}
      <ul className="mine">
        {at.map((id) => {
          const ships = docked.filter((s) => s.island === id).length;
          return (
            <li key={id}>
              <button onClick={() => onIsland(id)}>
                <img className="art" src={dataUrl(islandSvg(id, 1))} alt="" />
                <span className="row"><b>{islandOf(id)?.name}</b><span>{ships === 1 ? 'One ship' : `${ships} ships`} docked, your choice</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      {(first.length > 0 || visited.length > 0) && (
        <dl className="record">
          {first.length > 0 && <div><dd>{first.length}</dd><dt>first to dock at {first.length === 1 ? islandOf(first[0]!)?.name : 'these islands'}</dt></div>}
          {visited.length > 0 && <div><dd>{visited.length} of {ISLANDS.length}</dd><dt>islands visited</dt></div>}
        </dl>
      )}
      <button className="more" onClick={onIslands}>{at.length ? 'See all islands' : 'Choose an island'}</button>
    </section>
  );
}

function Settings({ me }: { me: Me }) {
  const [sure, setSure] = useState(false);
  return (
    <section className="settings">
      <h3>Privacy</h3>
      <label>
        <span><b>Show my name on my ships</b><small>{me.showName ? `Anyone who taps your ship sees "Captain ${me.username}".` : 'People see that your ship has a captain, but not who.'}</small></span>
        <input type="checkbox" role="switch" checked={me.showName} onChange={(e) => void captain.showName(e.target.checked)} />
      </label>
      <p>Others never see your exact amount, your dates or your wallet here. Pi's ledger itself is public, so someone who already knows your wallet can still look it up there. <a className="link" href="/privacy">Read the privacy policy</a></p>
      <div className="exits">
        <button onClick={() => void captain.signOut()}>Sign out</button>
        {!sure && <button onClick={() => setSure(true)}>Release my ships</button>}
      </div>
      {sure && (
        <div className="sure" role="alertdialog" aria-label="Release my ships">
          <p>This deletes your name and wallet from Navo. Your ships sail on with no captain, and their amounts show again, as they do for any unclaimed ship. Your Pi is not affected.{me.flags.length > 0 && ' The flags you bought go too, and cannot be brought back.'}</p>
          <div className="exits">
            <button className="red" onClick={() => void captain.forget()}>Release them</button>
            <button onClick={() => setSure(false)} autoFocus>Keep them</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function MeScreen({ onSea, onIsland, onIslands }: { onSea: (ship: OwnShip) => void; onIsland: (id: string) => void; onIslands: () => void }) {
  const { status, me, error, fresh } = useSyncExternalStore(captain.subscribe, () => captain.state);
  const [all, setAll] = useState(false);
  useEffect(() => () => captain.met(), []);
  const known = !!me;
  useEffect(() => {
    if (!known) return;
    // Pi Browser can keep a page for days, so coming back to it counts too.
    const look = () => void (document.visibilityState === 'visible' && captain.look());
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [known]);

  if (status === 'checking') return <div className="me"><p className="plain" role="status">Finding your ships…</p></div>;
  if (!me) return <div className="me"><SignedOut busy={status === 'signing-in'} error={error} /></div>;

  const home = me.ships.filter((s) => s.status === 'home');
  const sea = me.ships.filter((s) => s.status === 'at-sea');
  const past = me.ships.filter((s) => s.status === 'collected').toSorted((a, b) => b.collectedAt! - a.collectedAt!);
  const finished = [...home, ...past];
  const first = home[0] ?? sea[0] ?? past[0];
  const waiting = home.reduce((sum, s) => sum + Number(s.amount), 0);
  const longest = finished.reduce((most, s) => Math.max(most, s.h - s.departedAt), 0);

  return (
    <div className="me">
      <p className="hello">Captain <b>{me.username}</b>{me.wallets.length > 0 && <small>Wallet {me.wallets.join(', ')}</small>}</p>
      {error && <p className="problem" role="alert">{error} <button className="link" onClick={() => void captain.reload()}>Try again</button></p>}
      <Since me={me} onSea={onSea} onIsland={onIsland} />
      {first ? (
        <Hero ship={first} fresh={fresh} onSea={onSea} />
      ) : me.walletAccess !== 'granted' ? (
        <section className="ashore">
          <h2>{WHY[me.walletAccess][0]}</h2>
          <p>{WHY[me.walletAccess][1]}</p>
          {canSignIn && <button className="go" onClick={() => void captain.signIn()} disabled={status === 'signing-in'}>{status === 'signing-in' ? 'Asking Pi…' : 'Sign in again'}</button>}
        </section>
      ) : (
        <section className="ashore">
          <h2>{me.historyRead ? 'No ships yet' : 'Looking through older voyages…'}</h2>
          <p>{me.historyRead ? "This wallet has never staked Pi behind an app. When you do, from the app's page in Pi's Ecosystem directory, your ship will sail here within seconds." : 'This takes a few seconds.'}</p>
        </section>
      )}

      {home.length > 1 && (
        <section>
          <h3>{home.length} ships are home</h3>
          <p className="note">{pi(waiting.toFixed(7))} in all is waiting for you to collect.</p>
          <Ships ships={home} />
        </section>
      )}
      {sea.length > (first?.status === 'at-sea' ? 1 : 0) && (
        <section>
          <h3>{sea.length === 1 ? 'Your ship at sea' : `Your ${count(sea.length)} ships at sea`}</h3>
          <Ships ships={sea} onSea={onSea} />
        </section>
      )}
      <Docks me={me} onIsland={onIsland} onIslands={onIslands} />
      <Flags me={me} onSea={onSea} />
      {(finished.length > 0 || !me.historyRead) && me.wallets.length > 0 && (
        <section>
          <h3>Finished voyages</h3>
          <dl className="record">
            <div><dd>{count(finished.length)}</dd><dt>finished</dt></div>
            {longest > 0 && <div><dd>{span(longest)}</dd><dt>longest voyage</dt></div>}
          </dl>
          {!me.historyRead && <p className="note" role="status">Still reading your older voyages from the ledger…</p>}
          {past.length > 0 && <Ships ships={all ? past : past.slice(0, 3)} />}
          {past.length > 3 && !all && <button className="more" onClick={() => setAll(true)}>Show all {past.length} collected</button>}
        </section>
      )}
      <Settings me={me} />
    </div>
  );
}
