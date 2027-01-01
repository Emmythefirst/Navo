import 'pixi.js/unsafe-eval'; // Pixi's version that works under our no-eval security policy
import { Application, Container, Graphics, Sprite, Text, Texture, TilingSprite } from 'pixi.js';
import type { Homecoming, SeaShip, ShipDetail } from '../../../shared/api.ts';
import { unpackOverview } from '../../../shared/overview.ts';
import { TILE, WORLD_H, WORLD_W, secondsToY } from '../../../shared/world.ts';
import type { Letter } from '../../../shared/flags.ts';
import { type Art, GHOSTS, HARBOUR, LAND, MASTS, SHIPS, TOWN, TOWN_ABOVE, WHALE_BELOW, dataUrl } from '../art.ts';
import { POLE, poleSvg } from '../flags.ts';
import { ago, span, title } from '../format.ts';
import { getJson, now } from '../live.ts';
import { PLACES, PLACE_FOOT, PLACE_TOP, type PlaceId } from '../places.ts';
import { LightField } from './lights.ts';

const MAX_ZOOM = 2.6;
/** Between these zooms, points of light turn into ships. */
const LIGHTS_ONLY = 0.42;
const SHIPS_ONLY = 0.6;
const TILE_LIFE = 90_000;
/** From this width the cards sit beside the harbour instead of over it. */
const WIDE = 1100;
/** Gulls keep to the water near the harbour. */
const GULLS = 3;
const GULL_REACH = 2600;
const LAUNCH_REACH = 520;

// The water darkens with the length of the wait: [y, colour].
const DEPTHS: [number, string][] = [
  [0, '#3f86e0'],
  [2700, '#2f72d2'],
  [7000, '#245fbd'],
  [14000, '#1b4a9f'],
  [22500, '#143780'],
  [27500, '#0c2358'],
  [WORLD_H, '#08173f'],
];

/** How wide a ship is drawn, from its compressed size. Twice as wide for about every 60 times more Pi. */
export const shipWidth = (size: number) => 18 * 1.04 ** size;

interface Afloat {
  ship: SeaShip;
  y: number;
  phase: number;
  sprite: Sprite | null;
  /** whales only: the shape below the water and the ring it makes when it breaks the surface */
  below?: { shadow: Sprite; ripple: Sprite };
  flag?: Sprite;
  /** belongs to the person looking */
  mine?: { label: Text | null };
}
interface Docking {
  home: Homecoming;
  x: number;
  y: number;
  age: number;
  /** seconds since it reached the quay, or -1 while still sailing in */
  docked: number;
  sprite: Sprite;
  label: Text;
  flags: Graphics;
  ripple: Sprite;
}
interface Launch {
  ship: ShipDetail;
  x: number;
  y: number;
  age: number;
  sprite: Sprite;
  label: Text;
}
interface Flight {
  from: View;
  to: View;
  t: number;
  seconds: number;
  dip: number;
}
export interface View {
  /** centre of the screen across the sea */
  x: number;
  /** bottom of the screen, distance from the harbour */
  y: number;
  zoom: number;
}
export interface Look extends View {
  width: number;
  height: number;
  /** distance from the harbour at the middle of the screen */
  middle: number;
}

interface Options {
  still: boolean;
  onTap: (id: string | null) => void;
  onPlace: (id: PlaceId) => void;
  onLook: (look: Look) => void;
}

const SAIL_IN = 9;
const STAY = 7;
const SAIL_IN_FROM = 300;
/** Piers stand this far apart along the quay, the first at 75. */
const PIER = 100;

// A whale is under water most of the time and comes up for a while.
const WHALE_CYCLE = 34;
const WHALE_UP = 13;
const ROCK_REACH = 320;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const ease = (t: number) => clamp(t, 0, 1) ** 2 * (3 - 2 * clamp(t, 0, 1));
const phaseOf = (id: string) => ((id.charCodeAt(0) * 31 + id.charCodeAt(1) * 7 + id.charCodeAt(2)) % 628) / 100;

async function drawTexture(art: Art, scale: number): Promise<Texture> {
  const img = new Image();
  img.src = dataUrl(art.svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(art.w * scale);
  canvas.height = Math.ceil(art.h * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const texture = Texture.from(canvas);
  texture.source.autoGenerateMipmaps = true;
  texture.source.updateMipmaps();
  return texture;
}

function waterTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const ramp = ctx.createLinearGradient(0, 1024, 0, 0);
  for (const [y, colour] of DEPTHS) ramp.addColorStop(y / WORLD_H, colour);
  ctx.fillStyle = ramp;
  ctx.fillRect(0, 0, 4, 1024);
  return Texture.from(canvas);
}

function rippleTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 110;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(128, 55, 122, 50, 0, 0, Math.PI * 2);
  ctx.stroke();
  return Texture.from(canvas);
}

/** Light from the lighthouse, fading as it goes. */
function beamTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createLinearGradient(0, 0, 480, 0);
  fade.addColorStop(0, 'rgb(255 255 255 / 0.42)');
  fade.addColorStop(1, 'rgb(255 255 255 / 0)');
  ctx.fillStyle = fade;
  ctx.beginPath();
  ctx.moveTo(0, 58);
  ctx.lineTo(480, 0);
  ctx.lineTo(480, 128);
  ctx.lineTo(0, 70);
  ctx.fill();
  return Texture.from(canvas);
}

function labelFor(text: string) {
  return new Text({
    text,
    style: { fontFamily: '"Sofia Sans Variable", sans-serif', fontWeight: '700', fontSize: 15, fill: '#ffffff', stroke: { color: '#0a2140', width: 4, join: 'round' }, align: 'center' },
    resolution: 2,
    anchor: { x: 0.5, y: 0 },
  });
}

function waveTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.5;
  // Hand-placed so the repeat does not show as a grid.
  for (const [x, y, w] of [[40, 60, 34], [250, 30, 22], [390, 110, 40], [130, 170, 26], [300, 220, 34], [60, 300, 22], [440, 310, 28], [200, 360, 40], [340, 430, 24], [90, 450, 34]] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w / 4, y - 7, x + w / 2, y);
    ctx.quadraticCurveTo(x + (w * 3) / 4, y + 7, x + w, y);
    ctx.stroke();
  }
  return Texture.from(canvas);
}

