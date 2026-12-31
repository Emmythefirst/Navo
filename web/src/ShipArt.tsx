import type { SeaShip } from '../../shared/api.ts';
import { artFor, dataUrl } from './art.ts';

export function ShipArt({ ship }: { ship: Pick<SeaShip, 'c' | 'ghost'> }) {
  const art = artFor(ship.c, ship.ghost);
  return <img className="art" src={dataUrl(art.svg)} width={art.w} height={art.h} alt="" />;
}
