// Reads Ecosystem Directory stakes from Pi's public Mainnet ledger. No key needed.
// Try it: node reference/stakes.mjs
export const HORIZON = 'https://api.mainnet.minepi.com';
export const ECOSYSTEM = 'GAZMNERCV4DTWOWARA6QXPPP4U7PZCISSLM4VDMZHRGPDWYCYKSBJ46V';
const PAGE = 200;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function getJson(url, tries = 6) {
  for (let i = 0; i < tries; i += 1) {
    const res = await fetch(url).catch(() => null);
    if (res?.ok) return res.json();
    if (res && res.status !== 429 && res.status < 500) throw new Error(`HTTP ${res.status} for ${url}`);
    await wait(1000 * 2 ** i);
  }
  throw new Error(`Gave up on ${url}`);
}

// One ledger record -> one ship. Returns null if it is not shaped like a directory stake.
export function toShip(record) {
  if (record.asset !== 'native' || record.claimants?.length !== 2) return null;
  if (!record.claimants.some((c) => c.destination === ECOSYSTEM)) return null;
  const staker = record.claimants.find((c) => c.destination !== ECOSYSTEM);
  const unlock = Number(staker?.predicate?.not?.abs_before_epoch);
  if (!unlock) return null;
  return {
    id: record.id,
    cursor: record.paging_token,
    wallet: staker.destination, // server only: never send to the browser for unclaimed ships
    amount: record.amount, // keep as a string: 7 decimal places
    departedAt: Math.floor(Date.parse(record.last_modified_time) / 1000),
    homeAt: unlock,
  };
}

// 0 = just left, 1 = home. Home ships stay on the ledger until the staker collects the Pi.
export const progress = (ship, now = Date.now() / 1000) =>
  Math.min(1, Math.max(0, (now - ship.departedAt) / (ship.homeAt - ship.departedAt || 1)));

// Oldest first. Pass the last cursor to get only ships that appeared since.
export async function* shipsSince(cursor = '') {
  let next = cursor;
  while (true) {
    const url = `${HORIZON}/claimable_balances?claimant=${ECOSYSTEM}&limit=${PAGE}&order=asc`
      + (next ? `&cursor=${encodeURIComponent(next)}` : '');
    const { records } = (await getJson(url))._embedded;
    for (const record of records) {
      next = record.paging_token;
      const ship = toShip(record);
      if (ship) yield ship;
    }
    if (records.length < PAGE) return;
    await wait(200); // 47 quick requests in a row triggered HTTP 429
  }
}

export async function shipsOf(wallet) {
  const url = `${HORIZON}/claimable_balances?claimant=${wallet}&limit=${PAGE}`;
  return (await getJson(url))._embedded.records.map(toShip).filter(Boolean);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  const url = `${HORIZON}/claimable_balances?claimant=${ECOSYSTEM}&limit=5&order=desc`;
  const ships = (await getJson(url))._embedded.records.map(toShip).filter(Boolean);
  for (const s of ships) {
    console.log(`${Number(s.amount)} Pi, left ${new Date(s.departedAt * 1000).toISOString()}, home ${new Date(s.homeAt * 1000).toISOString()}`);
  }
}
