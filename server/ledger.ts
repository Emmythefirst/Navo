// Reads Ecosystem Directory stakes from Pi's public Mainnet ledger. No key needed.
export const HORIZON = process.env.HORIZON_URL ?? 'https://api.mainnet.minepi.com';
export const MARKER = 'GAZMNERCV4DTWOWARA6QXPPP4U7PZCISSLM4VDMZHRGPDWYCYKSBJ46V';
export const PAGE = 200;

export interface LedgerShip {
  ledgerId: string;
  wallet: string;
  amount: string;
  departedAt: number;
  homeAt: number;
}

export interface LedgerRecord {
  id: string;
  asset: string;
  amount: string;
  paging_token: string;
  last_modified_time: string;
  claimants: {
    destination: string;
    predicate: { not?: { abs_before_epoch?: string; unconditional?: boolean } };
  }[];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getJson<T>(url: string, tries = 6, backoff = 1000): Promise<T> {
  let last = 'no answer';
  for (let i = 0; i < tries; i += 1) {
    if (i) await wait(backoff * 2 ** (i - 1));
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return (await res.json()) as T;
      last = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  // Not the whole address: it can hold someone's wallet, and this ends up in a log.
  const { pathname } = new URL(url);
  throw new Error(`Ledger read failed (${last}): ${pathname.replace(/\/G[A-Z2-7]{55}/, '/a wallet')}`);
}

/** One ledger record to one ship, or null if it is not shaped like a directory stake. */
export function toShip(record: LedgerRecord): LedgerShip | null {
  if (record.asset !== 'native' || record.claimants?.length !== 2) return null;
  if (!record.claimants.some((c) => c.destination === MARKER)) return null;
  const staker = record.claimants.find((c) => c.destination !== MARKER);
  // The text date can have a six-digit year, so only the epoch number is safe to read.
  const homeAt = Number(staker?.predicate?.not?.abs_before_epoch);
  if (!staker || !Number.isSafeInteger(homeAt) || homeAt <= 0) return null;
  return {
    ledgerId: record.id,
    wallet: staker.destination,
    amount: record.amount,
    departedAt: Math.floor(Date.parse(record.last_modified_time) / 1000),
    homeAt,
  };
}

/** Everything still locked or uncollected for one wallet. */
export async function stakesOf(wallet: string): Promise<LedgerShip[]> {
  const out: LedgerShip[] = [];
  let cursor = '';
  for (;;) {
    const { _embedded } = await getJson<{ _embedded: { records: LedgerRecord[] } }>(
      `${HORIZON}/claimable_balances?claimant=${wallet}&limit=${PAGE}&order=asc${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    for (const record of _embedded.records) {
      const ship = toShip(record);
      if (ship?.wallet === wallet) out.push(ship);
    }
    if (_embedded.records.length < PAGE) return out;
    cursor = _embedded.records.at(-1)!.paging_token;
  }
}

interface Operation {
  id: string;
  paging_token: string;
  type: string;
  created_at: string;
  asset?: string;
  amount?: string;
  claimants?: LedgerRecord['claimants'];
  balance_id?: string;
}
interface Effect {
  id: string;
  paging_token: string;
  type: string;
  balance_id?: string;
}

/** Newest first. A wallet with more than 10,000 entries is cut short, which only loses its oldest voyages. */
async function readAll<T extends { paging_token: string }>(path: string): Promise<T[]> {
  const out: T[] = [];
  let cursor = '';
  for (let page = 0; page < 50; page += 1) {
    const { _embedded } = await getJson<{ _embedded: { records: T[] } }>(
      `${HORIZON}${path}?limit=${PAGE}&order=desc${cursor ? `&cursor=${cursor}` : ''}`,
    );
    out.push(..._embedded.records);
    if (_embedded.records.length < PAGE) break;
    cursor = _embedded.records.at(-1)!.paging_token;
    await wait(150);
  }
  return out;
}

export interface PastVoyage extends LedgerShip {
  collectedAt: number;
}

/**
 * Stakes this wallet has already collected. They are gone from the list of balances, but the
 * wallet's own history still shows each one being made and collected.
 */
export async function pastVoyages(wallet: string): Promise<PastVoyage[]> {
  const operations = await readAll<Operation>(`/accounts/${wallet}/operations`);
  const collected = new Map<string, number>();
  for (const op of operations) {
    if (op.type === 'claim_claimable_balance' && op.balance_id) collected.set(op.balance_id, Date.parse(op.created_at) / 1000);
  }
  const made = operations.filter(
    (op) => op.type === 'create_claimable_balance' && op.claimants?.some((c) => c.destination === MARKER),
  );
  if (!made.length || !collected.size) return [];

  // A stake's ledger id is only in the effect of the operation that made it.
  const balanceOf = new Map<string, string>();
  for (const e of await readAll<Effect>(`/accounts/${wallet}/effects`)) {
    if (e.type === 'claimable_balance_created' && e.balance_id) balanceOf.set(String(BigInt(e.id.split('-')[0]!)), e.balance_id);
  }
  return made.flatMap((op) => {
    const ledgerId = balanceOf.get(op.id);
    const collectedAt = ledgerId && collected.get(ledgerId);
    if (!ledgerId || !collectedAt) return [];
    const ship = toShip({
      id: ledgerId,
      asset: op.asset!,
      amount: op.amount!,
      paging_token: '',
      last_modified_time: op.created_at,
      claimants: op.claimants!,
    });
    return ship?.wallet === wallet ? [{ ...ship, collectedAt }] : [];
  });
}

export interface LedgerPage {
  ships: LedgerShip[];
  cursor: string;
  more: boolean;
}
export type ReadPage = (cursor: string) => Promise<LedgerPage>;

/** Oldest first. Pass the last cursor to get only what appeared since. */
export const readPage: ReadPage = async (cursor) => {
  const url = `${HORIZON}/claimable_balances?claimant=${MARKER}&limit=${PAGE}&order=asc${
    cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
  }`;
  const body = await getJson<{ _embedded: { records: LedgerRecord[] } }>(url);
  const { records } = body._embedded;
  return {
    ships: records.map(toShip).filter((s) => s !== null),
    cursor: records.at(-1)?.paging_token ?? cursor,
    more: records.length === PAGE,
  };
};
