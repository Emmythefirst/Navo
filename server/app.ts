import { existsSync, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import compress from '@fastify/compress';
import statics from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import type { LiveSnapshot, ShipDetail, Stats } from '../shared/api.ts';
import { ISLANDS } from '../shared/islands.ts';
import { SHIP_CLASSES } from '../shared/world.ts';
import type { Captains } from './captains.ts';
import type { Store } from './db.ts';
import { type Fleet, publish } from './fleet.ts';
import { Islands } from './islands.ts';
import { NotSignedIn } from './pi.ts';
import { type Purchases, Refused } from './purchases.ts';
import type { Reader } from './reader.ts';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));

// Pi's sandbox and PiNet show the app inside a frame, so no X-Frame-Options.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://sdk.minepi.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://socialchain.app https://api.minepi.com",
  "worker-src 'self' blob:",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
].join('; ');

/** The privacy page with our address in it, so that the address is a setting and not in the code. */
export function withContact(page: string, email?: string): string {
  if (email && !/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email)) throw new Error('CONTACT_EMAIL is not an email address.');
  return page.replace('<!--contact-->', email
    ? `Write to <a href="mailto:${email}">${email}</a>.`
    : 'Open an issue at github.com/Emmythefirst/Navo. Anyone can read it, so leave out your wallet address and anything else that is private.');
}

export class LiveFeed {
  private readonly listeners = new Set<ServerResponse>();

  join(res: ServerResponse) {
    this.listeners.add(res);
    res.on('close', () => this.listeners.delete(res));
  }

  send(event: 'left' | 'home' | 'stats' | 'snapshot', data: unknown, to?: ServerResponse) {
    const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of to ? [to] : this.listeners) res.write(text);
  }

  end() {
    for (const res of this.listeners) res.end();
  }
}

interface Parts {
  store: Store;
  fleet: Fleet;
  reader: Pick<Reader, 'ready' | 'readAt'>;
  feed: LiveFeed;
  captains: Captains;
  /** Missing when there is no Pi API key. */
  purchases?: Purchases | undefined;
  /** What Pi asks a site to show at /validation-key.txt to prove who owns it. */
  validationKey?: string | undefined;
  /** Where people can write about their privacy. */
  contactEmail?: string | undefined;
  /** Railway's proxy puts the visitor's real address in a header. Anywhere else that header proves nothing. */
  onRailway?: boolean;
}

export async function getStats({ store, fleet, reader }: Pick<Parts, 'store' | 'fleet' | 'reader'>): Promise<Stats> {
  const leftToday = await store.leftSince(Math.floor(Date.now() / 1000) - 86_400);
  return { ...fleet.counts(), leftToday, ready: reader.ready, readAt: reader.readAt };
}

