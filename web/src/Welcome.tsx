import { useEffect, useRef, useState } from 'react';
import { ShipArt } from './ShipArt.tsx';
import { motion } from './motion.ts';

const KEY = 'navo-welcomed';
// Private browsing can refuse storage. Then the card simply shows again next time.
export const welcomed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};
const remember = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {}
};

/** What this is, in three lines. Shown once, over the living sea, and again from the ? button. */
export function Welcome({ signedIn, onClose, onFind }: { signedIn: boolean; onClose: () => void; onFind: () => void }) {
  const [still, setStill] = useState(motion.still);
  const card = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = card.current!;
    if (!dialog.open) dialog.showModal();
    dialog.focus({ preventScroll: true });
  }, []);
  const leave = (then: () => void) => () => {
    remember();
    then();
  };
  return (
    <dialog className="welcome" ref={card} tabIndex={-1} aria-labelledby="welcome-title" onClose={leave(onClose)} onClick={(e) => e.target === card.current && leave(onClose)()}>
      <div className="scene" aria-hidden="true">{[0, 1, 2, 3, 4].map((c) => <ShipArt key={c} ship={{ c }} />)}</div>
      <div className="words">
        <h2 id="welcome-title">Every ship is someone's real Pi</h2>
        <p>People lock up Pi to back the apps they like. Navo shows each of those stakes as a ship, live from Pi's public ledger.</p>
        <dl>
          <div><dt>Bigger ship, more Pi</dt><dd>From skiffs with a few Pi to whales with 100,000 or more.</dd></div>
          <div><dt>Nearer the harbour, sooner home</dt><dd>A ship comes home when its lock ends. Sail out to see the longest voyages.</dd></div>
          <div><dt>Every island is a Pi app</dt><dd>Captains dock at the app they say their Pi backs, and the island grows.</dd></div>
          <div><dt>One may be yours</dt><dd>Sign in with Pi and Navo finds your ships. Looking around needs no sign-in.</dd></div>
        </dl>
        <div className="choices">
          <button className="go" onClick={leave(onClose)}>Watch the sea</button>
          <button className="go plainly" onClick={leave(onFind)}>{signedIn ? 'See my ships' : 'Find my ship'}</button>
        </div>
        {!motion.phoneAsks() && (
          <label className="calm">
            <span>Keep the sea still</span>
            <input type="checkbox" role="switch" checked={still} onChange={(e) => { motion.ask(e.target.checked); setStill(e.target.checked); }} />
          </label>
        )}
      </div>
    </dialog>
  );
}