export class SeaEngine {
  private start = 1.3;
  private view: View = { x: WORLD_W / 2, y: 0, zoom: 1.3 };
  private gulls: { body: Graphics; shadow: Graphics; x: number; y: number; speed: number; beat: number }[] = [];
  private readonly beam = new Sprite();
  private readonly world = new Container();
  private readonly fleet = new Container();
  private readonly ring = new Sprite();
  private readonly lights = new LightField();
  private waves!: TilingSprite;
  private live: Texture[] = [];
  private ghosts: Texture[] = [];

  private readonly afloat = new Map<string, Afloat>();
  private readonly tiles = new Map<string, { at: number; ids: string[] }>();
  private readonly pool: Sprite[] = [];
  private launches: Launch[] = [];
  private queue: ShipDetail[] = [];
  private dockings: Docking[] = [];
  private homeQueue: Homecoming[] = [];
  private readonly deep = new Container();
  private readonly cloths = new Map<Letter, Texture>();
  private whaleBelow!: Texture;
  private ripple!: Texture;

  private flight: Flight | null = null;
  private drift = { x: 0, y: 0 };
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private pressed: { x: number; y: number; at: number; moved: boolean } | null = null;
  private selected: string | null = null;

  private clock = 0;
  private sinceCheck = 1;
  private lightsAt = 0;
  private lastLook = '';
  private readonly undo: (() => void)[] = [];
  private readonly app: Application;
  private readonly host: HTMLElement;
  private readonly o: Options;

  private constructor(app: Application, host: HTMLElement, o: Options) {
    this.app = app;
    this.host = host;
    this.o = o;
  }

  static async create(host: HTMLElement, options: Options): Promise<SeaEngine> {
    const app = new Application();
    await app.init({
      preference: 'webgl',
      width: host.clientWidth,
      height: host.clientHeight,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      antialias: false,
      background: '#2f72d2',
      powerPreference: 'low-power',
    });
    const engine = new SeaEngine(app, host, options);
    await engine.build();
    return engine;
  }

  destroy() {
    for (const f of this.undo) f();
    this.app.destroy({ removeView: true }, { children: true });
  }

  private get w() {
    return this.app.screen.width;
  }
  private get h() {
    return this.app.screen.height;
  }

  private async build() {
    this.start = this.w >= 800 ? 1.7 : clamp(this.w / 300, 1, 1.3);
    this.view.zoom = this.start;
    const [live, ghosts, shore, townArt, below] = await Promise.all([
      Promise.all(SHIPS.map((a) => drawTexture(a, 2.5))),
      Promise.all(GHOSTS.map((a) => drawTexture(a, 2.5))),
      drawTexture(HARBOUR, 2),
      drawTexture(TOWN, 2.5),
      drawTexture(WHALE_BELOW, 2),
      document.fonts.load('700 20px "Sofia Sans Variable"').catch(() => {}),
    ]);
    this.live = live;
    this.ghosts = ghosts;
    this.whaleBelow = below;
    this.ripple = rippleTexture();

    // World positions are (x, -y): out to sea is up the screen.
    const water = new Sprite(waterTexture());
    water.position.set(-WORLD_W, -WORLD_H * 1.0);
    water.width = WORLD_W * 3;
    water.height = WORLD_H;
    const farWater = new Graphics().rect(-WORLD_W, -WORLD_H - 4000, WORLD_W * 3, 4002).fill('#08173f');
    this.waves = new TilingSprite({ texture: waveTexture(), width: this.w, height: this.h });

    const land = new Graphics().rect(-WORLD_W, 20, WORLD_W * 3, 6000).fill(LAND);
    const quay = new Container();
    for (let x = -HARBOUR.w; x < WORLD_W + HARBOUR.w; x += HARBOUR.w) {
      const s = new Sprite(shore);
      s.width = HARBOUR.w * 0.5 + 0.5;
      s.height = HARBOUR.h * 0.5;
      s.position.set(x, -13);
      const t = new Sprite(shore);
      t.width = s.width;
      t.height = s.height;
      t.position.set(x + HARBOUR.w / 2, -13);
      quay.addChild(s, t);
    }
    const town = new Sprite(townArt);
    town.setSize(TOWN.w / 2, TOWN.h / 2);
    town.position.set(WORLD_W / 2 - TOWN.w / 4, -13 - TOWN_ABOVE / 2);
    this.beam.texture = beamTexture();
    this.beam.anchor.set(0, 0.5);
    this.beam.setSize(240, 64);
    this.beam.position.set(PLACES.find((p) => p.id === 'lookout')!.x, -PLACE_TOP + 7);
    this.beam.visible = !this.o.still;
    this.ring.texture = this.ripple;
    this.ring.anchor.set(0.5);
    this.ring.visible = false;
    this.fleet.sortableChildren = true;
    const back = new Container();
    back.addChild(farWater, water);
    this.world.addChild(land, this.deep, quay, this.ring, this.fleet, this.beam, town);
    if (!this.o.still) this.hatch();
    this.app.stage.addChild(back, this.waves, this.lights.mesh, this.world);
    this.back = back;

    this.host.append(this.app.canvas);
    this.app.canvas.setAttribute('aria-hidden', 'true');
    this.view.y = this.lowest();
    this.bind();
    this.app.ticker.add((t) => this.frame(Math.min(t.elapsedMS, 300) / 1000));
  }
  private back!: Container;

  private hatch() {
    for (let i = 0; i < GULLS; i += 1) {
      const body = new Graphics()
        .moveTo(-11, 1).quadraticCurveTo(-6, -7, 0, 0).quadraticCurveTo(6, -7, 11, 1)
        .stroke({ color: '#ffffff', width: 2.6, cap: 'round', join: 'round' })
        .ellipse(0, 0.6, 2.2, 1.6).fill('#ffffff');
      const shadow = new Graphics().ellipse(0, 0, 7, 2).fill({ color: '#0a2140', alpha: 0.22 });
      this.world.addChild(shadow, body);
      this.gulls.push({ body, shadow, x: WORLD_W / 2 - 180 + i * 130, y: 60 + i * 85, speed: 20 + i * 6, beat: i * 2 });
    }
  }

