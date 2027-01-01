// The islands. Each is a real Mainnet app from Pi's Ecosystem directory, read there on 1 January 2027.
// Descriptions are ours, written from what each app says about itself. Ids are stored: never change one.
export interface Island {
  id: string;
  name: string;
  /** the name in the directory, where ours is a translation */
  local?: string;
  category: string;
  about: string;
}

export const ISLANDS: Island[] = [
  { id: 'bnpi', name: 'BNPi', category: 'Travel', about: 'A booking network for real trips, with a place to meet other travellers.' },
  { id: 'care-for-pi', name: 'Care for Pi', category: 'Social', about: 'A forum where pioneers bring questions, bugs and ideas to app developers and the Core Team.' },
  { id: 'cidi-games', name: 'CiDi Games', category: 'Games', about: 'Many games in one place, to play right inside Pi Browser.' },
  { id: 'destiny-tarot', name: 'Destiny & tarot', category: 'Lifestyle', about: 'Tarot, and a look at what your destiny might hold. In Korean.' },
  { id: 'dragon-island-legends', name: 'Dragon Island Legends', local: '龙境传说', category: 'Games', about: 'A strategy game about raising dragons, trading them and taking them into battle.' },
  { id: 'fruity-pi', name: 'Fruity Pi', category: 'Games', about: 'A colourful puzzle about merging fruit, to see how far you can get.' },
  { id: 'map-of-pi', name: 'Map of Pi', category: 'Commerce', about: 'Find sellers and local deals near you, and shop with Pi.' },
  { id: 'pet-for-pi', name: 'Pet for Pi', category: 'Games', about: 'Raise a digital pet, breed it and trade it with others.' },
  { id: 'reputa-score', name: 'Reputa Score', category: 'Utilities', about: 'Turns what you do on Pi into a reputation, with network insights and scam protection.' },
  { id: 'slice-of-pi', name: 'Slice of Pi', category: 'Games', about: 'Slice ingredients cleanly and blend smoothies for a high score.' },
  { id: 'thepitogo', name: 'Thepitogo', category: 'Travel', about: 'Travel services and a social space for travellers, paid for in Pi.' },
  { id: 'world-of-pi', name: 'World of Pi', category: 'Games', about: 'Test your skill against other pioneers in different kinds of games.' },
];
export const islandOf = (id: string) => ISLANDS.find((i) => i.id === id);

// An island grows with the number of captains who docked a real ship there, never with Pi.
export const STAGES = [
  { name: 'Beach', from: 0 },
  { name: 'Settlement', from: 1 },
  { name: 'Village', from: 11 },
  { name: 'Town', from: 51 },
  { name: 'City', from: 201 },
  { name: 'Metropolis', from: 501 },
];
export const stageOf = (captains: number) => STAGES.findLastIndex((s) => captains >= s.from);

/** A new choice can be changed for this long, in case of a slip. */
export const SECOND_THOUGHTS = 3600;
/** After that a ship can move to another island this often. */
export const MOVE_EVERY = 30 * 86_400;
