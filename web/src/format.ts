import { DAY, YEAR } from '../../shared/world.ts';

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en', { maximumFractionDigits: 7 });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const count = (n: number) => whole.format(n);
export const pi = (amount: string) => `${exact.format(Number(amount))} Pi`;
export const date = (epoch: number) => day.format(epoch * 1000);

const say = (n: number, unit: string) => `${whole.format(n)} ${unit}${n === 1 ? '' : 's'}`;

/** A length of time in one plain unit: "40 seconds", "3 hours", "29 days", "4 years". */
export function span(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 60) return say(Math.floor(s), 'second');
  if (s < 3600) return say(Math.floor(s / 60), 'minute');
  // A one-day lock is a few seconds short of a day once it is on the ledger.
  if (s < DAY * 0.99) return say(Math.floor(s / 3600), 'hour');
  if (s < 120 * DAY) return say(Math.round(s / DAY), 'day');
  if (s < 2 * YEAR) return say(Math.round(s / (YEAR / 12)), 'month');
  if (s <= 100 * YEAR) return say(Math.round(s / YEAR), 'year');
  return 'more than 100 years';
}

export const ago = (seconds: number) => (seconds < 5 ? 'just now' : `${span(seconds)} ago`);
