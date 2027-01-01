import type { Me, OwnShip } from '../../shared/api.ts';
import { STAGES, islandOf } from '../../shared/islands.ts';
import { DAY, SHIP_CLASSES } from '../../shared/world.ts';
import { count, date, span } from './format.ts';

export interface News {
  words: string;
  ship?: OwnShip;
  island?: string;
}

/** What changed for a captain while they were away, most important first. Only things that happened. */
export function newsFor(me: Me, now: number): News[] {
  if (!me.away) return [];
  const { since, islands } = me.away;
  const news: News[] = [];
  const kind = (s: OwnShip) => (s.ghost ? 'ghost ship' : SHIP_CLASSES[s.c]!.toLowerCase());

  const home = me.ships.filter((s) => s.status === 'home' && s.h > since);
  if (home.length === 1) news.push({ ship: home[0]!, words: `Your ${kind(home[0]!)} came home on ${date(home[0]!.h)}.` });
  else if (home.length) news.push({ ship: home[0]!, words: `${count(home.length)} of your ships came home.` });

  const atSea = me.ships.filter((s) => s.status === 'at-sea');
  const left = atSea.filter((s) => s.departedAt > since);
  if (left.length === 1) news.push({ ship: left[0]!, words: `Your new ${kind(left[0]!)} set sail on ${date(left[0]!.departedAt)}.` });
  else if (left.length) news.push({ ship: left[0]!, words: `${count(left.length)} new ships of yours set sail.` });

  // A ghost ship never gets a countdown.
  const next = atSea.filter((s) => s.departedAt <= since && !s.ghost && s.h > now).toSorted((a, b) => a.h - b.h)[0];
  if (next && now - since >= DAY) {
    news.push({ ship: next, words: `${atSea.length === 1 ? `Your ${kind(next)}` : 'Your next ship home'} is ${span(now - since)} closer, with ${span(next.h - now)} to go.` });
  }

  for (const { id, more, stage } of islands) {
    const grew = stage === undefined ? '' : ` It is a ${STAGES[stage]!.name.toLowerCase()} now.`;
    news.push({ island: id, words: `${more === 1 ? 'Another captain' : `${count(more)} more captains`} docked at ${islandOf(id)!.name}.${grew}` });
  }
  return news;
}
