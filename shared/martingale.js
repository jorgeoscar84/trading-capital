/**
 * Motor de Martingala con comisión bancaria.
 *
 * Convención de dinero: TODO se calcula en centavos enteros para evitar
 * errores de coma flotante. Los porcentajes se guardan como número (18 = 18%).
 *
 * Definiciones:
 *  - stake: monto que arriesgas en la operación.
 *  - profit: ganancia bruta si aciertas = stake * payout%.
 *  - comisión: lo que retiene el banco/broker (sobre la ganancia o sobre el stake).
 *  - neto ganado: profit - comisión  (esto es lo que sube tu saldo).
 *  - pérdida: si fallas, pierdes el stake completo.
 */

export const DEFAULT_CONFIG = {
  currency: 'USD',
  payoutPct: 100,
  commissionPct: 18,
  commissionOn: 'profit',
  baseStakeCents: 100,
  maxSteps: 10,
  mode: 'profit',
  targetMultiplier: 1,
};

export const MAX_STEPS_LIMIT = 40;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const asNumber = (value, fallback) => {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Normaliza y acota una configuración venida del cliente o de la base. */
export function normalizeConfig(input = {}) {
  const merged = { ...DEFAULT_CONFIG, ...input };
  const mode = merged.mode === 'recovery' ? 'recovery' : 'profit';
  const commissionOn = merged.commissionOn === 'stake' ? 'stake' : 'profit';
  return {
    currency: String(merged.currency || 'USD').slice(0, 8),
    payoutPct: clamp(asNumber(merged.payoutPct, DEFAULT_CONFIG.payoutPct), 0, 1000),
    commissionPct: clamp(asNumber(merged.commissionPct, DEFAULT_CONFIG.commissionPct), 0, 100),
    commissionOn,
    baseStakeCents: Math.max(1, Math.round(asNumber(merged.baseStakeCents, DEFAULT_CONFIG.baseStakeCents))),
    maxSteps: clamp(Math.round(asNumber(merged.maxSteps, DEFAULT_CONFIG.maxSteps)), 1, MAX_STEPS_LIMIT),
    mode,
    targetMultiplier: clamp(asNumber(merged.targetMultiplier, DEFAULT_CONFIG.targetMultiplier), 0, 10),
  };
}

/** Cuánto ganas (neto) por cada unidad arriesgada cuando aciertas. */
export function netMultiplier(config) {
  const cfg = normalizeConfig(config);
  const payout = cfg.payoutPct / 100;
  const commission = cfg.commissionPct / 100;
  const win = cfg.commissionOn === 'stake'
    ? payout - commission
    : payout * (1 - commission);
  return win;
}

/** Desglose completo de una operación ganadora. */
export function computeWin(stakeCents, config) {
  const cfg = normalizeConfig(config);
  const stake = Math.max(0, Math.round(stakeCents));
  const profitCents = Math.round((stake * cfg.payoutPct) / 100);
  const commissionCents = cfg.commissionOn === 'stake'
    ? Math.round((stake * cfg.commissionPct) / 100)
    : Math.round((profitCents * cfg.commissionPct) / 100);
  const netCents = profitCents - commissionCents;
  return {
    stakeCents: stake,
    profitCents,
    commissionCents,
    netCents,
    creditedCents: stake + netCents,
  };
}

/** Pérdida neta de una operación fallida. */
export function computeLoss(stakeCents) {
  const stake = Math.max(0, Math.round(stakeCents));
  return { stakeCents: stake, netCents: -stake };
}

/**
 * Monto mínimo que hay que arriesgar para que, si aciertas, el neto cubra
 * `needCents`. Se redondea hacia arriba al centavo.
 */
export function requiredStake(needCents, config) {
  const need = Math.max(0, Math.round(needCents));
  if (need === 0) return 0;
  const w = netMultiplier(config);
  if (!(w > 0.0001)) return null; // configuración imposible: nunca se recupera
  let stake = Math.max(0, Math.ceil(need / w) - 2);
  for (let guard = 0; guard < 12; guard += 1) {
    if (computeWin(stake, config).netCents >= need) return stake;
    stake += 1;
  }
  return null;
}

/** Objetivo de ganancia neta por ronda, en centavos. */
export function roundTargetCents(config) {
  const cfg = normalizeConfig(config);
  if (cfg.mode === 'recovery') return 0;
  return Math.round(cfg.baseStakeCents * cfg.targetMultiplier);
}

/**
 * Construye la escalera completa de una ronda.
 *
 * @param {object} config
 * @param {object} options
 * @param {number} options.lostCents   Pérdida ya acumulada en la ronda (suma de stakes perdidos).
 * @param {number} options.stepIndex   Pasos ya consumidos (0 = próxima es la primera).
 * @param {number} options.steps      Tope de pasos (por defecto config.maxSteps).
 * @param {number} options.budgetCents Saldo disponible AHORA (para saber qué alcanza).
 */
export function planRound(config, options = {}) {
  const cfg = normalizeConfig(config);
  const lostCents = Math.max(0, Math.round(options.lostCents || 0));
  const stepIndex = clamp(Math.round(options.stepIndex || 0), 0, MAX_STEPS_LIMIT);
  const steps = clamp(Math.round(options.steps ?? cfg.maxSteps), 1, MAX_STEPS_LIMIT);
  const budgetCents = Number.isFinite(options.budgetCents) ? Math.round(options.budgetCents) : Infinity;
  const targetCents = roundTargetCents(cfg);

  const rows = [];
  let cumulative = lostCents;
  // Capital que aún no se ha gastado: el saldo actual ya tiene descontadas
  // las pérdidas anteriores, así que solo restamos los montos planificados.
  let plannedCents = 0;
  let affordableSteps = 0;
  let breakAfter = false;

  for (let i = stepIndex; i < steps; i += 1) {
    const isFirst = i === 0;
    const need = cumulative + targetCents;
    const stakeCents = isFirst ? cfg.baseStakeCents : requiredStake(need, cfg);
    if (stakeCents == null) break;

    const win = computeWin(stakeCents, cfg);
    const availableBefore = budgetCents - plannedCents;
    const affordable = stakeCents <= availableBefore && !breakAfter;
    if (affordable) affordableSteps += 1;
    else breakAfter = true;

    rows.push({
      step: i + 1,
      isFirst,
      stakeCents,
      availableBeforeCents: Number.isFinite(availableBefore) ? availableBefore : null,
      cumulativeBeforeCents: cumulative,
      totalAtRiskCents: cumulative + stakeCents,
      remainingAfterLossCents: Number.isFinite(availableBefore) ? availableBefore - stakeCents : null,
      winNetCents: win.netCents,
      winProfitCents: win.profitCents,
      winCommissionCents: win.commissionCents,
      // Neto de toda la ronda si esta operación se gana:
      roundNetIfWinCents: win.netCents - cumulative,
      affordable,
    });
    cumulative += stakeCents;
    plannedCents += stakeCents;
  }

  const next = rows[0] || null;
  const totalRequiredCents = plannedCents;

  return {
    rows,
    next,
    targetCents,
    lostCents,
    stepIndex,
    steps,
    budgetCents: Number.isFinite(budgetCents) ? budgetCents : null,
    totalRequiredCents,
    affordableSteps,
    canAffordNext: next ? next.affordable : false,
    exhausted: rows.length === 0,
    // Cuánto cuesta llegar hasta el final de la escalera desde ahora:
    remainingCapitalAfterPlanCents: Number.isFinite(budgetCents) ? budgetCents - totalRequiredCents : null,
  };
}

/** Cuántos pasos aguanta un capital dado, empezando una ronda desde cero. */
export function maxStepsForBudget(budgetCents, config) {
  const cfg = normalizeConfig(config);
  const budget = Math.max(0, Math.round(budgetCents));
  let cumulative = 0;
  let steps = 0;
  let stake = cfg.baseStakeCents;
  for (let i = 0; i < MAX_STEPS_LIMIT; i += 1) {
    if (stake > budget - cumulative) break;
    cumulative += stake;
    steps += 1;
    const need = cumulative + roundTargetCents(cfg);
    stake = requiredStake(need, cfg);
    if (stake == null) break;
  }
  return { steps, capitalUsedCents: cumulative };
}

/** Capital necesario para completar N pasos de una ronda (desde cero). */
export function capitalForSteps(steps, config) {
  const cfg = normalizeConfig(config);
  const plan = planRound(cfg, { steps, budgetCents: Number.MAX_SAFE_INTEGER / 100 });
  return {
    steps: plan.rows.length,
    capitalCents: plan.totalRequiredCents,
    lastStakeCents: plan.rows.at(-1)?.stakeCents ?? null,
  };
}

/**
 * Plan consolidado para la UI: si hay ronda abierta usa su semilla y su pérdida;
 * si no, arranca desde cero con el saldo como presupuesto.
 */
export function buildPlan(config, options = {}) {
  const cfg = normalizeConfig(config);
  return planRound(cfg, {
    lostCents: options.lostCents ?? 0,
    stepIndex: options.stepIndex ?? 0,
    steps: options.steps ?? cfg.maxSteps,
    budgetCents: options.budgetCents,
  });
}

/**
 * Semilla máxima que permite completar `steps` pasos arriesgando como mucho
 * `riskFraction` del capital. Sirve para responder: "con este saldo, ¿cuánto
 * puedo poner en la primera operación sin que la escalera me quiebre?".
 */
export function suggestBaseStake(budgetCents, config, riskFraction = 0.5) {
  const cfg = normalizeConfig(config);
  const budget = Math.max(0, Math.round(budgetCents));
  const risk = clamp(riskFraction, 0.05, 1);
  if (budget <= 0) return 0;
  const target = Math.floor(budget * risk);

  // El costo de la escalera es casi lineal con la semilla: se estima y se ajusta.
  const probeBase = 100_00;
  const probe = planRound({ ...cfg, baseStakeCents: probeBase }, {
    steps: cfg.maxSteps,
    budgetCents: Number.MAX_SAFE_INTEGER / 100,
  });
  const multiple = probe.totalRequiredCents / probeBase;
  let base = Math.max(1, Math.floor(target / multiple));

  for (let i = 0; i < 60 && base > 1; i += 1) {
    const plan = planRound({ ...cfg, baseStakeCents: base }, {
      steps: cfg.maxSteps,
      budgetCents: Number.MAX_SAFE_INTEGER / 100,
    });
    if (plan.totalRequiredCents <= target && plan.rows.length === cfg.maxSteps) return base;
    base = Math.floor(base * 0.97);
  }
  return Math.max(1, base);
}

