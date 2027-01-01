// The places in the middle of the harbour. Each is a building on the sea and a signpost over it.
export type PlaceId = 'mine' | 'home' | 'news' | 'lookout';

/** x is across the sea, like a ship's. The buildings are drawn in art.ts at these spots. */
export const PLACES: { id: PlaceId; x: number; name: string }[] = [
  { id: 'mine', x: 1892, name: 'Your ship' },
  { id: 'home', x: 1964, name: 'Ships home' },
  { id: 'news', x: 2036, name: 'News' },
  { id: 'lookout', x: 2108, name: 'Lookout' },
];
/** How far inland the buildings stand, and how tall they are. */
export const PLACE_FOOT = -66;
export const PLACE_TOP = 12;
