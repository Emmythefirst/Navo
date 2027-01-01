import type { Homecoming, LiveSnapshot, ShipDetail, ShipPage, Stats } from '../../shared/api.ts';

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json() as Promise<T>;
}

export const getShip = (id: string) => getJson<ShipDetail>(`/api/ships/${id}`);
export const getShips = (order: 'left' | 'home', after: string | null) =>
  getJson<ShipPage>(`/api/ships?order=${order}${after ? `&after=${encodeURIComponent(after)}` : ''}`);

/** One ship of a class (its index in SHIP_CLASSES), or a ghost. */
export const spotShip = (what: number | 'ghost') => getJson<ShipDetail>(`/api/ships/spot?what=${what}`);

let clockOffset = 0;
/** The server's clock in epoch seconds, because phone clocks are often wrong. */
export const now = () => Date.now() / 1000 + clockOffset;

export interface LiveState {
  stats: Stats | null;
  recent: ShipDetail[];
  /** newest first */
  home: Homecoming[];
  /** false when neither the live stream nor polling is getting through */
  connected: boolean;
}

/** Live updates over server-sent events, or by asking every 8 seconds where those are blocked. */
export class Live {
  state: LiveState = { stats: null, recent: [], home: [], connected: true };
  private readonly watchers = new Set<() => void>();
  private readonly departures = new Set<(ship: ShipDetail) => void>();
  private readonly homecomings = new Set<(ship: Homecoming) => void>();
  private source: EventSource | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private failures = 0;

  start() {
    this.listen();
    // If the stream has said nothing by now, something between us is holding it back.
    setTimeout(() => {
      if (!this.state.stats) this.startPolling();
    }, 6000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.source?.readyState === EventSource.CLOSED) this.listen();
    });
  }

  subscribe = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => void this.watchers.delete(watcher);
  };

  onLeft(listener: (ship: ShipDetail) => void) {
    this.departures.add(listener);
    return () => void this.departures.delete(listener);
  }

  onHome(listener: (ship: Homecoming) => void) {
    this.homecomings.add(listener);
    return () => void this.homecomings.delete(listener);
  }

  private set(change: Partial<LiveState>) {
    this.state = { ...this.state, ...change };
    for (const w of this.watchers) w();
  }

  private listen() {
    this.source?.close();
    const source = new EventSource('/api/live');
    this.source = source;
    source.addEventListener('snapshot', (e) => {
      this.failures = 0;
      this.stopPolling();
      this.take(JSON.parse(e.data));
    });
    source.addEventListener('stats', (e) => this.set({ stats: JSON.parse(e.data), connected: true }));
    source.addEventListener('left', (e) => this.arrive([JSON.parse(e.data)]));
    source.addEventListener('home', (e) => this.dock([JSON.parse(e.data)]));
    source.onerror = () => {
      this.failures += 1;
      // Someone still looking at empty numbers should not wait for a second try.
      if (this.failures >= 2 || !this.state.stats) this.startPolling();
    };
  }

  private take(snapshot: LiveSnapshot) {
    clockOffset = snapshot.now - Date.now() / 1000;
    const first = !this.state.stats;
    this.set({ stats: snapshot.stats, connected: true });
    if (first) this.set({ recent: snapshot.recent, home: snapshot.home });
    else {
      this.arrive(snapshot.recent.toReversed());
      this.dock(snapshot.home.toReversed());
    }
  }

  /** Oldest first. Ships we already know are skipped, so a reconnect never repeats one. */
  private arrive(ships: ShipDetail[]) {
    const known = new Set(this.state.recent.map((s) => s.id));
    const newest = this.state.recent[0]?.departedAt ?? 0;
    const fresh = ships.filter((s) => !known.has(s.id) && s.departedAt >= newest);
    if (!fresh.length) return;
    this.set({ recent: [...fresh.toReversed(), ...this.state.recent].slice(0, 20) });
    for (const ship of fresh) for (const d of this.departures) d(ship);
  }

  private dock(ships: Homecoming[]) {
    const known = new Set(this.state.home.map((s) => s.key));
    const newest = this.state.home[0]?.at ?? 0;
    const fresh = ships.filter((s) => !known.has(s.key) && s.at >= newest);
    if (!fresh.length) return;
    this.set({ home: [...fresh.toReversed(), ...this.state.home].slice(0, 20) });
    for (const ship of fresh) for (const h of this.homecomings) h(ship);
  }

  private startPolling() {
    if (this.poll) return;
    const ask = () =>
      getJson<LiveSnapshot>('/api/recent').then(
        (s) => this.take(s),
        () => this.set({ connected: false }),
      );
    void ask();
    this.poll = setInterval(ask, 8000);
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }
}

export const live = new Live();
