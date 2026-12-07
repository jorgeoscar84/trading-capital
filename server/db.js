import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeWin,
  normalizeConfig,
  planRound,
  roundTargetCents,
} from '../shared/martingale.js';

const now = () => new Date().toISOString();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  currency TEXT NOT NULL DEFAULT 'USD',
  balance_cents INTEGER NOT NULL DEFAULT 0,
  initial_balance_cents INTEGER NOT NULL DEFAULT 0,
  payout_pct REAL NOT NULL DEFAULT 100,
  commission_pct REAL NOT NULL DEFAULT 18,
  commission_on TEXT NOT NULL DEFAULT 'profit',
  base_stake_cents INTEGER NOT NULL DEFAULT 100,
  max_steps INTEGER NOT NULL DEFAULT 10,
  mode TEXT NOT NULL DEFAULT 'profit',
  target_multiplier REAL NOT NULL DEFAULT 1,
  setup_complete INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  closed_at TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  mode TEXT NOT NULL,
  base_stake_cents INTEGER NOT NULL,
  max_steps INTEGER NOT NULL,
  target_multiplier REAL NOT NULL,
  payout_pct REAL NOT NULL,
  commission_pct REAL NOT NULL,
  commission_on TEXT NOT NULL,
  step_index INTEGER NOT NULL DEFAULT 0,
  balance_start_cents INTEGER NOT NULL,
  balance_end_cents INTEGER,
  staked_cents INTEGER NOT NULL DEFAULT 0,
  returned_cents INTEGER NOT NULL DEFAULT 0,
  net_cents INTEGER NOT NULL DEFAULT 0,
  close_reason TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS rounds_one_open ON rounds(status) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  step INTEGER NOT NULL,
  result TEXT NOT NULL,
  stake_cents INTEGER NOT NULL,
  profit_cents INTEGER NOT NULL DEFAULT 0,
  commission_cents INTEGER NOT NULL DEFAULT 0,
  credited_cents INTEGER NOT NULL DEFAULT 0,
  net_cents INTEGER NOT NULL,
  balance_before_cents INTEGER NOT NULL,
  balance_after_cents INTEGER NOT NULL,
  payout_pct REAL NOT NULL,
  commission_pct REAL NOT NULL,
  commission_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS operations_round ON operations(round_id);
CREATE INDEX IF NOT EXISTS operations_created ON operations(created_at);

CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_cents INTEGER NOT NULL,
  note TEXT,
  balance_after_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