  private fly(dt: number, near: number) {
    const { x, y, zoom } = this.view;
    const edge = this.w / 2 / zoom + 30;
    for (const g of this.gulls) {
      g.x += g.speed * dt;
      const middle = y + this.h / 2 / zoom;
      // Out of sight, it turns up again on the other side, at another height.
      if (Math.abs(g.x - x) > edge || Math.abs(g.y - middle) > this.h / zoom) {
        g.x = x - Math.sign(g.speed) * edge * 0.98;
        g.y = Math.max(40, y + ((0.3 + ((g.beat * 0.37) % 0.5)) * this.h) / zoom);
      }
      g.beat += dt;
      const seen = near > 0.5 && g.y < GULL_REACH;
      g.body.visible = g.shadow.visible = seen;
      if (!seen) continue;
      // A few wing beats, then a glide.
      const flap = g.beat % 5 < 1.8 ? Math.cos(g.beat * 11) : 0.75;
      const lift = Math.sin(g.beat * 0.9) * 5;
      g.body.position.set(g.x, -g.y - 26 - lift);
      g.body.scale.set(1, flap);
      g.shadow.position.set(g.x, -g.y);
    }
    this.beam.alpha = near;
    this.beam.rotation = -Math.PI / 2 + Math.sin(this.clock * 0.35) * 1.15;
  }

  // ---- moving around ----

  private smallest() {
    return clamp(this.w / WORLD_W, 0.0975, 0.5);
  }
  private lowest(zoom = this.view.zoom) {
    if (this.selected) return -this.h * 0.62 / zoom; // room to lift a ship at the quay clear of the panel
    // Seen from high up the houses are tiny, so less shore is needed.
    // Close up there has to be room for the signposts, and on a phone for the cards under them.
    const shore = -PLACE_FOOT * zoom + (this.w >= WIDE ? 70 : 202);
    return -(160 + (shore - 160) * clamp((zoom - LIGHTS_ONLY) / (SHIPS_ONLY - LIGHTS_ONLY), 0, 1)) / zoom;
  }
  private keepInside(v: View): View {
    const zoom = clamp(v.zoom, this.smallest(), MAX_ZOOM);
    const half = this.w / 2 / zoom;
    return {
      zoom,
      x: half * 2 >= WORLD_W ? WORLD_W / 2 : clamp(v.x, half, WORLD_W - half),
      y: clamp(v.y, this.lowest(zoom), Math.max(this.lowest(zoom), WORLD_H - this.h / zoom)),
    };
  }
  private toWorld(sx: number, sy: number) {
    const { x, y, zoom } = this.view;
    return { x: x + (sx - this.w / 2) / zoom, y: y + (this.h - sy) / zoom };
  }

  private flyTo(to: View, seconds = 1.6) {
    this.drift = { x: 0, y: 0 };
    const target = this.keepInside(to);
    const far = (Math.abs(target.y - this.view.y) * this.view.zoom) / this.h;
    if (this.o.still) {
      this.view = target;
      this.flight = null;
      return;
    }
    // Long trips rise above the sea on the way, so the distance can be felt.
    this.flight = { from: this.view, to: target, t: 0, seconds: far > 2 ? 2.2 : seconds, dip: far > 2 ? 0.72 : 0 };
  }

  /** Puts a distance from the harbour in the middle of the screen. Home is the middle of the harbour. */
  goTo(y: number) {
    const zoom = Math.max(this.view.zoom, this.smallest());
    this.flyTo({ x: y <= 0 ? WORLD_W / 2 : this.view.x, zoom, y: y <= 0 ? this.lowest(zoom) : y - this.h / 2 / zoom });
  }

  goToShip(ship: SeaShip) {
    this.selected = ship.id;
    // It cannot be leaving the quay and out at its place at the same time.
    this.queue = this.queue.filter((s) => s.id !== ship.id);
    for (const l of this.launches) if (l.ship.id === ship.id) l.y = Infinity;
    const zoom = Math.max(this.view.zoom, 1.5);
    // A little above the middle, to stay clear of the panel.
    this.flyTo({ x: ship.x, zoom, y: secondsToY(ship.h - now()) - (this.h * 0.56) / zoom });
    this.add([ship]);
  }

  /** The captain's own ships, at their exact places, each with a label. */
  setMine(ships: SeaShip[]) {
    const ids = new Set(ships.map((s) => s.id));
    for (const [id, a] of this.afloat) {
      if (!a.mine || ids.has(id)) continue;
      this.release(a);
      this.afloat.delete(id);
    }
    for (const ship of ships) {
      const old = this.afloat.get(ship.id);
      if (old?.mine) {
        if (old.ship.f !== ship.f) this.release(old); // drawn again with its new flag
        old.ship = ship;
        continue;
      }
      if (old) this.release(old);
      this.afloat.set(ship.id, { ship, y: secondsToY(ship.h - now()), phase: phaseOf(ship.id), sprite: null, mine: { label: null } });
    }
  }

  select(id: string | null) {
    if (id === this.selected) return;
    this.selected = id;
    const ship = id ? (this.launches.find((l) => l.ship.id === id) ?? this.afloat.get(id)) : null;
    const { x, y, zoom } = this.view;
    if (!id && y < this.lowest()) this.flyTo(this.view, 0.4);
    // The panel covers the lower part of the screen.
    else if (ship && (ship.y - y) * zoom < this.h * 0.45) this.flyTo({ x, zoom, y: ship.y - (this.h * 0.55) / zoom }, 0.4);
  }

  zoomBy(factor: number, sx = this.w / 2, sy = this.h / 2) {
    const anchor = this.toWorld(sx, sy);
    const zoom = clamp(this.view.zoom * factor, this.smallest(), MAX_ZOOM);
    this.view = this.keepInside({ zoom, x: anchor.x - (sx - this.w / 2) / zoom, y: anchor.y - (this.h - sy) / zoom });
  }

