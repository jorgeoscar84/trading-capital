import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'martingala-'));
const db = openDatabase(path.join(tmp, 'test.db'));
const app = createApp({ db, password: 'clave-segura', secret: 'secreto-de-prueba' });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = '';

async function call(method, url, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && cookie) headers.Cookie = cookie;
  const res = await fetch(base + url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  for (const entry of setCookie) {
    const pair = entry.split(';')[0];
    if (pair.startsWith('mt_session=')) cookie = pair;
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text, type: res.headers.get('content-type') };
}

test('health responde sin sesión', async () => {
  const res = await call('GET', '/healthz', undefined, { auth: false });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.db, 'ok');
});

test('el estado exige sesión', async () => {
  const res = await call('GET', '/api/state', undefined, { auth: false });
  assert.equal(res.status, 401);
});

test('contraseña incorrecta no abre sesión', async () => {
  const res = await call('POST', '/api/login', { password: 'mala' }, { auth: false });
  assert.equal(res.status, 401);
  assert.equal(cookie, '');
});

test('login correcto y estado inicial', async () => {
  const res = await call('POST', '/api/login', { password: 'clave-segura' }, { auth: false });
  assert.equal(res.status, 200);
  assert.ok(cookie.startsWith('mt_session='));
  const state = await call('GET', '/api/state');
  assert.equal(state.status, 200);
  assert.equal(state.json.needsSetup, true);
  assert.equal(state.json.settings.balanceCents, 0);
});

test('setup deja la cuenta lista y calcula la primera operación', async () => {
  await call('POST', '/api/setup', {
    balanceCents: 10_000,
    commissionPct: 18,
    baseStakeCents: 100,
    maxSteps: 10,
    mode: 'profit',
  });
  const state = await call('GET', '/api/state');
  assert.equal(state.json.needsSetup, false);
  assert.equal(state.json.settings.balanceCents, 10_000);
  // Con 18% de comisión, el paso 2 necesita 200 netos: 244 de stake (no 200)
  assert.equal(state.json.plan.next.stakeCents, 100);
  assert.equal(state.json.plan.rows[1].stakeCents, 244);
  assert.equal(state.json.plan.rows[1].winNetCents, 200);
});

test('una pérdida descuenta el saldo y abre ronda', async () => {
  const res = await call('POST', '/api/operations', { result: 'loss' });
  assert.equal(res.status, 201);
  assert.equal(res.json.balanceAfterCents, 9_900);
  assert.equal(res.json.round.status, 'open');
  assert.equal(res.json.round.stepIndex, 1);
  assert.equal(res.json.round.stakedCents, 100);
  // el siguiente monto debe cubrir 100 perdidos + 100 de meta = 200 netos
  assert.equal(res.json.plan.next.stakeCents, 244);
  assert.ok(res.json.plan.next.winNetCents >= 200);
});

test('una victoria cierra la ronda con la meta cumplida', async () => {
  const res = await call('POST', '/api/operations', { result: 'win' });
  assert.equal(res.status, 201);
  assert.equal(res.json.round.status, 'won');
  assert.equal(res.json.round.stepIndex, 2);
  // 244 al 100% con 18% de comisión => 200 netos; -100 previos => +100 de meta
  assert.equal(res.json.netCents, 200);
  assert.equal(res.json.round.netCents, 100);
  assert.equal(res.json.settings.balanceCents, 10_100);
});

test('el historial trae la ronda con sus dos operaciones', async () => {
  const res = await call('GET', '/api/rounds');
  assert.equal(res.status, 200);
  assert.equal(res.json.rounds.length, 1);
  assert.equal(res.json.rounds[0].operations.length, 2);
  assert.equal(res.json.rounds[0].operations[0].result, 'loss');
  assert.equal(res.json.rounds[0].operations[1].result, 'win');
});

test('deshacer reabre la ronda y devuelve el saldo', async () => {
  const res = await call('DELETE', '/api/operations/last');
  assert.equal(res.status, 200);
  assert.equal(res.json.settings.balanceCents, 9_900);
  assert.equal(res.json.round.status, 'open');
  assert.equal(res.json.round.stepIndex, 1);
  const again = await call('POST', '/api/operations', { result: 'win' });
  assert.equal(again.status, 201);
  assert.equal(again.json.settings.balanceCents, 10_100);
});

test('un monto mayor al saldo se rechaza con claridad', async () => {
  const res = await call('POST', '/api/operations', { result: 'loss', stakeCents: 999_999 });
  assert.equal(res.status, 409);
  assert.match(res.json.error, /saldo/i);
});

test('ajustar el saldo registra el movimiento', async () => {
  const res = await call('POST', '/api/balance', { amountCents: 5_000, note: 'Depósito' });
  assert.equal(res.status, 200);
  assert.equal(res.json.settings.balanceCents, 15_100);
  const list = await call('GET', '/api/adjustments');
  assert.equal(list.json.adjustments[0].amountCents, 5_000);
});

test('el tope de pasos se puede subir a 10 o más', async () => {
  const res = await call('PATCH', '/api/settings', { maxSteps: 14, mode: 'recovery' });
  assert.equal(res.status, 200);
  assert.equal(res.json.settings.maxSteps, 14);
  assert.equal(res.json.settings.mode, 'recovery');
});

test('exportaciones disponibles', async () => {
  const csv = await call('GET', '/api/export.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.text, /resultado/);
  const json = await call('GET', '/api/export.json');
  assert.equal(json.status, 200);
  assert.ok(Array.isArray(json.json.rounds));
  assert.ok(Array.isArray(json.json.operations));
});

test('logout invalida la sesión', async () => {
  await call('POST', '/api/logout');
  cookie = '';
  const res = await call('GET', '/api/state', undefined, { auth: false });
  assert.equal(res.status, 401);
});

test.after(() => {
  server.close();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