`;

export function openDatabase(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(SCHEMA);
  const count = db.prepare('SELECT COUNT(*) AS n FROM settings').get().n;
  if (!count) {
    db.prepare(
      `INSERT INTO settings
        (id, currency, balance_cents, initial_balance_cents, payout_pct, commission_pct,
         commission_on, base_stake_cents, max_steps, mode, target_multiplier, setup_complete,
         created_at, updated_at)
       VALUES (1, 'USD', 0, 0, 100, 18, 'profit', 100, 10, 'profit', 1, 0, ?, ?)`,
    ).run(now(), now());
  }
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* la transacción ya estaba cerrada */
    }
    throw error;
  }
}

export function mapSettings(row) {
  if (!row) return null;
  return {
    currency: row.currency,
    balanceCents: row.balance_cents,
    initialBalanceCents: row.initial_balance_cents,
    payoutPct: row.payout_pct,
    commissionPct: row.commission_pct,
    commissionOn: row.commission_on,
    baseStakeCents: row.base_stake_cents,
    maxSteps: row.max_steps,
    mode: row.mode,
    targetMultiplier: row.target_multiplier,
    setupComplete: Boolean(row.setup_complete),
    updatedAt: row.updated_at,
  };
}

export function getSettings(db) {
  return mapSettings(db.prepare('SELECT * FROM settings WHERE id = 1').get());
}

export function mapOperation(row) {
  return {
    id: row.id,
    roundId: row.round_id,
    step: row.step,
    result: row.result,
    stakeCents: row.stake_cents,
    profitCents: row.profit_cents,
    commissionCents: row.commission_cents,
    creditedCents: row.credited_cents,
    netCents: row.net_cents,
    balanceBeforeCents: row.balance_before_cents,
    balanceAfterCents: row.balance_after_cents,
    payoutPct: row.payout_pct,
    commissionPct: row.commission_pct,
    commissionOn: row.commission_on,
    note: row.note,
    createdAt: row.created_at,
  };
}

export function mapRound(row, operations = []) {
  if (!row) return null;
  return {
    id: row.id,
    startedAt: row.started_at,
    closedAt: row.closed_at,
    status: row.status,
    mode: row.mode,
    baseStakeCents: row.base_stake_cents,
    maxSteps: row.max_steps,
    targetMultiplier: row.target_multiplier,
    payoutPct: row.payout_pct,
    commissionPct: row.commission_pct,
    commissionOn: row.commission_on,
    stepIndex: row.step_index,
    balanceStartCents: row.balance_start_cents,
    balanceEndCents: row.balance_end_cents,
    stakedCents: row.staked_cents,
    returnedCents: row.returned_cents,
    netCents: row.net_cents,
    closeReason: row.close_reason,
    operations: operations.map(mapOperation),
  };
}

export function getRound(db, id) {
  const row = db.prepare('SELECT * FROM rounds WHERE id = ?').get(id);
  if (!row) return null;
  const operations = db
    .prepare('SELECT * FROM operations WHERE round_id = ? ORDER BY step ASC, id ASC')
    .all(id);
  return mapRound(row, operations);
}

export function getOpenRound(db) {
  const row = db.prepare("SELECT * FROM rounds WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
  if (!row) return null;
  const operations = db
    .prepare('SELECT * FROM operations WHERE round_id = ? ORDER BY step ASC, id ASC')
    .all(row.id);
  return mapRound(row, operations);
}

export function listRounds(db, { limit = 30, offset = 0 } = {}) {
  const rows = db
    .prepare('SELECT * FROM rounds ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(Math.max(1, Math.min(100, limit)), Math.max(0, offset));
  const opStmt = db.prepare('SELECT * FROM operations WHERE round_id = ? ORDER BY step ASC, id ASC');
  return rows.map((row) => mapRound(row, opStmt.all(row.id)));
}

export function createRound(db, settings, overrides = {}) {
  const cfg = normalizeConfig({ ...settings, ...overrides });
  const info = db
    .prepare(
      `INSERT INTO rounds
        (started_at, status, mode, base_stake_cents, max_steps, target_multiplier,
         payout_pct, commission_pct, commission_on, step_index, balance_start_cents,
         staked_cents, returned_cents, net_cents)
       VALUES (?, 'open', ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0)`,
    )
    .run(
      now(),
      cfg.mode,
      cfg.baseStakeCents,
      cfg.maxSteps,
      cfg.targetMultiplier,
      cfg.payoutPct,
      cfg.commissionPct,
      cfg.commissionOn,
      settings.balanceCents,
    );
  return Number(info.lastInsertRowid);
}

/** Configuración efectiva: la ronda manda en la semilla, los ajustes en comisión/payout. */
export function effectiveConfig(settings, round = null) {
  return normalizeConfig({
    ...settings,
    baseStakeCents: round ? round.baseStakeCents : settings.baseStakeCents,
    maxSteps: settings.maxSteps,
    mode: round ? round.mode : settings.mode,
    targetMultiplier: round ? round.targetMultiplier : settings.targetMultiplier,
  });
}

export function buildStatePlan(db) {
  const settings = getSettings(db);
  const round = getOpenRound(db);
  const cfg = effectiveConfig(settings, round);
  const plan = planRound(cfg, {
    lostCents: round ? round.stakedCents : 0,
    stepIndex: round ? round.stepIndex : 0,
    steps: settings.maxSteps,
    budgetCents: settings.balanceCents,
  });
  return { settings, round, config: cfg, plan };
}

export function recordOperation(db, input) {
  const settings = getSettings(db);
  const result = input.result === 'win' ? 'win' : input.result === 'loss' ? 'loss' : null;
  if (!result) {
    const error = new Error('Resultado inválido');
    error.status = 400;
    throw error;
  }

  return tx(db, () => {
    let roundRow = db
      .prepare("SELECT * FROM rounds WHERE status = 'open' ORDER BY id DESC LIMIT 1")
      .get();
    if (!roundRow) {
      const id = createRound(db, settings);
      roundRow = db.prepare('SELECT * FROM rounds WHERE id = ?').get(id);
    }

    const round = mapRound(roundRow);
    const cfg = effectiveConfig(settings, round);
    const step = round.stepIndex + 1;

    if (step > settings.maxSteps) {
      const error = new Error('La ronda ya alcanzó el máximo de pasos configurado');
      error.status = 409;
      throw error;
    }

    const plan = planRound(cfg, {
      lostCents: round.stakedCents,
      stepIndex: round.stepIndex,
      steps: settings.maxSteps,
      budgetCents: settings.balanceCents,
    });

    const suggested = plan.next ? plan.next.stakeCents : null;
    const stakeCents = Number.isFinite(input.stakeCents) && input.stakeCents > 0
      ? Math.round(input.stakeCents)
      : suggested;

    if (!stakeCents || stakeCents < 1) {
      const error = new Error('No hay un monto válido para la siguiente operación');
      error.status = 409;
      throw error;
    }
    if (stakeCents > settings.balanceCents) {
      const error = new Error('El monto supera tu saldo disponible');
      error.status = 409;
      throw error;
    }

    const win = computeWin(stakeCents, cfg);
    let profitCents = 0;
    let commissionCents = 0;
    let creditedCents = 0;
    let netCents = -stakeCents;

    if (result === 'win') {
      const overrideNet = Number.isFinite(input.netCents) ? Math.round(input.netCents) : null;
      if (overrideNet != null) {
        if (overrideNet < -stakeCents || overrideNet > win.profitCents * 2) {
          const error = new Error('La ganancia real indicada no es válida');
          error.status = 400;
          throw error;
        }
        netCents = overrideNet;
        profitCents = Math.max(0, overrideNet + win.commissionCents);
        commissionCents = Math.max(0, profitCents - overrideNet);
        creditedCents = stakeCents + netCents;
      } else {
        profitCents = win.profitCents;
        commissionCents = win.commissionCents;
        netCents = win.netCents;
        creditedCents = win.creditedCents;
      }
      if (netCents < 0 && -netCents > settings.balanceCents) {
        const error = new Error('La comisión supera tu saldo disponible');
        error.status = 409;
        throw error;
      }
    }

    const balanceBefore = settings.balanceCents;
    const balanceAfter = balanceBefore + netCents;

    const opInfo = db
      .prepare(
        `INSERT INTO operations
          (round_id, step, result, stake_cents, profit_cents, commission_cents, credited_cents,
           net_cents, balance_before_cents, balance_after_cents, payout_pct, commission_pct,
           commission_on, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        round.id,
        step,
        result,
        stakeCents,
        profitCents,
        commissionCents,
        creditedCents,
        netCents,
        balanceBefore,
        balanceAfter,
        cfg.payoutPct,
        cfg.commissionPct,
        cfg.commissionOn,
        input.note ? String(input.note).slice(0, 280) : null,
        now(),
      );

    const staked = round.stakedCents + stakeCents;
    const returned = round.returnedCents + creditedCents;
    const roundNet = round.netCents + netCents;
    let status = 'open';
    let closeReason = null;

    if (result === 'win') {
      status = 'won';
      closeReason = 'win';
    } else if (step >= settings.maxSteps) {
      status = 'exhausted';
      closeReason = 'max_steps';
    }

    db.prepare(
      `UPDATE rounds SET step_index = ?, staked_cents = ?, returned_cents = ?, net_cents = ?,
        balance_end_cents = ?, status = ?, close_reason = ?, closed_at = ? WHERE id = ?`,
    ).run(
      step,
      staked,
      returned,
      roundNet,
      balanceAfter,
      status,
      closeReason,
      status === 'open' ? null : now(),
      round.id,
    );

    db.prepare('UPDATE settings SET balance_cents = ?, updated_at = ? WHERE id = 1').run(
      balanceAfter,
      now(),
    );

    return {
      operationId: Number(opInfo.lastInsertRowid),
      roundId: round.id,
      status,
      balanceAfterCents: balanceAfter,
      netCents,
    };
  });
}

