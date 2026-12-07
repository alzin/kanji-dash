import express, { type Request, type Response, type NextFunction, type CookieOptions } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import type { Config } from '../../config.js';
import type { AuthService } from '../../application/auth-service.js';
import type { GoogleProvider } from '../../application/auth-ports.js';
import type { ProgressService } from '../../application/progress-service.js';
import type { ReminderService } from '../../application/reminder-service.js';
import type { TravellerService } from '../../application/traveller-service.js';
import type { EmailPreferenceService } from '../../application/email-preference-service.js';
import { UNSUBSCRIBE_PATH, escapeHtml, isEmailToken } from '../../domain/email.js';
import { AppError } from '../../domain/errors.js';
import { OAuthCookie, equalToken, secureTokens } from '../../infrastructure/auth/tokens.js';

export type AppDependencies = {
  config: Config;
  auth: AuthService;
  google: GoogleProvider;
  progress: ProgressService;
  reminders?: { service: ReminderService; publicKey: string; dispatchSecret: string } | null;
  travellers?: TravellerService | null;
  emails?: EmailPreferenceService | null;
  ready: () => Promise<void>;
  reportError?: (error: unknown) => void;
};

export function createApp({ config, auth, google, progress, reminders = null, travellers = null, emails = null, ready, reportError = () => {} }: AppDependencies) {
  const app = express();
  const secure = config.NODE_ENV === 'production';
  const sessionName = secure ? '__Host-kq_session' : 'kq_session';
  const flowName = secure ? '__Host-kq_oauth' : 'kq_oauth';
  const cookieOptions: CookieOptions = { httpOnly: true, secure, sameSite: config.COOKIE_SAME_SITE, path: '/' };
  const flowOptions: CookieOptions = { ...cookieOptions, sameSite: 'lax' };
  const oauthCookie = new OAuthCookie(config.COOKIE_SECRET);
  const origin = new URL(config.FRONTEND_URL).origin;
  app.disable('x-powered-by');
  if (config.TRUST_PROXY_HOPS) app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet({ referrerPolicy: { policy: 'no-referrer' } }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(cors({ origin, credentials: true, methods: ['GET', 'PUT', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'X-CSRF-Token'] }));
  app.use(express.json({ limit: '256kb', strict: true }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/api/ready', async (_req, res) => {
    try { await ready(); res.json({ status: 'ready' }); }
    catch { res.status(503).json({ status: 'unavailable' }); }
  });

  const loginLimit = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Please try again later.' } } });
  app.use('/api/auth/google', loginLimit);
  app.get('/api/auth/google', (_req, res) => {
    const flow = { state: secureTokens.random(), nonce: secureTokens.random(), verifier: secureTokens.random(), expires: Date.now() + 10 * 60_000 };
    res.cookie(flowName, oauthCookie.seal(flow), { ...flowOptions, maxAge: 10 * 60_000 });
    res.redirect(google.authorizationUrl(flow));
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const flow = oauthCookie.open(readCookie(req, flowName));
    res.clearCookie(flowName, flowOptions);
    const destination = new URL(config.FRONTEND_URL);
    try {
      if (!flow || typeof req.query['state'] !== 'string' || !equalToken(req.query['state'], flow.state) || typeof req.query['code'] !== 'string' || req.query['code'].length > 4096 || req.query['error']) throw new AppError('INVALID_OAUTH_STATE', 'Invalid sign-in request', 400);
      const result = await auth.login(req.query['code'], flow.verifier, flow.nonce, readCookie(req, sessionName));
      res.cookie(sessionName, result.token, { ...cookieOptions, expires: result.expiresAt });
      destination.searchParams.set('auth', 'success');
    } catch (error) {
      reportError(error);
      destination.searchParams.set('auth', 'error');
    }
    res.redirect(destination.toString());
  });

  app.get('/api/auth/session', async (req, res) => {
    const session = await auth.session(readCookie(req, sessionName));
    if (!session) {
      res.clearCookie(sessionName, cookieOptions);
      res.json({ user: null });
      return;
    }
    res.json({ user: session.user, csrfToken: session.csrfToken });
  });

  const authenticated = async (req: Request, res: Response, next: NextFunction) => {
    const session = await auth.session(readCookie(req, sessionName));
    if (!session) throw new AppError('UNAUTHENTICATED', 'Sign in with Google to save your progress.', 401);
    res.locals['session'] = session;
    next();
  };
  const csrf = (req: Request, res: Response, next: NextFunction) => {
    const token = req.get('X-CSRF-Token');
    if (req.get('Origin') !== origin || !token || !equalToken(token, res.locals['session'].csrfToken)) throw new AppError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    next();
  };
  app.post('/api/auth/logout', authenticated, csrf, async (req, res) => {
    await auth.logout(readCookie(req, sessionName)!);
    res.clearCookie(sessionName, cookieOptions);
    res.sendStatus(204);
  });
  app.get('/api/progress', authenticated, async (req, res) => {
    // Bind a client's previously verified identity to this read if another tab
    // switched the shared session cookie between /auth/session and /progress.
    const token = req.get('X-CSRF-Token');
    if (token && !equalToken(token, res.locals['session'].csrfToken)) throw new AppError('SESSION_CHANGED', 'Your account changed. Refresh and try again.', 403);
    res.json(await progress.get(res.locals['session'].user.id));
  });
  app.put('/api/progress', authenticated, csrf, async (req, res) => {
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some(k => !['save', 'expectedVersion'].includes(k))) throw new AppError('INVALID_REQUEST', 'Provide save and expectedVersion as JSON.', 400);
    const userId = res.locals['session'].user.id;
    try { res.json(await progress.save(userId, req.body.save, req.body.expectedVersion)); }
    catch (error) {
      if (error instanceof AppError && error.code === 'PROGRESS_CONFLICT') {
        res.status(409).json({ error: { code: error.code, message: error.message }, current: await progress.get(userId) });
        return;
      }
      throw error;
    }
  });

  // A browser's push endpoint identifies its subscription, so guests
  // can opt in without an account; no cookie is read, so CSRF does not apply.
  const reminderLimit = rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many reminder changes. Please try again later.' } } });
  const reminderService = () => {
    if (!reminders) throw new AppError('REMINDERS_UNAVAILABLE', 'Daily reminders are not available right now.', 503);
    return reminders.service;
  };
  const jsonObject = (req: Request) => {
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new AppError('INVALID_REQUEST', 'Provide the reminder as JSON.', 400);
    return req.body as Record<string, unknown>;
  };
  app.get('/api/reminders', (_req, res) => { res.json({ publicKey: reminders?.publicKey ?? null }); });
  app.put('/api/reminders/subscription', reminderLimit, async (req, res) => {
    await reminderService().save(jsonObject(req));
    res.sendStatus(204);
  });
  app.post('/api/reminders/unsubscribe', reminderLimit, async (req, res) => {
    const body = jsonObject(req);
    if (Object.keys(body).some(k => k !== 'endpoint')) throw new AppError('INVALID_REQUEST', 'Provide only the endpoint.', 400);
    await reminderService().remove(body['endpoint']);
    res.sendStatus(204);
  });
  app.post('/api/reminders/dispatch', async (req, res) => {
    const header = req.get('Authorization') ?? '';
    if (!reminders || !header.startsWith('Bearer ') || !equalToken(header.slice(7), reminders.dispatchSecret)) throw new AppError('NOT_FOUND', 'Endpoint not found.', 404);
    res.json(await reminders.service.dispatch());
  });

  // The shared map is public, so guests see who is on the road; only signed-in learners appear on it.
  const travellerLimit = rateLimit({ windowMs: 15 * 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many map updates. Please try again later.' } } });
  const travellerService = () => {
    if (!travellers) throw new AppError('TRAVELLERS_UNAVAILABLE', 'The shared map is not available right now.', 503);
    return travellers;
  };
  app.get('/api/travellers', travellerLimit, async (req, res) => {
    const service = travellerService();
    const session = await auth.session(readCookie(req, sessionName));
    res.json(await service.list(session?.user.id));
  });
  app.put('/api/travellers/me', travellerLimit, authenticated, csrf, async (req, res) => {
    if (!req.is('application/json')) throw new AppError('INVALID_REQUEST', 'Provide your position as JSON.', 400);
    await travellerService().report(res.locals['session'].user.id, req.body);
    res.sendStatus(204);
  });

  // Announcement emails carry an unsubscribe link and List-Unsubscribe headers. Mail providers
  // POST "List-Unsubscribe=One-Click" from their own servers, many learners behind few addresses,
  // so the limit is generous; the token is a random UUID that cannot be guessed.
  const emailLimit = rateLimit({ windowMs: 15 * 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many email changes. Please try again later.' } } });
  const emailService = () => {
    if (!emails) throw new AppError('EMAILS_UNAVAILABLE', 'Email settings are not available right now.', 503);
    return emails;
  };
  // Opening the link only shows a button: link scanners and previews fetch it with GET, and
  // must not unsubscribe anyone. The button and the mail providers' one-click POST do.
  app.get(UNSUBSCRIBE_PATH, emailLimit, (req, res) => {
    const token = req.query['token'];
    if (!isEmailToken(token)) { res.status(404).type('html').send(emailPage(config.FRONTEND_URL, 'invalid')); return; }
    res.type('html').send(emailPage(config.FRONTEND_URL, 'confirm', `${UNSUBSCRIBE_PATH}?token=${encodeURIComponent(token)}`));
  });
  app.post(UNSUBSCRIBE_PATH, emailLimit, express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    const found = await emailService().unsubscribe(req.query['token']);
    res.status(found ? 200 : 404).type('html').send(emailPage(config.FRONTEND_URL, found ? 'done' : 'invalid'));
  });
  app.get('/api/account/emails', emailLimit, authenticated, async (_req, res) => {
    res.json(await emailService().get(res.locals['session'].user.id));
  });
  app.put('/api/account/emails', emailLimit, authenticated, csrf, async (req, res) => {
    if (!req.is('application/json')) throw new AppError('INVALID_REQUEST', 'Provide subscribed as true or false.', 400);
    res.json(await emailService().set(res.locals['session'].user.id, req.body));
  });

  app.use((_req, _res, next) => next(new AppError('NOT_FOUND', 'Endpoint not found.', 404)));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof AppError) { res.status(error.status).json({ error: { code: error.code, message: error.message } }); return; }
    const bodyError = error as { type?: string };
    if (bodyError?.type === 'entity.too.large') { res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Progress data is too large.' } }); return; }
    if (bodyError?.type === 'entity.parse.failed') { res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } }); return; }
    reportError(error);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed. Please try again.' } });
  });
  return app;
}

