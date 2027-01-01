// The flags sailors spell with: the International Code of Signals, one for each letter.
export const FLAG_NAMES = {
  A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India',
  J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo',
  S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu',
} as const;
export type Letter = keyof typeof FLAG_NAMES;
export const LETTERS = Object.keys(FLAG_NAMES) as Letter[];
export const isLetter = (v: unknown): v is Letter => typeof v === 'string' && Object.hasOwn(FLAG_NAMES, v);

/** What a payment says it is for. The server reads it back from Pi and trusts nothing else. */
export const flagItem = (letter: Letter) => `flag:${letter}`;
export function letterOf(item: unknown): Letter | null {
  const letter = typeof item === 'string' && item.startsWith('flag:') ? item.slice(5) : null;
  return isLetter(letter) ? letter : null;
}
