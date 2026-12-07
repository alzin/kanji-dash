import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import type { AuthService } from '../src/application/auth-service.js';
import type { GoogleProvider } from '../src/application/auth-ports.js';
import { sendCampaign } from '../src/application/email-campaign.js';
import { EmailPreferenceService } from '../src/application/email-preference-service.js';
import type { EmailPreferenceRepository, SessionRecord } from '../src/application/ports.js';
import type { ProgressService } from '../src/application/progress-service.js';
import type { Config } from '../src/config.js';
import { renderEmail, unsubscribeHeaders, unsubscribeUrl, type EmailRecipient } from '../src/domain/email.js';
import { createApp } from '../src/interfaces/http/app.js';

const config: Config = {
  NODE_ENV: 'test', PORT: 3001, HOST: '127.0.0.1', DATABASE_URL: 'postgresql://test:test@localhost/test',
  FRONTEND_URL: 'http://localhost:5173/', GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback', COOKIE_SECRET: 'a-test-secret-with-at-least-thirty-two-characters',
  COOKIE_SAME_SITE: 'lax', SESSION_DAYS: 30, TRUST_PROXY_HOPS: 0,
};
const origin = new URL(config.FRONTEND_URL).origin;
const API = 'https://kanji-api.example.com';

class MemoryEmails implements EmailPreferenceRepository {
  readonly rows = new Map<string, EmailRecipient & { optedOut: boolean }>();
  add(id: string) { const row = { id, email: `${id}@example.com`, name: id, token: randomUUID(), optedOut: false }; this.rows.set(id, row); return row; }
  async optedOut(userId: string) { return this.rows.get(userId)?.optedOut ?? null; }
  async setOptedOut(userId: string, optedOut: boolean) { const row = this.rows.get(userId); if (row) row.optedOut = optedOut; }
  async optOutByToken(token: string) {
    const row = [...this.rows.values()].find((r) => r.token === token);
    if (row) row.optedOut = true;
    return !!row;
  }
  async recipients() { return [...this.rows.values()].filter((r) => !r.optedOut).map(({ optedOut: _o, ...r }) => r); }
}

function harness() {
  const repository = new MemoryEmails();
  const alice = repository.add('alice');
  const sessions: Record<string, SessionRecord> = { ['alice-token'.padEnd(43, 'x')]: {
    user: { id: 'alice', email: alice.email, name: 'Alice', picture: null }, csrfToken: 'csrf-alice', expiresAt: new Date('2027-01-01'),
  } };
  const auth = { session: async (token?: string) => (token && sessions[token]) || null } as unknown as AuthService;
  const app = createApp({ config, auth, google: {} as GoogleProvider, progress: {} as ProgressService, emails: new EmailPreferenceService(repository), ready: async () => {} });
  return { app, repository, alice, cookie: `kq_session=${'alice-token'.padEnd(43, 'x')}` };
}

test('opening the unsubscribe link only shows a button, so link scanners unsubscribe nobody', async () => {
  const { app, repository, alice } = harness();
  const page = await request(app).get(`/api/email/unsubscribe?token=${alice.token}`).expect(200).expect('Content-Type', /html/);
  assert.match(page.text, /<form method="post" action="\/api\/email\/unsubscribe\?token=[0-9a-f-]{36}">/);
  assert.equal(repository.rows.get('alice')!.optedOut, false);
  const invalid = await request(app).get('/api/email/unsubscribe?token=<script>').expect(404);
  assert.doesNotMatch(invalid.text, /<script>/);
  assert.doesNotMatch(invalid.text, /<form/);
});

test('the mail provider one-click POST and the page button both unsubscribe', async () => {
  const { app, repository, alice } = harness();
  // RFC 8058: Gmail and others POST this form body from their own servers, with no cookies.
  const done = await request(app).post(`/api/email/unsubscribe?token=${alice.token}`)
    .type('form').send('List-Unsubscribe=One-Click').expect(200);
  assert.match(done.text, /You are unsubscribed/);
  assert.equal(repository.rows.get('alice')!.optedOut, true);
  await request(app).post(`/api/email/unsubscribe?token=${alice.token.toUpperCase()}`).expect(200, /You are unsubscribed/);
  await request(app).post(`/api/email/unsubscribe?token=${randomUUID()}`).type('form').send('List-Unsubscribe=One-Click').expect(404);
  await request(app).post('/api/email/unsubscribe').expect(404);
});

