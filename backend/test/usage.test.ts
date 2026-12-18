import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import type { AuthService } from '../src/application/auth-service.js';
import type { GoogleProvider } from '../src/application/auth-ports.js';
import type { UsageRepository } from '../src/application/ports.js';
import type { ProgressService } from '../src/application/progress-service.js';
import { UsageService, parseUsageEvent } from '../src/application/usage-service.js';
import type { Config } from '../src/config.js';
import { AppError } from '../src/domain/errors.js';
import { USAGE_EVENTS, type UsageEvent } from '../src/domain/usage.js';
import { createApp } from '../src/interfaces/http/app.js';

const config: Config = {
  NODE_ENV: 'test', PORT: 3001, HOST: '127.0.0.1',
  DATABASE_URL: 'postgresql://test:test@localhost/test',
  FRONTEND_URL: 'http://localhost:5173/',
  GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
  COOKIE_SECRET: 'a-test-secret-with-at-least-thirty-two-characters',
  COOKIE_SAME_SITE: 'lax', SESSION_DAYS: 30, TRUST_PROXY_HOPS: 0,
};

class MemoryUsage implements UsageRepository {
  readonly counts = new Map<string, number>();
  async increment(day: string, event: UsageEvent) {
    const key = `${day} ${event}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }
}

function app(usage: UsageService | null) {
  return createApp({ config, auth: { session: async () => null } as unknown as AuthService, google: {} as GoogleProvider, progress: {} as ProgressService, usage, ready: async () => {} });
}

test('only the known first-region events are accepted, with nothing else in the body', () => {
  for (const event of USAGE_EVENTS) assert.equal(parseUsageEvent({ event }), event);
  for (const body of [null, [], {}, { event: 'page-view' }, { event: 'first-seal', user: 'someone' }, { event: 1 }]) {
    assert.throws(() => parseUsageEvent(body), AppError);
  }
});

test('anyone can add to a daily total without signing in, and no identity is stored', async () => {
  const repository = new MemoryUsage();
  const server = app(new UsageService(repository, () => new Date('2026-12-18T23:30:00Z')));
  await request(server).post('/api/usage').send({ event: 'first-stack' }).expect(204);
  await request(server).post('/api/usage').send({ event: 'first-stack' }).expect(204);
  await request(server).post('/api/usage').send({ event: 'first-seal' }).expect(204);
  await request(server).post('/api/usage').send({ event: 'unknown' }).expect(400);
  await request(server).post('/api/usage').set('Content-Type', 'text/plain').send('first-seal').expect(400);
  assert.deepEqual([...repository.counts], [['2026-12-18 first-stack', 2], ['2026-12-18 first-seal', 1]]);
});

test('without the service the endpoint reports itself unavailable', async () => {
  await request(app(null)).post('/api/usage').send({ event: 'first-learn' }).expect(503);
});
