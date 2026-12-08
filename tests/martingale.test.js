import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planRound,
  requiredStake,
  computeWin,
  netMultiplier,
  maxStepsForBudget,
  capitalForSteps,
  normalizeConfig,
  roundTargetCents,
  suggestBaseStake,
} from '../shared/martingale.js';

const base = {
  payoutPct: 100,
  commissionPct: 0,
  commissionOn: 'profit',
  baseStakeCents: 100,
  maxSteps: 10,
  mode: 'recovery',
  targetMultiplier: 0,
};

test('sin comisión y modo recuperar: 100, 100, 200, 400...', () => {
  const plan = planRound(base, { budgetCents: 1_000_000 });
  assert.deepEqual(plan.rows.slice(0, 5).map((r) => r.stakeCents), [100, 100, 200, 400, 800]);
});

test('modo ganar semilla: duplicación clásica 100, 200, 400, 800', () => {
  const plan = planRound({ ...base, mode: 'profit', targetMultiplier: 1 }, { budgetCents: 1_000_000 });
  assert.deepEqual(plan.rows.slice(0, 5).map((r) => r.stakeCents), [100, 200, 400, 800, 1600]);
});

test('comisión 20% sobre ganancia encarece cada paso siguiente', () => {
  const config = { ...base, commissionPct: 20 };
  assert.equal(netMultiplier(config), 0.8);
  const plan = planRound(config, { budgetCents: 1_000_000 });
  // paso 2: necesita 100 netos -> 125 de stake
  assert.equal(plan.rows[1].stakeCents, 125);
  assert.equal(plan.rows[1].winNetCents, 100);
  // paso 3: arrastra 225 (el redondeo de la comisión permite 281 exactos)
  assert.equal(plan.rows[2].stakeCents, 281);
  assert.equal(plan.rows[2].winNetCents, 225);
});

test('invariante: al ganar en cualquier paso se recupera lo perdido + objetivo', () => {
  const configs = [
    base,
    { ...base, commissionPct: 15 },
    { ...base, commissionPct: 19 },
    { ...base, commissionPct: 19, mode: 'profit', targetMultiplier: 1 },
    { ...base, commissionPct: 22, payoutPct: 85, mode: 'profit', targetMultiplier: 2 },
    { ...base, commissionPct: 30, mode: 'recovery' },
  ];
  for (const config of configs) {
    const target = roundTargetCents(config);
    const plan = planRound(config, { budgetCents: 100_000_000 });
    for (const row of plan.rows) {
      if (row.isFirst) continue; // la primera siempre arriesga la semilla completa
      const need = row.cumulativeBeforeCents + target;
      assert.ok(
        row.winNetCents >= need,
        `paso ${row.step}: gana ${row.winNetCents} y necesita ${need}`,
      );
      assert.ok(
        row.winNetCents - need <= Math.max(2, Math.round(need * 0.01)),
        `paso ${row.step}: sobre-recuperación excesiva`,
      );
    }
  }
});

test('requiredStake devuelve el mínimo que cubre la necesidad', () => {
  const config = { ...base, commissionPct: 18 };
  for (const need of [1, 99, 100, 1000, 12_345, 987_654]) {
    const stake = requiredStake(need, config);
    assert.ok(computeWin(stake, config).netCents >= need);
    assert.ok(computeWin(stake - 1, config).netCents < need);
  }
});

test('comisión sobre el stake cambia la fórmula', () => {
  const config = { ...base, payoutPct: 100, commissionPct: 20, commissionOn: 'stake' };
  assert.equal(netMultiplier(config), 0.8);
  const win = computeWin(1000, config);
  assert.equal(win.profitCents, 1000);
  assert.equal(win.commissionCents, 200);
  assert.equal(win.netCents, 800);
});

test('un monto creciente nunca deja de ser alcanzable si hay saldo', () => {
  const plan = planRound({ ...base, commissionPct: 18 }, { budgetCents: 1_000_000 });
  for (let i = 1; i < plan.rows.length; i += 1) {
    assert.ok(plan.rows[i].stakeCents > plan.rows[i - 1].stakeCents);
  }
});

test('presupuesto limitado detecta hasta dónde se puede operar', () => {
  const plan = planRound(base, { budgetCents: 250 });
  // 100 + 100 = 200 alcanza; el tercer paso pide 200 y ya no.
  assert.equal(plan.affordableSteps, 2);
  assert.equal(plan.canAffordNext, true);
  assert.equal(plan.rows[2].affordable, false);
  assert.equal(plan.totalRequiredCents, 100 + 100 + 200 + 400 + 800 + 1600 + 3200 + 6400 + 12800 + 25600);
});

