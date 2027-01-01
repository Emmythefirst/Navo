import type { SeaShip } from '../../shared/api.ts';
import { artFor, dataUrl } from './art.ts';

export function ShipArt({ ship }: { ship: Pick<SeaShip, 'c' | 'ghost' | 'f'> }) {
  const art = artFor(ship.c, ship.ghost, ship.f);
  return <img className="art" src={dataUrl(art.svg)} width={art.w} height={art.h} alt="" />;
}
