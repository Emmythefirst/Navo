import { useState, useSyncExternalStore } from 'react';
import type { Me, OwnShip } from '../../shared/api.ts';
import { FLAG_NAMES, LETTERS, type Letter, isLetter } from '../../shared/flags.ts';
import { ShipArt } from './ShipArt.tsx';
import { dataUrl } from './art.ts';
import { flagSvg } from './flags.ts';
import { date, pi } from './format.ts';
import { canSignIn, captain } from './me.ts';

const Flag = ({ letter }: { letter: Letter }) => <img src={dataUrl(flagSvg(letter))} width="36" height="36" alt="" />;
const STEP = { opening: 'Opening Pi…', paying: 'Waiting for Pi…', finishing: 'Raising your flag…' };

/** Flags already bought, and which ship each one flies from. */
function Owned({ me, atSea, onSea }: { me: Me; atSea: OwnShip[]; onSea: (s: OwnShip) => void }) {
  return (
    <ul className="flags">
      {me.flags.map((f) => {
        const ship = atSea.find((s) => s.id === f.ship);
        return (
          <li key={f.id}>
            <Flag letter={f.letter} />
            <label>
              <b>{f.letter}, {FLAG_NAMES[f.letter]}</b>
              <select value={ship?.id ?? ''} onChange={(e) => void captain.fly(f.id, e.target.value || null)}>
                <option value="">Put away</option>
                {atSea.map((s) => <option key={s.id} value={s.id}>{pi(s.amount)}, home {date(s.h)}</option>)}
              </select>
            </label>
            {ship && <button className="link" onClick={() => onSea(ship)}>See it</button>}
          </li>
        );
      })}
    </ul>
  );
}

export function Flags({ me, onSea }: { me: Me; onSea: (s: OwnShip) => void }) {
  const { buying, sale } = useSyncExternalStore(captain.subscribe, () => captain.state);
  const first = me.username[0]?.toUpperCase();
  const [letter, setLetter] = useState<Letter>(isLetter(first) ? first : 'N');
  const atSea = me.ships.filter((s) => s.status === 'at-sea');
  const proving = me.walletAccess !== 'granted';
  const selling = me.shop && (atSea.length > 0 || proving);
  if (!me.flags.length && !selling) return null;

  const bare = atSea.find((s) => !s.f) ?? atSea[0];
  const cost = me.shop && `${me.shop.price} ${me.shop.testPi ? 'Test Pi' : 'Pi'}`;
  return (
    <section className="flagging">
      <h3>{proving ? 'Find your ship with a flag' : me.flags.length ? 'Your flags' : 'Fly a flag'}</h3>
      {me.flags.length > 0 && <Owned me={me} atSea={atSea} onSea={onSea} />}
      {sale && <p className={sale.good ? 'good' : 'problem'} role="status">{sale.words}</p>}
      {selling && (
        <>
          <p>
            {proving
              ? 'Buy a flag from the wallet you staked with. The payment shows which wallet is yours, so Navo can find your ships and raise the flag.'
              : 'Sailors spell with flags, one for each letter. Pick yours and it flies from your ship, where everyone can see it.'}
          </p>
          <div className="trying">
            <ShipArt ship={{ c: bare?.c ?? 2, ...(bare?.ghost ? { ghost: 1 } : {}), f: letter }} />
            <p><b>{letter}</b>{FLAG_NAMES[letter]}</p>
          </div>
          <div className="letters" role="group" aria-label="Choose a flag">
            {LETTERS.map((l) => (
              <button key={l} aria-pressed={l === letter} aria-label={`${l}, ${FLAG_NAMES[l]}`} onClick={() => setLetter(l)} disabled={!!buying}><Flag letter={l} /></button>
            ))}
          </div>
          {canSignIn ? (
            <button className="go" onClick={() => void captain.buy(letter)} disabled={!!buying}>{buying ? STEP[buying] : `Fly ${letter} for ${cost}`}</button>
          ) : (
            <p className="plainly">To buy a flag, open Navo in Pi Browser. Pi payments only work there.</p>
          )}
          <p className="note">You can move it to another ship of yours at any time. A flag is only for show: it doesn't make a ship bigger or move it up. Like every Pi payment, this one is public on Pi's ledger, so someone who looks closely could connect your wallet to your ship.</p>
        </>
      )}
    </section>
  );
}