test('signed-in learners read and change their email setting', async () => {
  const { app, repository, cookie } = harness();
  await request(app).get('/api/account/emails').expect(401);
  await request(app).get('/api/account/emails').set('Cookie', cookie).expect(200, { subscribed: true });
  const put = (body: unknown, csrf = 'csrf-alice') => request(app).put('/api/account/emails').set('Cookie', cookie)
    .set('Origin', origin).set('X-CSRF-Token', csrf).send(body as object);
  await put({ subscribed: false }, 'wrong').expect(403);
  await put({ subscribed: 'no' }).expect(400);
  await put({ subscribed: false, other: 1 }).expect(400);
  await put({ subscribed: false }).expect(200, { subscribed: false });
  assert.equal(repository.rows.get('alice')!.optedOut, true);
  await put({ subscribed: true }).expect(200, { subscribed: true });
  assert.equal(repository.rows.get('alice')!.optedOut, false, 'An unsubscribed learner can opt back in from the game.');
});

test('every rendered email carries one-click unsubscribe headers and a visible link', () => {
  const recipient: EmailRecipient = { id: 'u1', email: 'chiyo@example.com', name: '  <b>千代</b> 子', token: randomUUID() };
  const url = unsubscribeUrl(API, recipient.token);
  assert.equal(url, `${API}/api/email/unsubscribe?token=${recipient.token}`);
  assert.deepEqual(unsubscribeHeaders(url), { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });

  const plain = renderEmail({ subject: 'Hi {{name}}', html: '<html><body><p>Hello {{name}}</p></body></html>', text: 'Hello {{name}}' }, recipient, API);
  assert.equal(plain.subject, 'Hi <b>千代</b>');
  assert.match(plain.html, /Hello &lt;b&gt;千代&lt;\/b&gt;/, 'Names are escaped in HTML.');
  assert.match(plain.html, new RegExp(`href="${url.replace(/[.?]/g, '\\$&')}"[^>]*>Unsubscribe in one click</a>[\\s\\S]*</body>`), 'A footer is added inside the body.');
  assert.match(plain.text, new RegExp(`Unsubscribe in one click: ${url.replace(/[.?]/g, '\\$&')}`));
  assert.deepEqual(plain.headers, unsubscribeHeaders(url));

  const placed = renderEmail({ subject: 'x', html: '<a href="{{unsubscribe_url}}">Stop</a>', text: 'Stop: {{unsubscribe_url}}' }, recipient, API);
  assert.equal(placed.html, `<a href="${url}">Stop</a>`, 'A template that places the link gets no second footer.');
  assert.equal(placed.text, `Stop: ${url}`);
});

test('a campaign skips earlier deliveries, stops at --max, and stops when the provider keeps failing', async () => {
  const people = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, email: `${id}@example.com`, name: id, token: randomUUID() }));
  const delivered: string[] = [], recorded: string[] = [];
  const first = await sendCampaign({
    recipients: people, alreadySent: new Set(['a']), max: 2, intervalMs: 10, sleep: async () => {},
    deliver: async (r) => { delivered.push(r.id); }, record: async (r) => { recorded.push(r.id); },
  });
  assert.deepEqual(delivered, ['b', 'c']);
  assert.deepEqual(recorded, ['b', 'c']);
  assert.deepEqual(first, { sent: 2, skipped: 1, failed: [], remaining: 2, stoppedEarly: false });

  const second = await sendCampaign({
    recipients: people, alreadySent: new Set(['a', 'b', 'c']), max: 100, intervalMs: 0, maxConsecutiveFailures: 2,
    deliver: async () => { throw new Error('Daily sending quota exceeded'); }, record: async (r) => { recorded.push(r.id); },
  });
  assert.equal(second.sent, 0);
  assert.equal(second.stoppedEarly, true);
  assert.deepEqual(second.failed.map((f) => f.email), ['d@example.com', 'e@example.com']);
  assert.deepEqual(recorded, ['b', 'c'], 'Failed deliveries are not recorded, so the next run retries them.');
});