  /** One press of a zoom button. */
  zoomStep(factor: number) {
    const from = this.flight?.to ?? this.view;
    const zoom = clamp(from.zoom * factor, this.smallest(), MAX_ZOOM);
    const atHome = from.y <= this.lowest(from.zoom) + 1;
    this.flyTo({ zoom, x: from.x, y: atHome ? this.lowest(zoom) : from.y + this.h / 2 / from.zoom - this.h / 2 / zoom }, 0.3);
  }

  toggleWhole() {
    const whole = this.view.zoom <= LIGHTS_ONLY;
    const middle = this.view.y + this.h / 2 / this.view.zoom;
    const zoom = whole ? this.start : this.smallest();
    const atHome = this.view.y <= this.lowest() + 1;
    this.flyTo({ x: this.view.x, zoom, y: atHome ? this.lowest(zoom) : middle - this.h / 2 / zoom });
  }

  /** Stops everything that moves by itself, or lets it go again. */
  setStill(still: boolean) {
    this.o.still = still;
    this.beam.visible = !still;
    for (const g of this.gulls.splice(0)) {
      g.body.destroy();
      g.shadow.destroy();
    }
    if (!still) this.hatch();
  }

  nudge(dx: number, dy: number) {
    const { x, y, zoom } = this.view;
    this.flyTo({ zoom, x: x + (dx * this.w * 0.5) / zoom, y: y + (dy * this.h * 0.5) / zoom }, 0.4);
  }