export function undoLastOperation(db) {
  const last = db.prepare('SELECT * FROM operations ORDER BY id DESC LIMIT 1').get();
  if (!last) {
    const error = new Error('No hay operaciones para deshacer');
    error.status = 404;
    throw error;
  }

  return tx(db, () => {
    const settings = getSettings(db);
    db.prepare('DELETE FROM operations WHERE id = ?').run(last.id);
    db.prepare('UPDATE settings SET balance_cents = ?, updated_at = ? WHERE id = 1').run(
      settings.balanceCents - last.net_cents,
      now(),
    );

    const agg = db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(stake_cents),0) AS staked,
                COALESCE(SUM(credited_cents),0) AS returned, COALESCE(SUM(net_cents),0) AS net
         FROM operations WHERE round_id = ?`,
      )
      .get(last.round_id);

    if (agg.n === 0) {
      db.prepare('DELETE FROM rounds WHERE id = ?').run(last.round_id);
    } else {
      const latest = db
        .prepare('SELECT * FROM operations WHERE round_id = ? ORDER BY step DESC, id DESC LIMIT 1')
        .get(last.round_id);
      db.prepare(
        `UPDATE rounds SET step_index = ?, staked_cents = ?, returned_cents = ?, net_cents = ?,
          balance_end_cents = ?, status = 'open', close_reason = NULL, closed_at = NULL
         WHERE id = ?`,
      ).run(agg.n, agg.staked, agg.returned, agg.net, latest.balance_after_cents, last.round_id);
    }

    return { undoneOperationId: last.id, roundId: last.round_id, restoredNetCents: -last.net_cents };
  });
}

export function closeRound(db, reason = 'manual') {
  const row = db
    .prepare("SELECT * FROM rounds WHERE status = 'open' ORDER BY id DESC LIMIT 1")
    .get();
  if (!row) {
    const error = new Error('No hay una ronda abierta');
    error.status = 404;
    throw error;
  }
  const status = reason === 'max_steps' ? 'exhausted' : 'abandoned';
  db.prepare(
    'UPDATE rounds SET status = ?, close_reason = ?, closed_at = ?, balance_end_cents = ? WHERE id = ?',
  ).run(status, reason, now(), getSettings(db).balanceCents, row.id);
  return getRound(db, row.id);
}

export function adjustBalance(db, amountCents, note) {
  const settings = getSettings(db);
  const amount = Math.round(amountCents);
  if (!Number.isFinite(amount) || amount === 0) {
    const error = new Error('El ajuste debe ser distinto de cero');
    error.status = 400;
    throw error;
  }
  const next = settings.balanceCents + amount;
  if (next < 0) {
    const error = new Error('El ajuste dejaría el saldo en negativo');
    error.status = 400;
    throw error;
  }
  return tx(db, () => {
    db.prepare('UPDATE settings SET balance_cents = ?, updated_at = ? WHERE id = 1').run(next, now());
    // Si aún no hay historial, el "capital inicial" es lo que el usuario declara tener.
    if (settings.initialBalanceCents === 0) {
      db.prepare('UPDATE settings SET initial_balance_cents = ? WHERE id = 1').run(next);
    }
    db.prepare(
      'INSERT INTO adjustments (amount_cents, note, balance_after_cents, created_at) VALUES (?, ?, ?, ?)',
    ).run(amount, note ? String(note).slice(0, 200) : null, next, now());
    return getSettings(db);
  });
}

export function updateSettings(db, patch) {
  const current = getSettings(db);
  const merged = normalizeConfig({ ...current, ...patch });
  const next = {
    currency: merged.currency,
    payout_pct: merged.payoutPct,
    commission_pct: merged.commissionPct,
    commission_on: merged.commissionOn,
    base_stake_cents: merged.baseStakeCents,
    max_steps: merged.maxSteps,
    mode: merged.mode,
    target_multiplier: merged.targetMultiplier,
  };
  const openRound = getOpenRound(db);
  if (openRound && merged.maxSteps < openRound.stepIndex) {
    const error = new Error('No puedes bajar el tope de pasos por debajo del paso actual');
    error.status = 409;
    throw error;
  }
  db.prepare(
    `UPDATE settings SET currency = ?, payout_pct = ?, commission_pct = ?, commission_on = ?,
      base_stake_cents = ?, max_steps = ?, mode = ?, target_multiplier = ?, updated_at = ?
     WHERE id = 1`,
  ).run(
    next.currency,
    next.payout_pct,
    next.commission_pct,
    next.commission_on,
    next.base_stake_cents,
    next.max_steps,
    next.mode,
    next.target_multiplier,
    now(),
  );
  return getSettings(db);
}

export function setupComplete(db, patch) {
  return tx(db, () => {
    const merged = normalizeConfig({ ...getSettings(db), ...patch });
    const balance = Math.max(0, Math.round(Number(patch.balanceCents) || 0));
    db.prepare(
      `UPDATE settings SET currency = ?, payout_pct = ?, commission_pct = ?, commission_on = ?,
        base_stake_cents = ?, max_steps = ?, mode = ?, target_multiplier = ?,
        balance_cents = ?, initial_balance_cents = ?, setup_complete = 1, updated_at = ?
       WHERE id = 1`,
    ).run(
      merged.currency,
      merged.payoutPct,
      merged.commissionPct,
      merged.commissionOn,
      merged.baseStakeCents,
      merged.maxSteps,
      merged.mode,
      merged.targetMultiplier,
      balance,
      balance,
      now(),
    );
    return getSettings(db);
  });
}

export function getAdjustments(db, limit = 12) {
  return db
    .prepare('SELECT * FROM adjustments ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit)))
    .map((row) => ({
      id: row.id,
      amountCents: row.amount_cents,
      note: row.note,
      balanceAfterCents: row.balance_after_cents,
      createdAt: row.created_at,
    }));
}

export function getStats(db) {
  const settings = getSettings(db);
  const ops = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END), 0) AS wins,
              COALESCE(SUM(CASE WHEN result = 'loss' THEN 1 ELSE 0 END), 0) AS losses,
              COALESCE(SUM(net_cents), 0) AS net,
              COALESCE(SUM(commission_cents), 0) AS commission,
              COALESCE(SUM(stake_cents), 0) AS staked,
              COALESCE(SUM(credited_cents), 0) AS returned,
              COALESCE(MAX(step), 0) AS max_step
       FROM operations`,
    )
    .get();

  const rounds = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END), 0) AS won,
              COALESCE(SUM(CASE WHEN status IN ('exhausted','abandoned') THEN 1 ELSE 0 END), 0) AS lost,
              COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0) AS open,
              COALESCE(AVG(CASE WHEN status = 'won' THEN step_index END), 0) AS avg_steps_won,
              COALESCE(MAX(step_index), 0) AS max_steps_reached,
              COALESCE(MIN(CASE WHEN status != 'open' THEN net_cents END), 0) AS worst,
              COALESCE(MAX(CASE WHEN status != 'open' THEN net_cents END), 0) AS best,
              COALESCE(SUM(CASE WHEN status = 'won' THEN net_cents ELSE 0 END), 0) AS won_net,
              COALESCE(SUM(CASE WHEN status IN ('exhausted','abandoned') THEN net_cents ELSE 0 END), 0) AS lost_net
       FROM rounds`,
    )
    .get();

  const series = db
    .prepare(
      `SELECT id, closed_at, net_cents FROM rounds
       WHERE status != 'open'
       ORDER BY id ASC`,
    )
    .all();

  let running = settings.initialBalanceCents;
  const equity = series.map((row) => {
    running += row.net_cents;
    return { at: row.closed_at, cents: running };
  });

  let streak = 0;
  const recent = db.prepare('SELECT result FROM operations ORDER BY id DESC LIMIT 200').all();
  for (const row of recent) {
    if (row.result === 'win') break;
    streak += 1;
  }

  return {
    balanceCents: settings.balanceCents,
    initialBalanceCents: settings.initialBalanceCents,
    // Neto de trading: no incluye depósitos ni retiros, solo resultados.
    netCents: ops.net,
    capitalDeltaCents: settings.balanceCents - settings.initialBalanceCents,
    operations: {
      total: ops.total,
      wins: ops.wins,
      losses: ops.losses,
      winRate: ops.total ? ops.wins / ops.total : 0,
      netCents: ops.net,
      commissionCents: ops.commission,
      stakedCents: ops.staked,
      returnedCents: ops.returned,
      maxStep: ops.max_step,
    },
    rounds: {
      total: rounds.total,
      won: rounds.won,
      lost: rounds.lost,
      open: rounds.open,
      closed: rounds.won + rounds.lost,
      avgStepsWon: rounds.avg_steps_won,
      maxStepsReached: rounds.max_steps_reached,
      bestCents: rounds.best,
      worstCents: rounds.worst,
      wonNetCents: rounds.won_net,
      lostNetCents: rounds.lost_net,
      winRate: rounds.won + rounds.lost ? rounds.won / (rounds.won + rounds.lost) : 0,
    },
    currentLossStreak: streak,
    equity,
  };
}

export function exportAll(db) {
  return {
    exportedAt: now(),
    settings: getSettings(db),
    rounds: db.prepare('SELECT * FROM rounds ORDER BY id ASC').all(),
    operations: db.prepare('SELECT * FROM operations ORDER BY id ASC').all(),
    adjustments: db.prepare('SELECT * FROM adjustments ORDER BY id ASC').all(),
  };
}

export function exportCsv(db) {
  const rows = db
    .prepare(
      `SELECT r.id AS ronda, r.status AS estado, r.started_at AS inicio, r.closed_at AS cierre,
              r.mode AS modo, o.step AS paso, o.result AS resultado, o.stake_cents AS monto,
              o.profit_cents AS ganancia, o.commission_cents AS comision, o.net_cents AS neto,
              o.balance_after_cents AS saldo, o.created_at AS fecha
       FROM operations o JOIN rounds r ON r.id = o.round_id
       ORDER BY o.id ASC`,
    )
    .all();
  const head = [
    'ronda', 'estado', 'inicio', 'cierre', 'modo', 'paso', 'resultado', 'monto',
    'ganancia', 'comision', 'neto', 'saldo', 'fecha',
  ];
  const esc = (value) => {
    const text = value == null ? '' : String(value);
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [head.join(',')];
  for (const row of rows) {
    lines.push(head.map((key) => esc(row[key])).join(','));
  }
  return lines.join('\n');
}

export { roundTargetCents };
