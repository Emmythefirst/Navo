import { useCallback, useEffect, useState } from 'react';
import type { IslandCount } from '../../shared/api.ts';
import { ISLANDS, STAGES, stageOf } from '../../shared/islands.ts';
import { Note } from './Note.tsx';
import { dataUrl } from './art.ts';
import { count } from './format.ts';
import { islandSvg } from './islandArt.ts';
import { getJson } from './live.ts';

/** Every island in the archipelago, A to Z. Never in order of Pi, and never with an amount of Pi. */
export function IslandsScreen({ changed, signedIn, onOpen, onFind }: { changed: unknown; signedIn: boolean; onOpen: (id: string) => void; onFind: () => void }) {
  const [counts, setCounts] = useState<IslandCount[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    getJson<IslandCount[]>('/api/islands').then(setCounts, () => setFailed(true));
  }, []);
  useEffect(load, [load, changed]);

  return (
    <div className="islands">
      <div className="lead">
        <h2>Every island is a Pi app</h2>
        <p>Captains dock at the app they say their Pi backs. Each new captain adds to the island.</p>
        {failed && <p role="alert">The captains did not load. <button className="link" onClick={load}>Try again</button></p>}
      </div>
      <ul>
        {ISLANDS.map((i) => {
          const captains = counts?.find((c) => c.id === i.id)?.captains;
          return (
            <li key={i.id}>
              <button onClick={() => onOpen(i.id)}>
                <img src={dataUrl(islandSvg(i.id, captains ?? 0))} width="260" height="190" alt="" />
                <b>{i.name}</b>
                <span>{i.category}</span>
                {captains !== undefined && <small>{captains ? `${STAGES[stageOf(captains)]!.name}, ${count(captains)} captain${captains === 1 ? '' : 's'}` : 'No captains yet'}</small>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="lead">
        <h3>Is your app missing?</h3>
        <p>There are tens of thousands of Pi apps. We started with twelve of the most backed in Pi's own directory, and add more by hand.</p>
        <Note about="a-missing-app" ask="Suggest an app" label="Which app, and what does it do?" signedIn={signedIn} onFind={onFind} />
        <p className="small">Navo is not connected to these apps, and they have not endorsed it.</p>
      </div>
    </div>
  );
}
