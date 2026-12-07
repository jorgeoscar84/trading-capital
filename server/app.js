import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  adjustBalance,
  buildStatePlan,
  closeRound,
  exportAll,
  exportCsv,
  getAdjustments,
  getRound,
  getSettings,
  getStats,
  listRounds,
  recordOperation,
  setupComplete,
  undoLastOperation,
  updateSettings,
} from './db.js';

const SESSION_COOKIE = 'mt_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

function parseCookies(header = '') {
  const jar = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    jar[key] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return jar;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const asInt = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
};

export function createApp({ db, password, secret, distDir, version = '1.0.0' }) {
  if (!password) throw new Error('Falta la contraseña de acceso (APP_PASSWORD)');
  const signingKey = secret || crypto.createHash('sha256').update(`martingala::${password}`).digest('hex');
  const attempts = new Map();

  const sign = (payload) =>
    crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');

  const createToken = () => {
    const exp = String(Date.now() + SESSION_TTL_MS);
    return `${exp}.${sign(exp)}`;
  };

  const verifyToken = (token) => {
    if (!token || typeof token !== 'string') return false;
    const index = token.lastIndexOf('.');
    if (index <= 0) return false;
    const payload = token.slice(0, index);
    const signature = token.slice(index + 1);
    if (!safeEqual(signature, sign(payload))) return false;
    const exp = Number(payload);
    return Number.isFinite(exp) && exp > Date.now();
  };

  const isAuthed = (req) => verifyToken(parseCookies(req.headers.cookie)[SESSION_COOKIE]);

  const setSessionCookie = (req, res) => {
    const parts = [
      `${SESSION_COOKIE}=${encodeURIComponent(createToken())}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
        "script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'self'; " +
        "form-action 'self'; frame-ancestors 'none'",
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '96kb' }));

  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      if (req.path === '/healthz') return;
      const ms = Date.now() - started;
      process.stdout.write(
        `${new Date().toISOString()} ${req.method} ${req.path} ${res.statusCode} ${ms}ms\n`,
      );
    });
    next();
  });

  const requireAuth = (req, res, next) => {
    if (isAuthed(req)) return next();
    return res.status(401).json({ error: 'Sesión requerida', code: 'unauthorized' });
  };

  const requireSameOrigin = (req, res, next) => {
    const origin = req.headers.origin;
    if (!origin) return next();
    try {
      const url = new URL(origin);
      if (url.host === req.headers.host) return next();
    } catch {
      /* origen inválido */
    }
    return res.status(403).json({ error: 'Origen no permitido', code: 'bad_origin' });
  };

  app.get('/healthz', (req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({ ok: true, db: 'ok', version, time: new Date().toISOString() });
    } catch (error) {
      res.status(503).json({ ok: false, error: error.message });
    }
  });

  app.get('/api/session', (req, res) => {
    const settings = getSettings(db);
    res.json({ authed: isAuthed(req), needsSetup: !settings.setupComplete, version });
  });

  app.post('/api/login', requireSameOrigin, (req, res) => {
    const ip = req.ip || 'unknown';
    const record = attempts.get(ip);
    const now = Date.now();
    if (record && record.resetAt > now && record.count >= LOGIN_MAX_ATTEMPTS) {
      return res.status(429).json({
        error: 'Demasiados intentos. Espera unos minutos.',
        code: 'rate_limited',
      });
    }
    const provided = String(req.body?.password || '');
    if (!provided || !safeEqual(provided, password)) {
      const next = record && record.resetAt > now
        ? { count: record.count + 1, resetAt: record.resetAt }
        : { count: 1, resetAt: now + LOGIN_WINDOW_MS };
      attempts.set(ip, next);
      return res.status(401).json({ error: 'Contraseña incorrecta', code: 'bad_password' });
    }
    attempts.delete(ip);
    setSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/logout', requireSameOrigin, (req, res) => {
    res.append(
      'Set-Cookie',
      `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    );
    res.json({ ok: true });
  });

  app.get('/api/state', requireAuth, (req, res) => {
    const settings = getSettings(db);
    const { round, plan, config } = buildStatePlan(db);
    setSessionCookie(req, res);
    res.json({
      settings,
      round,
      plan,
      config,
      stats: getStats(db),
      recentRounds: listRounds(db, { limit: 6 }),
      adjustments: getAdjustments(db, 5),
      needsSetup: !settings.setupComplete,
      version,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/setup', requireAuth, requireSameOrigin, (req, res) => {
    const balanceCents = asInt(req.body?.balanceCents);
    if (balanceCents == null || balanceCents < 0) {
      return res.status(400).json({ error: 'Indica un saldo válido', code: 'bad_balance' });
    }
    const settings = setupComplete(db, {
      balanceCents,
      commissionPct: req.body?.commissionPct,
      payoutPct: req.body?.payoutPct,
      baseStakeCents: req.body?.baseStakeCents,
      maxSteps: req.body?.maxSteps,
      mode: req.body?.mode,
      targetMultiplier: req.body?.targetMultiplier,
      commissionOn: req.body?.commissionOn,
      currency: req.body?.currency,
    });
    res.json({ settings });
  });

  app.patch('/api/settings', requireAuth, requireSameOrigin, (req, res) => {
    const settings = updateSettings(db, req.body || {});
    res.json({ settings, state: buildStatePlan(db) });
  });

  app.post('/api/balance', requireAuth, requireSameOrigin, (req, res) => {
    const amountCents = asInt(req.body?.amountCents);
    if (amountCents == null) {
      return res.status(400).json({ error: 'Monto inválido', code: 'bad_amount' });
    }
    if (req.body?.mode === 'set') {
      const current = getSettings(db).balanceCents;
      const delta = amountCents - current;
      if (delta === 0) return res.json({ settings: getSettings(db) });
      const settings = adjustBalance(db, delta, req.body?.note || 'Ajuste manual de saldo');
      return res.json({ settings });
    }
    const settings = adjustBalance(db, amountCents, req.body?.note);
    res.json({ settings });
  });

  app.post('/api/operations', requireAuth, requireSameOrigin, (req, res) => {
    const result = recordOperation(db, {
      result: req.body?.result,
      stakeCents: asInt(req.body?.stakeCents),
      netCents: req.body?.netCents == null ? undefined : asInt(req.body.netCents),
      note: req.body?.note,
    });
    const { round: openRound, plan } = buildStatePlan(db);
    res.status(201).json({
      ...result,
      round: getRound(db, result.roundId),
      openRound,
      plan,
      settings: getSettings(db),
      stats: getStats(db),
    });
  });

  app.delete('/api/operations/last', requireAuth, requireSameOrigin, (req, res) => {
    const result = undoLastOperation(db);
    const { round: openRound, plan } = buildStatePlan(db);
    res.json({
      ...result,
      round: getRound(db, result.roundId),
      openRound,
      plan,
      settings: getSettings(db),
      stats: getStats(db),
    });
  });

  app.post('/api/rounds/close', requireAuth, requireSameOrigin, (req, res) => {
    const round = closeRound(db, req.body?.reason === 'max_steps' ? 'max_steps' : 'manual');
    res.json({ round, plan: buildStatePlan(db).plan, stats: getStats(db) });
  });

  app.get('/api/rounds', requireAuth, (req, res) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 30));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    res.json({ rounds: listRounds(db, { limit, offset }), limit, offset });
  });

  app.get('/api/rounds/:id', requireAuth, (req, res) => {
    const round = getRound(db, Number(req.params.id));
    if (!round) return res.status(404).json({ error: 'Ronda no encontrada' });
    res.json({ round });
  });

  app.get('/api/adjustments', requireAuth, (req, res) => {
    res.json({ adjustments: getAdjustments(db, Number(req.query.limit) || 20) });
  });

  app.get('/api/export.json', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="martingala-${new Date().toISOString().slice(0, 10)}.json"`,
    );
    res.send(JSON.stringify(exportAll(db), null, 2));
  });

  app.get('/api/export.csv', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="operaciones-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(`\uFEFF${exportCsv(db)}`);
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

  if (distDir && fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api')) return next();
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((error, req, res, next) => {
    const status = error.status || 500;
    if (status >= 500) {
      process.stderr.write(`[error] ${error.stack || error.message}\n`);
    }
    if (res.headersSent) return next(error);
    res.status(status).json({
      error: status >= 500 ? 'Error interno del servidor' : error.message,
      code: error.code || (status >= 500 ? 'internal_error' : 'bad_request'),
    });
  });

  return app;
}
