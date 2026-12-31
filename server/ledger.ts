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
  throw new Error(`Ledger read failed (${last}): ${url}`);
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