export async function buildApp(parts: Parts) {
  const { store, fleet, feed, captains } = parts;
  const islands = new Islands({ store, captains });
  const app = Fastify({ logger: false });
  await app.register(compress, { threshold: 1024 });

  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Strict-Transport-Security', 'max-age=31536000'); // browsers ignore this without HTTPS
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

  const snapshot = async (): Promise<LiveSnapshot> => ({
    now: Math.floor(Date.now() / 1000),
    stats: await getStats(parts),
    recent: fleet.recent(12),
    home: fleet.cameHome(Date.now() / 1000 - 3600, Date.now() / 1000).slice(0, 5),
  });

  app.get('/api/health', async () => ({ ok: true, ready: parts.reader.ready, readAt: parts.reader.readAt }));

  app.get('/validation-key.txt', async (_req, reply) => {
    if (!parts.validationKey) return reply.code(404).send('Not set');
    return reply.type('text/plain').send(parts.validationKey);
  });

  app.get('/api/recent', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return snapshot();
  });

  app.get('/api/live', async (req, reply) => {
    const first = await snapshot();
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'Content-Security-Policy': CSP,
    });
    res.write('retry: 3000\n\n');
    feed.send('snapshot', first, res);
    feed.join(res);
    req.raw.on('close', () => res.end());
  });

  app.get('/api/sea/overview', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=120').type('application/octet-stream');
    return fleet.overview();
  });

  app.get<{ Params: { col: number; row: number } }>(
    '/api/sea/tiles/:col/:row',
    {
      schema: {
        params: {
          type: 'object',
          properties: {
            col: { type: 'integer', minimum: 0, maximum: 10 },
            row: { type: 'integer', minimum: 0, maximum: 100 },
          },
        },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'public, max-age=20');
      return fleet.tile(req.params.col, req.params.row);
    },
  );

  app.get<{ Querystring: { order: 'left' | 'home'; after?: string } }>(
    '/api/ships',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            order: { type: 'string', enum: ['left', 'home'], default: 'left' },
            after: { type: 'string', maxLength: 20 },
          },
        },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return fleet.page(req.query.order, req.query.after ?? null, 40);
    },
  );

  app.get<{ Querystring: { what: string } }>(
    '/api/ships/spot',
    {
      schema: {
        querystring: {
          type: 'object',
          required: ['what'],
          properties: { what: { type: 'string', enum: [...SHIP_CLASSES.map((_, c) => String(c)), 'ghost'] } },
        },
      },
    },
    async (req, reply): Promise<ShipDetail> => {
      reply.header('Cache-Control', 'no-store');
      const ship = fleet.spot(req.query.what === 'ghost' ? 'ghost' : Number(req.query.what));
      return ship ?? (reply.code(404).send({ error: 'None of those are at sea right now.' }) as never);
    },
  );

  app.get<{ Params: { id: string } }>('/api/ships/:id', async (req, reply): Promise<ShipDetail> => {
    const row = await store.find(req.params.id);
    if (!row) return reply.code(404).send({ error: 'No ship has that id.' }) as never;
    return publish(row);
  });

  app.get('/api/islands', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return islands.all();
  });

  app.get<{ Params: { id: string } }>('/api/islands/:id', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return (await islands.one(req.params.id)) ?? reply.code(404).send({ error: 'There is no such island.' });
  });

  // ---- captains: everything below needs a sign-in ----

  /** Counts tries a minute from one place. */
  const limit = (most: number) => {
    const tries = new Map<string, number[]>();
    return (ip: string) => {
      const now = Date.now();
      if (tries.size > 10_000) tries.clear();
      const recent = (tries.get(ip) ?? []).filter((t) => now - t < 60_000);
      recent.push(now);
      tries.set(ip, recent);
      return recent.length > most;
    };
  };
  const tooManySignIns = limit(10);
  const tooManyPayments = limit(40);
  const addressOf = (req: FastifyRequest) => {
    const real = req.headers['x-real-ip'];
    return parts.onRailway && typeof real === 'string' ? real : req.ip;
  };
  const sessionOf = (req: FastifyRequest) => req.headers.authorization?.match(/^Bearer ([\w-]{20,100})$/)?.[1] ?? null;
  const captainOf = async (req: FastifyRequest): Promise<number> => {
    const session = sessionOf(req);
    const id = session && (await captains.whoIs(session));
    if (!id) throw new NotSignedIn('Sign in again to see your ships.');
    return id;
  };

  app.setErrorHandler((e: Error & { statusCode?: number }, _req, reply) => {
    if (e instanceof NotSignedIn) return reply.code(401).send({ error: e.message });
    if (e instanceof Refused) return reply.code(409).send({ error: e.message });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: e.message });
    console.error('request failed:', e.message);
    return reply.code(502).send({ error: 'Something on our side did not answer. Try again in a moment.' });
  });

  app.post<{ Body: { accessToken: string } }>(
    '/api/sign-in',
    {
      bodyLimit: 10_000,
      schema: {
        body: { type: 'object', required: ['accessToken'], properties: { accessToken: { type: 'string', minLength: 1, maxLength: 4000 } } },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (tooManySignIns(addressOf(req))) return reply.code(429).send({ error: 'Too many tries. Wait a minute, then try again.' });
      return captains.signIn(req.body.accessToken);
    },
  );

  app.get('/api/me', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const me = await captains.me(await captainOf(req));
    if (!me) throw new NotSignedIn('Sign in again to see your ships.');
    return me;
  });

  /** The captain is looking at their ships now. Answers with the ships, so the phone asks once. */
  app.put('/api/me/seen', async (req, reply) => {
    const id = await captainOf(req);
    await captains.looked(id);
    return reply.header('Cache-Control', 'no-store').send(await captains.me(id));
  });

  app.patch<{ Body: { showName: boolean } }>(
    '/api/me',
    { schema: { body: { type: 'object', required: ['showName'], properties: { showName: { type: 'boolean' } } } } },
    async (req, reply) => {
      const id = await captainOf(req);
      await captains.setShowName(id, req.body.showName);
      return reply.header('Cache-Control', 'no-store').send(await captains.me(id));
    },
  );

  app.delete('/api/me', async (req, reply) => {
    await captains.forget(await captainOf(req));
    return reply.code(204).send();
  });

  app.put<{ Params: { id: number }; Body: { ship: string | null } }>(
    '/api/me/flags/:id',
    {
      schema: {
        params: { type: 'object', properties: { id: { type: 'integer', minimum: 1 } } },
        body: { type: 'object', required: ['ship'], properties: { ship: { type: ['string', 'null'], maxLength: 40 } } },
      },
    },
    async (req, reply) => {
      const id = await captainOf(req);
      if (!(await captains.fly(id, req.params.id, req.body.ship))) return reply.code(404).send({ error: 'That flag or ship is not yours, or the ship is already home.' });
      return reply.header('Cache-Control', 'no-store').send(await captains.me(id));
    },
  );

  const anIsland = ISLANDS.map((i) => i.id);
  app.put<{ Params: { id: string }; Body: { island: string | null } }>(
    '/api/me/ships/:id/island',
    { schema: { body: { type: 'object', required: ['island'], properties: { island: { enum: [...anIsland, null] } } } } },
    async (req, reply) => {
      const id = await captainOf(req);
      if (!(await islands.dock(id, req.params.id, req.body.island))) return reply.code(404).send({ error: 'That ship is not yours, or its Pi has been collected.' });
      return reply.header('Cache-Control', 'no-store').send(await captains.me(id));
    },
  );

  app.put<{ Params: { island: string } }>(
    '/api/me/visits/:island',
    { schema: { params: { type: 'object', properties: { island: { enum: anIsland } } } } },
    async (req, reply) => {
      await store.visit(await captainOf(req), req.params.island);
      return reply.code(204).send();
    },
  );

  app.post<{ Body: { about: string; words: string } }>(
    '/api/me/notes',
    {
      bodyLimit: 10_000,
      schema: {
        body: {
          type: 'object',
          required: ['about', 'words'],
          properties: { about: { enum: ['a-missing-app', ...anIsland] }, words: { type: 'string', maxLength: 500, pattern: '\\S' } },
        },
      },
    },
    async (req, reply) => {
      await islands.note(await captainOf(req), req.body.about, req.body.words.trim());
      return reply.code(204).send();
    },
  );

  const { purchases } = parts;
  if (purchases) {
    const params = { type: 'object', properties: { id: { type: 'string', pattern: '^[A-Za-z0-9_-]{6,80}$' } } };
    const preHandler = async (req: FastifyRequest, reply: FastifyReply) => {
      if (tooManyPayments(addressOf(req))) return reply.code(429).send({ error: 'Too many tries. Wait a minute, then try again.' });
    };
    app.post<{ Params: { id: string } }>('/api/payments/:id/approve', { preHandler, schema: { params } }, async (req, reply) => {
      await purchases.approve(await captainOf(req), req.params.id);
      return reply.code(204).send();
    });
    // No sign-in needed: it only ever finishes what Pi says is true, for the person Pi says paid.
    app.post<{ Params: { id: string }; Body: { txid?: string } }>(
      '/api/payments/:id/settle',
      { preHandler, schema: { params, body: { type: 'object', properties: { txid: { type: 'string', pattern: '^[A-Za-z0-9]{10,128}$' } } } } },
      async (req) => ({ status: await purchases.settle(req.params.id, req.body.txid) }),
    );
  }

  app.delete('/api/session', async (req, reply) => {
    const session = sessionOf(req);
    if (session) await captains.signOut(session);
    return reply.code(204).send();
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found' }));

  if (existsSync(DIST)) {
    const privacy = withContact(readFileSync(`${DIST}/privacy.html`, 'utf8'), parts.contactEmail);
    for (const path of ['/privacy', '/privacy.html']) app.get(path, async (_req, reply) => reply.header('Cache-Control', 'no-cache').type('text/html').send(privacy));
    await app.register(statics, {
      root: DIST,
      setHeaders: (reply, path) =>
        reply.header(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        ),
    });
  }
  return app;
}