test('saldo insuficiente para la primera operación', () => {
  const plan = planRound(base, { budgetCents: 50 });
  assert.equal(plan.canAffordNext, false);
  assert.equal(plan.affordableSteps, 0);
});

test('maxStepsForBudget coincide con la escalera', () => {
  const config = { ...base, commissionPct: 18 };
  const { steps, capitalUsedCents } = maxStepsForBudget(500_000, config);
  const plan = planRound(config, { budgetCents: 500_000, steps: 40 });
  assert.equal(steps, plan.affordableSteps);
  assert.equal(capitalUsedCents, plan.rows.slice(0, steps).reduce((a, r) => a + r.stakeCents, 0));
});

test('capitalForSteps calcula el costo total de N pasos', () => {
  const config = { ...base, commissionPct: 18, mode: 'profit', targetMultiplier: 1 };
  const five = capitalForSteps(5, config);
  assert.equal(five.steps, 5);
  const plan = planRound(config, { budgetCents: 10_000_000 });
  assert.equal(five.capitalCents, plan.rows.slice(0, 5).reduce((a, r) => a + r.stakeCents, 0));
});

test('una comisión del 100% hace imposible recuperar', () => {
  const config = { ...base, commissionPct: 100 };
  assert.equal(requiredStake(100, config), null);
  const plan = planRound(config, { budgetCents: 100_000 });
  assert.equal(plan.rows.length, 1);
});

test('no descuenta dos veces las pérdidas ya pagadas del saldo', () => {
  const config = {
    ...base,
    baseStakeCents: 800,
    commissionPct: 19,
    mode: 'profit',
    targetMultiplier: 1,
    maxSteps: 9,
  };
  // Caso real: 8 pasos perdidos por 4.442,52 y 5.565,48 en la cuenta.
  const plan = planRound(config, {
    lostCents: 444_252,
    stepIndex: 8,
    steps: 9,
    budgetCents: 556_548,
  });
  assert.equal(plan.next.stakeCents, 549_447);
  assert.equal(plan.canAffordNext, true);
  assert.equal(plan.affordableSteps, 1);
  assert.equal(plan.next.remainingAfterLossCents, 7_101);
  assert.equal(plan.next.roundNetIfWinCents, 800);
  // El capital comprometido en toda la ronda sí incluye lo ya perdido.
  assert.equal(plan.next.totalAtRiskCents, 993_699);
  assert.equal(plan.totalRequiredCents, 549_447);
});

test('si el saldo no cubre el paso actual, lo dice con números reales', () => {
  const config = { ...base, baseStakeCents: 800, commissionPct: 19, mode: 'profit', targetMultiplier: 1, maxSteps: 9 };
  const plan = planRound(config, {
    lostCents: 444_252,
    stepIndex: 8,
    steps: 9,
    budgetCents: 500_000,
  });
  assert.equal(plan.canAffordNext, false);
  assert.equal(plan.next.remainingAfterLossCents, 500_000 - 549_447);
  assert.equal(plan.next.roundNetIfWinCents, 800);
});

test('normaliza entradas basura sin romper el motor', () => {
  const cfg = normalizeConfig({ commissionPct: 999, baseStakeCents: -5, maxSteps: 999, mode: 'x' });
  assert.equal(cfg.commissionPct, 100);
  assert.equal(cfg.baseStakeCents, 1);
  assert.equal(cfg.maxSteps, 40);
  assert.equal(cfg.mode, 'profit');
});

test('sugerir semilla respeta el riesgo y completa los pasos', () => {
  const config = { ...base, commissionPct: 18, mode: 'profit', targetMultiplier: 1, maxSteps: 10 };
  const budget = 100_000; // $1000
  const suggested = suggestBaseStake(budget, config, 0.5);
  assert.ok(suggested > 0);
  const plan = planRound({ ...config, baseStakeCents: suggested }, { budgetCents: budget });
  assert.equal(plan.rows.length, 10);
  assert.ok(plan.totalRequiredCents <= budget * 0.5 + 100);
  // con una semilla mayor ya no debería caber
  const bigger = planRound({ ...config, baseStakeCents: suggested + 100 }, { budgetCents: budget });
  assert.ok(bigger.totalRequiredCents > budget * 0.5 || bigger.rows.length < 10);
});