const EMAIL_PAGES = {
  confirm: { title: 'Unsubscribe from Kanji Dash emails?', text: 'We will stop sending you news and announcements. Your account and progress stay exactly as they are.' },
  done: { title: 'You are unsubscribed', text: 'We will not send you news or announcements any more. Your account and progress are untouched. Changed your mind? Turn emails back on in Camp → Settings.' },
  invalid: { title: 'This link did not work', text: 'It may have been copied only in part. Open the link from the email again, or turn emails off in Camp → Settings.' },
} as const;

function emailPage(frontendUrl: string, kind: keyof typeof EMAIL_PAGES, action?: string): string {
  const { title, text } = EMAIL_PAGES[kind];
  const form = action ? `<form method="post" action="${escapeHtml(action)}"><button type="submit">Unsubscribe</button></form>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)} · Kanji Dash</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6efe2;color:#2b2520;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
  main{max-width:26rem;margin:1.5rem;padding:2rem;background:#fffaf1;border:1px solid #e4d8c4;border-radius:1rem}
  h1{margin:0 0 .5rem;font:700 1.35rem/1.3 Georgia,"Times New Roman",serif}
  p{margin:0 0 1.25rem;color:#5d5248}
  button{min-height:2.75rem;padding:.5rem 1.25rem;border:0;border-radius:.75rem;background:#b5452f;color:#fff;font:inherit;font-weight:700;cursor:pointer}
  button:focus-visible,a:focus-visible{outline:2px solid #b5452f;outline-offset:2px}
  a{color:#b5452f;font-weight:700}
  form{margin:0 0 1.25rem}
</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${form}<a href="${escapeHtml(frontendUrl)}">Back to Kanji Dash</a></main></body></html>`;
}

function readCookie(req: Request, name: string): string | undefined {
  const value: unknown = req.cookies?.[name];
  return typeof value === 'string' ? value : undefined;
}
