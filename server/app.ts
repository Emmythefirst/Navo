import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import compress from '@fastify/compress';
import statics from '@fastify/static';
import Fastify from 'fastify';
import type { LiveSnapshot, ShipDetail, Stats } from '../shared/api.ts';
import type { Store } from './db.ts';
import { type Fleet, publish } from './fleet.ts';
import type { Reader } from './reader.ts';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));

// Pi's sandbox and PiNet show the app inside a frame, so no X-Frame-Options.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://sdk.minepi.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://socialchain.app",
  "worker-src 'self' blob:",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
].join('; ');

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
}

export async function getStats({ store, fleet, reader }: Omit<Parts, 'feed'>): Promise<Stats> {
  const leftToday = await store.leftSince(Math.floor(Date.now() / 1000) - 86_400);
  return { ...fleet.counts(), leftToday, ready: reader.ready, readAt: reader.readAt };
}

export async function buildApp(parts: Parts) {
  const { store, fleet, feed } = parts;
  const app = Fastify({ logger: false, trustProxy: true });
  await app.register(compress, { threshold: 1024 });

  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

  const snapshot = async (): Promise<LiveSnapshot> => ({
    now: Math.floor(Date.now() / 1000),
    stats: await getStats(parts),
    recent: fleet.recent(12),
    home: fleet.cameHome(Date.now() / 1000 - 3600, Date.now() / 1000).slice(0, 5),
  });

  app.get('/api/health', async () => ({ ok: true, ready: parts.reader.ready, readAt: parts.reader.readAt }));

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

  app.get<{ Params: { id: string } }>('/api/ships/:id', async (req, reply): Promise<ShipDetail> => {
    const row = await store.find(req.params.id);
    if (!row) return reply.code(404).send({ error: 'No ship has that id.' }) as never;
    return publish(row);
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'Not found' }));

  if (existsSync(DIST)) {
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