  private bind() {
    const el = this.app.canvas;
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void) => {
      el.addEventListener(k, f, { passive: false });
      this.undo.push(() => el.removeEventListener(k, f));
    };
    const spot = (e: PointerEvent | WheelEvent) => {
      const box = el.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    on('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      this.flight = null;
      this.drift = { x: 0, y: 0 };
      const at = spot(e);
      this.fingers.set(e.pointerId, at);
      this.pressed = this.fingers.size === 1 ? { ...at, at: performance.now(), moved: false } : null;
    });
    on('pointermove', (e) => {
      const old = this.fingers.get(e.pointerId);
      if (!old) return;
      const at = spot(e);
      if (this.fingers.size === 1) {
        if (this.pressed && !this.pressed.moved && Math.hypot(at.x - this.pressed.x, at.y - this.pressed.y) < 8) return;
        if (this.pressed) this.pressed.moved = true;
        const { x, y, zoom } = this.view;
        const dx = (old.x - at.x) / zoom;
        const dy = (at.y - old.y) / zoom;
        this.view = this.keepInside({ zoom, x: x + dx, y: y + dy });
        const gap = Math.max(8, performance.now() - (this.movedAt || 0)) / 1000;
        this.movedAt = performance.now();
        this.drift = { x: this.drift.x * 0.6 + (dx / gap) * 0.4, y: this.drift.y * 0.6 + (dy / gap) * 0.4 };
      } else {
        const other = [...this.fingers].find(([id]) => id !== e.pointerId)![1];
        const before = Math.hypot(old.x - other.x, old.y - other.y);
        const after = Math.hypot(at.x - other.x, at.y - other.y);
        const mid = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
        if (before > 10) this.zoomBy(after / before, mid.x, mid.y);
        const { x, y, zoom } = this.view;
        this.view = this.keepInside({ zoom, x: x - (at.x - old.x) / 2 / zoom, y: y + (at.y - old.y) / 2 / zoom });
        this.drift = { x: 0, y: 0 };
      }
      this.fingers.set(e.pointerId, at);
    });
    const lift = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return;
      const press = this.pressed;
      this.pressed = null;
      if (performance.now() - this.movedAt > 80 || this.o.still) this.drift = { x: 0, y: 0 };
      if (press && !press.moved && e.type === 'pointerup' && performance.now() - press.at < 600) this.tap(press.x, press.y);
    };
    on('pointerup', lift);
    on('pointercancel', lift);
    on('wheel', (e) => {
      e.preventDefault();
      this.flight = null;
      const at = spot(e);
      if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-e.deltaY * 0.01), at.x, at.y);
      else {
        const { x, y, zoom } = this.view;
        this.view = this.keepInside({ zoom, x: x + e.deltaX / zoom, y: y - e.deltaY / zoom });
      }
    });
    const resize = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = this.host;
      if (!w || !h) return;
      const atHome = this.view.y <= this.lowest() + 1;
      this.app.renderer.resize(w, h);
      this.waves.setSize(w, h);
      this.view = this.keepInside(atHome ? { ...this.view, y: this.lowest() } : this.view);
    });
    resize.observe(this.host);
    this.undo.push(() => resize.disconnect());
  }
  private movedAt = 0;

  private tap(sx: number, sy: number) {
    if (this.view.zoom < LIGHTS_ONLY) {
      const at = this.toWorld(sx, sy);
      this.flyTo({ x: at.x, zoom: this.start, y: at.y - this.h / 2 / this.start }, 1);
      return;
    }
    const at = this.toWorld(sx, sy);
    const place = at.y < PLACE_TOP && at.y > PLACE_FOOT ? PLACES.find((p) => Math.abs(p.x - at.x) < 28) : null;
    if (place) {
      this.o.onPlace(place.id);
      return;
    }
    const reach = 24 / this.view.zoom;
    let best: string | null = null;
    let bestScore = Infinity;
    const consider = (id: string, x: number, y: number, size: number, art: Art) => {
      const w = shipWidth(size);
      const h = (w * art.h) / art.w;
      const dx = Math.abs(at.x - x);
      const dy = Math.abs(at.y - (y + h * 0.42));
      if (dx > Math.max(reach, w / 2) || dy > Math.max(reach, h / 2)) return;
      const score = Math.hypot(dx, dy) / Math.max(reach, w / 2);
      if (score < bestScore) {
        bestScore = score;
        best = id;
      }
    };
    for (const a of this.afloat.values()) if (a.sprite) consider(a.ship.id, a.sprite.x, a.y, a.ship.s, SHIPS[a.ship.c]!);
    for (const l of this.launches) consider(l.ship.id, l.x, l.y, l.ship.s, SHIPS[l.ship.c]!);
    this.o.onTap(best);
  }

  // ---- ships ----

  /** A ship that has just left port sails out from the quay in front of whoever is watching. */
  launch(ship: ShipDetail) {
    this.queue.push(ship);
    if (this.queue.length > 6) this.queue.shift();
  }

  private add(ships: SeaShip[]) {
    for (const ship of ships) {
      const old = this.afloat.get(ship.id);
      if (old && !old.mine && old.ship.f !== ship.f) {
        this.release(old);
        old.ship = ship;
      }
      if (!old) {
        this.afloat.set(ship.id, { ship, y: secondsToY(ship.h - now()), phase: phaseOf(ship.id), sprite: null });
      }
    }
  }

  private texture(ship: Pick<SeaShip, 'c' | 'ghost'>) {
    return (ship.ghost ? this.ghosts : this.live)[ship.c]!;
  }

  private dress(sprite: Sprite, ship: Pick<SeaShip, 'c' | 's' | 'ghost'>) {
    const art = SHIPS[ship.c]!;
    sprite.texture = this.texture(ship);
    sprite.anchor.set(0.5, art.waterline);
    sprite.setSize(shipWidth(ship.s), (shipWidth(ship.s) * art.h) / art.w);
    sprite.alpha = 1;
    sprite.rotation = 0;
  }

  private release(a: Afloat) {
    if (!a.sprite) return;
    a.sprite.removeFromParent();
    a.sprite.visible = true;
    if (a.mine) {
      a.mine.label?.destroy();
      a.mine.label = null;
    }
    a.flag?.destroy();
    delete a.flag;
    a.below?.shadow.destroy();
    a.below?.ripple.destroy();
    delete a.below;
    this.pool.push(a.sprite);
    a.sprite = null;
  }

  private hoist(a: Afloat, letter: Letter) {
    const flag = new Sprite();
    flag.anchor.set(2 / POLE.w, 1);
    a.flag = flag;
    this.fleet.addChild(flag);
    const ready = this.cloths.get(letter);
    if (ready) flag.texture = ready;
    else {
      void drawTexture({ ...POLE, waterline: 1, svg: poleSvg(letter) }, 3).then((cloth) => {
        this.cloths.set(letter, cloth);
        if (a.flag === flag) flag.texture = cloth;
      });
    }
  }

  /** Keeps the flag on top of its mast while the ship bobs, turns and dives. */
  private flutter(a: Afloat, sprite: Sprite) {
    const flag = a.flag!;
    const art = SHIPS[a.ship.c]!;
    const mast = MASTS[a.ship.c]!;
    const wide = sprite.texture.width * sprite.scale.x; // negative while it sails the other way
    const dx = (mast.x / art.w - 0.5) * wide;
    const dy = (mast.y / art.h - art.waterline) * sprite.texture.height * sprite.scale.y;
    const cos = Math.cos(sprite.rotation);
    const sin = Math.sin(sprite.rotation);
    flag.position.set(sprite.x + dx * cos - dy * sin, sprite.y + dx * sin + dy * cos);
    const full = (sprite.texture.width * sprite.scale.y) / art.w;
    const tall = Math.max(mast.h * full, 17 / this.view.zoom);
    const k = tall / flag.texture.height;
    flag.scale.set(k * clamp(wide / (art.w * full || 1), -1, 1), k);
    flag.skew.y = this.o.still ? 0 : Math.sin(this.clock * 4 + a.phase) * 0.1;
    flag.zIndex = sprite.zIndex + 0.5;
    flag.alpha = sprite.alpha;
    flag.visible = sprite.visible && flag.texture !== Texture.EMPTY;
  }

  private startLaunch() {
    if (!this.queue.length || this.view.zoom < SHIPS_ONLY || this.view.y > 200) return;
    if (this.launches.some((l) => l.y < 70)) return; // wait for the last one to clear the quay
    const ship = this.queue.shift()!;
    const sprite = this.pool.pop() ?? new Sprite();
    this.dress(sprite, ship);
    const label = labelFor(title(ship));
    // Use both halves of the water in turn, so two launches never sit on each other.
    // Ships come home on the left, so while one does, others leave on the right.
    this.side = this.dockings.length ? 1 : -this.side;
    // The label is about 170 pixels wide and the time scale covers the right edge.
    const left = Math.max(-300, 90 - this.w / 2);
    const right = Math.min(300, this.w / 2 - 175);
    const wander = (phaseOf(ship.id) / 6.28) * 0.12 * (right - left);
    const x = clamp(this.view.x + (this.side < 0 ? left + wander : right - wander) / this.view.zoom, 40, WORLD_W - 40);
    this.fleet.addChild(sprite, label);
    this.launches.push({ ship, x, y: 4, age: 0, sprite, label });
  }
  private side = 1;

  /** A ship whose lock has just ended sails in and ties up in front of whoever is watching. */
  dock(home: Homecoming) {
    this.homeQueue.push(home);
    if (this.homeQueue.length > 3) this.homeQueue.shift();
  }

  private startDocking() {
    if (!this.homeQueue.length || this.dockings.length || this.view.zoom < SHIPS_ONLY || this.view.y > 200) return;
    if (this.launches.some((l) => l.y < SAIL_IN_FROM && l.x < this.view.x)) return; // let the way clear
    const home = this.homeQueue.shift()!;
    const wish = this.view.x + Math.max(-260, 95 - this.w / 2) / this.view.zoom;
    const x = clamp(75 + Math.ceil((wish - 75) / PIER) * PIER, 75, WORLD_W - 25);
    const sprite = this.pool.pop() ?? new Sprite();
    this.dress(sprite, home);
    const label = labelFor('Coming home');
    label.anchor.y = 1;
    const flags = new Graphics();
    const ripple = new Sprite(this.ripple);
    ripple.anchor.set(0.5);
    ripple.alpha = 0;
    this.deep.addChild(ripple);
    this.fleet.addChild(sprite, flags, label);
    this.dockings.push({ home, x, y: SAIL_IN_FROM, age: this.o.still ? SAIL_IN : 0, docked: -1, sprite, label, flags, ripple });
  }

  private moveDockings(dt: number) {
    this.startDocking();
    this.dockings = this.dockings.filter((d) => {
      d.age += dt;
      const art = SHIPS[d.home.c]!;
      const w = Math.max(shipWidth(d.home.s), 78 / this.view.zoom);
      const h = (w * art.h) / art.w;
      // Slows as it nears the quay.
      d.y = 9 + (SAIL_IN_FROM - 9) * (1 - clamp(d.age / SAIL_IN, 0, 1)) ** 2;
      if (d.docked < 0 && d.age >= SAIL_IN) {
        d.docked = 0;
        d.label.text = `Home after ${span(d.home.voyage)}`;
      } else if (d.docked >= 0) d.docked += dt;

      const alpha = clamp(d.age * 1.5, 0, 1) * (d.docked > STAY ? 1 - clamp((d.docked - STAY) / 1.5, 0, 1) : 1);
      d.sprite.setSize(w, h);
      d.sprite.position.set(d.x, -d.y);
      d.sprite.zIndex = 2e5;
      d.sprite.alpha = alpha;

      const hoist = d.docked < 0 ? 0 : this.o.still ? 1 : 1 - (1 - clamp(d.docked / 0.7, 0, 1)) ** 3;
      this.bunting(d.flags, w, h * art.waterline, hoist);
      d.flags.position.set(d.x, -d.y);
      d.flags.zIndex = 2e5 + 1;
      d.flags.alpha = alpha;

      d.label.scale.set(1 / this.view.zoom);
      d.label.position.set(d.x, -d.y - h * art.waterline - (5 + 17 * hoist) / this.view.zoom);
      d.label.zIndex = 1e6;
      d.label.alpha = alpha;
      this.spread(d.ripple, d.x, d.y, d.docked, w * 2.4);

      const done = d.docked > STAY + 1.5;
      if (done) {
        d.sprite.removeFromParent();
        this.pool.push(d.sprite);
        d.label.destroy();
        d.flags.destroy();
        d.ripple.destroy();
      }
      return !done;
    });
  }

  /** Signal flags strung from bow to mast top to stern, the way ships dress for arriving home. */
  private bunting(g: Graphics, w: number, height: number, hoist: number) {
    g.clear();
    if (hoist <= 0) return;
    const colours = ['#e4432f', '#fdfeff', '#8fe3cb', '#0a2140', '#fdfeff', '#e4432f', '#8fe3cb', '#fdfeff', '#e4432f'];
    const top = -(height * 0.45 + height * 0.68 * hoist);
    const size = Math.max(w * 0.125, 9 / this.view.zoom);
    const at = (i: number) => {
      const t = (i / (colours.length - 1)) * 2 - 1;
      return { x: t * w * 0.72, y: top + Math.abs(t) ** 1.4 * height * 0.75 * hoist };
    };
    g.moveTo(at(0).x, at(0).y);
    for (let i = 1; i < colours.length; i += 1) g.lineTo(at(i).x, at(i).y);
    g.stroke({ color: '#0a2140', width: 1 / this.view.zoom });
    colours.forEach((colour, i) => {
      const { x, y } = at(i);
      const wave = this.o.still ? 0 : Math.sin(this.clock * 5 + i) * size * 0.18;
      g.poly([x - size / 2, y, x + size / 2, y, x + wave, y + size * 1.25]).fill(colour);
    });
  }

  /** A ring spreading over the water. `age` is seconds since the splash. */
  private spread(ring: Sprite, x: number, y: number, age: number, reach: number) {
    const t = age / 2.4;
    if (this.o.still || t < 0 || t > 1) {
      ring.alpha = 0;
      return;
    }
    const w = reach * (0.25 + 0.75 * (1 - (1 - t) ** 2));
    ring.setSize(w, w * 0.43);
    ring.position.set(x, -y);
    ring.alpha = 0.7 * (1 - t);
  }

  private moveLaunches(dt: number) {
    this.startLaunch();
    this.launches = this.launches.filter((l) => {
      l.age += dt;
      const speed = this.o.still ? 0 : 30 * Math.min(1, l.age / 2.5);
      l.y = this.o.still ? Math.max(l.y, 150) : l.y + speed * dt;
      const done = l.y > LAUNCH_REACH || (this.o.still && l.age > 9);
      const fade = this.o.still ? 1 : clamp((LAUNCH_REACH - l.y) / 70, 0, 1) * clamp(l.age * 2, 0, 1);
      l.sprite.position.set(l.x, -l.y);
      // In front of the ships already there, and never too small to notice.
      l.sprite.zIndex = 1e5 - l.y;
      const w = Math.max(shipWidth(l.ship.s), 40 / this.view.zoom);
      l.sprite.setSize(w, (w * SHIPS[l.ship.c]!.h) / SHIPS[l.ship.c]!.w);
      l.sprite.alpha = fade;
      l.label.alpha = fade;
      l.label.text = `${title(l.ship)}\nset sail ${ago(now() - l.ship.departedAt)}`;
      l.label.scale.set(1 / this.view.zoom);
      l.label.position.set(l.x, -l.y + 6 / this.view.zoom);
      l.label.zIndex = 1e6;
      if (done) {
        l.sprite.removeFromParent();
        this.pool.push(l.sprite);
        l.label.destroy();
        this.add([l.ship]);
      }
      return !done;
    });
  }

  /** Which ships are in view, and which stretches of sea still have to be asked for. */
  private check() {
    const { x, y, zoom } = this.view;
    const half = this.w / 2 / zoom;
    const top = y + this.h / zoom;
    const t = now();

    if (zoom >= LIGHTS_ONLY && !(this.flight && this.flight.t < this.flight.seconds * 0.6)) {
      const wanted: string[] = [];
      for (let col = Math.max(0, Math.floor((x - half) / TILE)); col <= Math.min(4, Math.floor((x + half) / TILE)); col += 1) {
        for (let row = Math.max(0, Math.floor(y / TILE)); row <= Math.floor(top / TILE); row += 1) wanted.push(`${col}/${row}`);
      }
      for (const key of wanted) {
        const have = this.tiles.get(key);
        if (!have || Date.now() - have.at > TILE_LIFE) void this.fetchTile(key);
      }
      this.forget(new Set(wanted));
    }

    const showing = zoom >= LIGHTS_ONLY;
    const launching = new Set(this.launches.map((l) => l.ship.id));
    for (const [id, a] of this.afloat) {
      a.y = secondsToY(a.ship.h - t);
      if (a.ship.h <= t) {
        // Home. It joins the harbour total and leaves the open sea.
        this.release(a);
        this.afloat.delete(id);
        continue;
      }
      const w = shipWidth(a.ship.s);
      const seen = showing && !launching.has(id) && Math.abs(a.ship.x - x) < half + w && a.y > y - w && a.y < top + w;
      if (seen && !a.sprite) {
        a.sprite = this.pool.pop() ?? new Sprite();
        this.dress(a.sprite, a.ship);
        this.fleet.addChild(a.sprite);
        if (a.mine) {
          a.mine.label = labelFor('Yours');
          a.mine.label.anchor.y = 1;
          this.fleet.addChild(a.mine.label);
        }
        if (a.ship.f) this.hoist(a, a.ship.f);
        if (a.ship.c === 5) {
          const below = { shadow: new Sprite(this.whaleBelow), ripple: new Sprite(this.ripple) };
          below.shadow.anchor.set(0.5);
          below.ripple.anchor.set(0.5);
          this.deep.addChild(below.shadow, below.ripple);
          a.below = below;
        }
      } else if (!seen) this.release(a);
    }

    if (zoom < SHIPS_ONLY && Date.now() - this.lightsAt > 120_000) {
      this.lightsAt = Date.now();
      fetch('/api/sea/overview')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => this.lights.show(unpackOverview(b)))
        .catch(() => void (this.lightsAt = Date.now() - 110_000)); // ask again in ten seconds
    }
  }

  private async fetchTile(key: string) {
    const entry = { at: Date.now(), ids: this.tiles.get(key)?.ids ?? [] };
    this.tiles.set(key, entry);
    try {
      const ships = await getJson<SeaShip[]>(`/api/sea/tiles/${key}`);
      this.add(ships);
      entry.ids = ships.map((s) => s.id);
    } catch {
      entry.at = Date.now() - TILE_LIFE + 5000; // ask again in five seconds
    }
  }

  private forget(keep: Set<string>) {
    if (this.tiles.size <= 60) return;
    for (const [key, tile] of this.tiles) {
      if (this.tiles.size <= 40) break;
      if (keep.has(key)) continue;
      for (const id of tile.ids) {
        const a = this.afloat.get(id);
        if (a && !a.mine && id !== this.selected) {
          this.release(a);
          this.afloat.delete(id);
        }
      }
      this.tiles.delete(key);
    }
  }

  // ---- every frame ----

  /** On a phone that cannot keep up, draw fewer pixels rather than fewer ships. */
  private easeLoad(dt: number) {
    if (this.clock < 4) return; // starting up is always slow
    this.pace += (dt - this.pace) * 0.03;
    const now = this.app.renderer.resolution;
    if (this.pace < 1 / 28 || now <= 1 || this.clock - this.easedAt < 4) return;
    this.easedAt = this.clock;
    this.app.renderer.resize(this.w, this.h, Math.max(1, now * 0.75));
  }
  private pace = 1 / 60;
  private easedAt = 0;

  private frame(dt: number) {
    this.clock += dt;
    this.easeLoad(dt);
    if (this.flight) {
      const f = this.flight;
      f.t += dt;
      const p = smooth(Math.min(1, f.t / f.seconds));
      const zoom = Math.exp(Math.log(f.from.zoom) + (Math.log(f.to.zoom) - Math.log(f.from.zoom)) * p) * (1 - f.dip * Math.sin(Math.PI * p));
      const middleFrom = f.from.y + this.h / 2 / f.from.zoom;
      const middleTo = f.to.y + this.h / 2 / f.to.zoom;
      const middle = middleFrom + (middleTo - middleFrom) * p;
      this.view = this.keepInside({ zoom, x: f.from.x + (f.to.x - f.from.x) * p, y: middle - this.h / 2 / zoom });
      if (f.t >= f.seconds) {
        this.view = f.to;
        this.flight = null;
      }
    } else if (!this.fingers.size && Math.hypot(this.drift.x, this.drift.y) * this.view.zoom > 6) {
      const { x, y, zoom } = this.view;
      this.view = this.keepInside({ zoom, x: x + this.drift.x * dt, y: y + this.drift.y * dt });
      const slow = Math.exp(-dt * 3.2);
      this.drift = { x: this.drift.x * slow, y: this.drift.y * slow };
    }

    this.sinceCheck += dt;
    if (this.sinceCheck > 0.15) {
      this.sinceCheck = 0;
      this.check();
    }

    const { x, y, zoom } = this.view;
    for (const layer of [this.world, this.back]) {
      layer.scale.set(zoom);
      layer.position.set(this.w / 2 - x * zoom, this.h + y * zoom);
    }
    const near = clamp((zoom - LIGHTS_ONLY) / (SHIPS_ONLY - LIGHTS_ONLY), 0, 1);
    this.fleet.alpha = near;
    this.deep.alpha = near;
    this.lights.aim(x, y, zoom, this.w, this.h, this.app.renderer.resolution, 1 - near);

    const flow = this.o.still ? 0 : this.clock * 5;
    this.waves.alpha = 0.3 * near;
    this.waves.visible = near > 0;
    this.waves.tileScale.set(zoom * 0.5);
    this.waves.tilePosition.set(this.world.x + flow * zoom, this.world.y);

    this.fly(dt, near);
    this.moveLaunches(dt);
    this.moveDockings(dt);
    this.sail();
    this.report();
  }

  private sail() {
    this.ring.visible = false;
    const leaving = this.launches.find((l) => l.ship.id === this.selected);
    if (leaving) this.circle(leaving.sprite, shipWidth(leaving.ship.s));
    const chosen = this.selected ? this.afloat.get(this.selected) : null;
    const splashes: { x: number; y: number; age: number; strength: number }[] = [];
    if (!this.o.still) {
      for (const a of this.afloat.values()) {
        if (!a.below) continue;
        const age = this.whaleClock(a);
        if (age < 7) splashes.push({ x: a.ship.x, y: a.y, age, strength: shipWidth(a.ship.s) / 150 });
      }
    }
    for (const a of this.afloat.values()) {
      const { sprite } = a;
      if (!sprite) continue;
      const w = shipWidth(a.ship.s);
      const art = SHIPS[a.ship.c]!;
      const turn = this.o.still ? 0 : this.clock * 0.09;
      // Ships tack slowly from side to side, and turn at the end of each leg.
      const sx = Math.sin(turn + a.phase) * 11;
      const heading = clamp(Math.cos(turn + a.phase) * 14, -1, 1);
      const bob = this.o.still ? 0 : Math.sin(this.clock * 1.3 + a.phase * 3);
      const k = w / sprite.texture.width;
      sprite.scale.set(k * (Math.abs(heading) < 0.12 ? 0.12 : heading), (((w * art.h) / art.w) / sprite.texture.height));
      // The swell from a whale rolls outwards and rocks each ship as it passes.
      let rock = 0;
      if (!a.below) {
        for (const s of splashes) {
          const d = Math.hypot(a.ship.x - s.x, (a.y - s.y) * 1.6);
          if (d < ROCK_REACH) rock += Math.exp(-(((d - s.age * 60) / 45) ** 2)) * (1 - d / ROCK_REACH) * Math.min(1.4, s.strength);
        }
      }
      const roll = rock > 0.01 ? Math.sin(this.clock * 7 + a.phase) * rock : 0;
      sprite.position.set(a.ship.x + sx, -a.y + bob * w * 0.012 - rock * w * 0.1);
      sprite.rotation = bob * 0.025 + roll * 0.3;
      sprite.zIndex = -a.y;
      // Make room for a ship coming home, so nobody misses it.
      let clear = 1;
      for (const d of this.dockings) {
        const gap = Math.hypot(a.ship.x - d.x, a.y - d.y - 18) / (90 / this.view.zoom + w * 0.4);
        clear = Math.min(clear, 1 - (1 - ease((gap - 0.6) * 2)) * 0.85 * d.sprite.alpha);
      }
      // The same for a ship someone has picked out.
      if (chosen && a !== chosen) {
        const gap = Math.hypot(a.ship.x - chosen.ship.x, (a.y - chosen.y) * 1.2) / (70 / this.view.zoom + (w + shipWidth(chosen.ship.s)) * 0.5);
        clear = Math.min(clear, 1 - (1 - ease((gap - 0.7) * 2)) * 0.75);
      }
      sprite.alpha = clear;
      if (a.below) this.breathe(a, sprite, w, sx, heading);
      if (a.mine?.label) {
        // Always in front, and never too small to find.
        const k = Math.max(1, 40 / this.view.zoom / w);
        sprite.scale.x *= k;
        sprite.scale.y *= k;
        sprite.zIndex = 9e4 - a.y;
        a.mine.label.scale.set(1 / this.view.zoom);
        a.mine.label.position.set(sprite.x, sprite.y - (w * k * art.h * art.waterline) / art.w - 3 / this.view.zoom - (a.ship.f ? Math.max((w * k * MASTS[a.ship.c]!.h) / art.w, 17 / this.view.zoom) : 0));
        a.mine.label.zIndex = 1e6;
      }
      if (a.flag) this.flutter(a, sprite);
      if (a.ship.id === this.selected) this.circle(sprite, w);
    }
  }

  /** Seconds since this whale last broke the surface. */
  private whaleClock(a: Afloat) {
    return (this.clock + (a.phase / 6.28) * WHALE_CYCLE) % WHALE_CYCLE;
  }

  private breathe(a: Afloat, sprite: Sprite, w: number, sx: number, heading: number) {
    const { shadow, ripple } = a.below!;
    const t = this.whaleClock(a);
    // It stays up while someone is reading about it, and always when motion is reduced.
    const up = this.o.still || a.ship.id === this.selected ? 1 : Math.min(ease(t / 1.4), ease((WHALE_UP - t) / 1.4));
    sprite.visible = up > 0.02;
    sprite.scale.y *= up;
    shadow.setSize(w * 0.95, w * 0.3);
    shadow.scale.x *= heading < 0 ? -1 : 1;
    shadow.position.set(a.ship.x + sx, -a.y);
    shadow.alpha = 0.55 * (1 - up);
    this.spread(ripple, a.ship.x + sx, a.y, t < WHALE_UP - 2 ? t : t - (WHALE_UP - 1), w * 2.2);
  }

  private circle(sprite: Sprite, width: number) {
    this.ring.visible = true;
    this.ring.position.set(sprite.x, sprite.y);
    const w = Math.max(width * 1.5, 64 / this.view.zoom);
    this.ring.setSize(w, w * 0.43);
  }

  private report() {
    const { x, y, zoom } = this.view;
    const key = `${x.toFixed(1)} ${y.toFixed(1)} ${zoom.toFixed(4)} ${this.w} ${this.h}`;
    if (key === this.lastLook) return;
    this.lastLook = key;
    this.o.onLook({ x, y, zoom, width: this.w, height: this.h, middle: y + this.h / 2 / zoom });
  }

  /** For tests: where a ship is on the screen now. */
  whereIs(id: string): { x: number; y: number } | null {
    const a = this.afloat.get(id);
    if (!a?.sprite) return null;
    const p = a.sprite.getGlobalPosition();
    return { x: p.x, y: p.y };
  }
}
