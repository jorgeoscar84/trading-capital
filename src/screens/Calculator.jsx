import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { fmtMoney, fmtPct, fmtPctSmart } from '../lib/format.js';
import {
  capitalForSteps,
  maxStepsForBudget,
  netMultiplier,
  normalizeConfig,
  planRound,
  suggestBaseStake,
} from '../../shared/martingale.js';
import { Icon } from '../components/Icons.jsx';
import {
  Button,
  Card,
  Chips,
  Field,
  Micro,
  MoneyInput,
  PercentInput,
  Range,
  Segmented,
} from '../components/ui.jsx';

const STORAGE_KEY = 'martingala.calculadora.v1';

export function Calculator() {
  const { state, actions, busy, toast, go } = useApp();
  const currency = state.settings.currency;

  const [draft, setDraft] = useState(() => {
    const fallback = {
      capitalCents: state.settings.balanceCents,
      baseStakeCents: state.config.baseStakeCents,
      commissionPct: state.config.commissionPct,
      payoutPct: state.config.payoutPct,
      commissionOn: state.config.commissionOn,
      maxSteps: state.config.maxSteps,
      mode: state.config.mode,
      targetMultiplier: state.config.targetMultiplier,
    };
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...fallback, ...saved };
    } catch {
      /* almacenamiento no disponible */
    }
    return fallback;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {
      /* nada */
    }
  }, [draft]);

  const patch = (next) => setDraft((current) => ({ ...current, ...next }));
  const config = useMemo(() => normalizeConfig(draft), [draft]);
  const capital = draft.capitalCents ?? 0;
  const plan = useMemo(
    () => planRound(config, { steps: config.maxSteps, budgetCents: capital }),
    [config, capital],
  );
  const affordable = useMemo(() => maxStepsForBudget(capital, config), [capital, config]);
  const suggested = useMemo(() => suggestBaseStake(capital, config, 0.5), [capital, config]);
  const fullLadder = useMemo(() => capitalForSteps(config.maxSteps, config), [config]);
  const multiplier = netMultiplier(config);
  const breakEvenFactor = multiplier > 0 ? 1 / multiplier : 0;
  const fits = plan.rows.length === config.maxSteps && plan.affordableSteps === config.maxSteps;

  const apply = async () => {
    try {
      await actions.saveSettings({
        baseStakeCents: config.baseStakeCents,
        commissionPct: config.commissionPct,
        payoutPct: config.payoutPct,
        commissionOn: config.commissionOn,
        maxSteps: config.maxSteps,
        mode: config.mode,
        targetMultiplier: config.targetMultiplier,
      });
      toast({ tone: 'win', title: 'Configuración aplicada', text: 'Tu próxima operación ya usa estos valores.' });
      go('operar');
    } catch (failure) {
      toast({ tone: 'error', title: 'No se aplicó', text: failure.message });
    }
  };

  const copyLadder = async () => {
    const lines = plan.rows.map(
      (row) => `Paso ${row.step}: ${fmtMoney(row.stakeCents, currency)} (acumulado ${fmtMoney(row.totalAtRiskCents, currency)})`,
    );
    const text = `Escalera ${config.maxSteps} pasos · comisión ${fmtPct(config.commissionPct)}\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'neutral', title: 'Escalera copiada', text: 'Pégala donde la necesites.' });
    } catch {
      toast({ tone: 'error', title: 'No se pudo copiar', text: 'Tu navegador bloqueó el portapapeles.' });
    }
  };

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <div className="eyebrow"><span className="live-dot" /> Simulador</div>
          <h1>Calculadora</h1>
          <p className="screen-sub">Mueve los números y mira exactamente cuánto toca operar en cada paso.</p>
        </div>
        <Button variant="ghost" size="sm" icon="target" onClick={() => go('operar')}>
          Ir a operar
        </Button>
      </header>

      <div className="calc-grid">
        <Card className="calc-form">
          <div className="card-head">
            <div>
              <Micro>Tus datos</Micro>
              <h2>Parámetros</h2>
            </div>
            <button
              type="button"
              className="text-btn"
              onClick={() =>
                patch({
                  capitalCents: state.settings.balanceCents,
                  baseStakeCents: state.config.baseStakeCents,
                  commissionPct: state.config.commissionPct,
                  payoutPct: state.config.payoutPct,
                  commissionOn: state.config.commissionOn,
                  maxSteps: state.config.maxSteps,
                  mode: state.config.mode,
                  targetMultiplier: state.config.targetMultiplier,
                })
              }
            >
              <Icon name="refresh" size={14} /> Mi configuración
            </button>
          </div>

          <Field label="Capital disponible" hint="Lo que tienes en la cuenta para esta escalera." htmlFor="capital">
            <MoneyInput id="capital" cents={draft.capitalCents} onChange={(cents) => patch({ capitalCents: cents })} currency={currency} />
          </Field>

          <Field
            label="Monto de la primera operación"
            hint={
              suggested ? (
                <>
                  Para {config.maxSteps} pasos con la mitad del capital: {fmtMoney(suggested, currency)}.{' '}
                  <button
                    type="button"
                    className="field-link"
                    onClick={() => patch({ baseStakeCents: suggested })}
                  >
                    Usar
                  </button>
                </>
              ) : undefined
            }
            htmlFor="calc-base"
          >
            <MoneyInput id="calc-base" cents={draft.baseStakeCents} onChange={(cents) => patch({ baseStakeCents: cents })} currency={currency} />
          </Field>

          <div className="grid-2">
            <Field label="Comisión del banco" htmlFor="calc-commission">
              <PercentInput id="calc-commission" value={draft.commissionPct} onChange={(value) => patch({ commissionPct: value ?? 0 })} />
            </Field>
            <Field label="Pago por acierto" htmlFor="calc-payout">
              <PercentInput id="calc-payout" value={draft.payoutPct} onChange={(value) => patch({ payoutPct: value ?? 0 })} />
            </Field>
          </div>

          <Field label="La comisión se cobra sobre">
            <Segmented
              ariaLabel="Base de la comisión"
              value={draft.commissionOn}
              onChange={(value) => patch({ commissionOn: value })}
              options={[
                { value: 'profit', label: 'La ganancia' },
                { value: 'stake', label: 'El monto' },
              ]}
            />
          </Field>

          <Field label="Estrategia">
            <Segmented
              ariaLabel="Estrategia de Martingala"
              value={draft.mode}
              onChange={(value) => patch({ mode: value })}
              options={[
                { value: 'profit', label: 'Recuperar + ganar', icon: 'trendUp' },
                { value: 'recovery', label: 'Solo recuperar', icon: 'shield' },
              ]}
            />
          </Field>

          {draft.mode === 'profit' ? (
            <Field label="Meta al ganar" hint="Cuánto quieres ganar por ronda, en múltiplos de la semilla.">
              <Chips
                ariaLabel="Meta de ganancia"
                value={draft.targetMultiplier}
                onChange={(value) => patch({ targetMultiplier: value })}
                options={[
                  { value: 0.5, label: '0,5×' },
                  { value: 1, label: '1×' },
                  { value: 1.5, label: '1,5×' },
                  { value: 2, label: '2×' },
                  { value: 3, label: '3×' },
                ]}
              />
            </Field>
          ) : null}

          <Field label={`Tope de pasos: ${config.maxSteps}`} hint="Hasta dónde estás dispuesto a escalar.">
            <Range value={config.maxSteps} onChange={(value) => patch({ maxSteps: value })} min={2} max={30} />
          </Field>

          <div className="calc-apply">
            <Button full iconRight="arrowRight" loading={busy} onClick={apply}>
              Usar esta configuración
            </Button>
            <p className="muted tiny">Solo cambia los parámetros, no el saldo.</p>
          </div>
        </Card>

        <div className="calc-side">
          <Card className="result-card">
            <div className="result-top">
              <Micro>Próximo monto a operar</Micro>
              <span className="mode-pill">{draft.mode === 'recovery' ? 'Recuperar' : `Ganar ${draft.targetMultiplier}×`}</span>
            </div>
            <div className="result-value">{fmtMoney(plan.next?.stakeCents ?? 0, currency)}</div>
            <p className="result-sub">
              Arriesgas eso para {draft.mode === 'recovery' ? 'quedar en cero' : `ganar ${fmtMoney(plan.targetCents, currency)}`}
              {plan.next && plan.next.winCommissionCents > 0 ? ` · comisión ${fmtMoney(plan.next.winCommissionCents, currency)}` : ''}
            </p>

            <div className="result-stats">
              <div>
                <span>Capital para {config.maxSteps} pasos</span>
                <strong>{fmtMoney(fullLadder.capitalCents, currency)}</strong>
              </div>
              <div>
                <span>Tu capital aguanta</span>
                <strong className={fits ? 'pos' : 'warn'}>{affordable.steps} pasos</strong>
              </div>
              <div>
                <span>Riesgo si completas</span>
                <strong className={(plan.totalRequiredCents / Math.max(1, capital)) > 1 ? 'warn' : ''}>
                  {fmtPctSmart((plan.totalRequiredCents / Math.max(1, capital)) * 100)}
                </strong>
              </div>
            </div>

            <div className={`result-note ${fits ? 'is-ok' : 'is-warn'}`}>
              <Icon name={fits ? 'check' : 'alert'} size={16} />
              <span>
                {fits
                  ? 'La escalera completa cabe en tu capital.'
                  : `Con este capital llegas al paso ${affordable.steps}. Para los ${config.maxSteps} necesitas ${fmtMoney(Math.max(0, fullLadder.capitalCents - capital), currency)} más o una semilla más pequeña.`}
              </span>
            </div>
          </Card>

          <Card className="insight-card">
            <Micro>Cómo se come la comisión</Micro>
            <p className="insight-lead">
              De cada {fmtMoney(100, currency)} que ganas, el banco retiene{' '}
              <strong>{fmtMoney(Math.round(100 * (config.commissionPct / 100)), currency)}</strong>.
            </p>
            <ul className="facts">
              <li>
                <span>Neto por 1,00 arriesgado</span>
                <strong>{fmtMoney(Math.round(100 * multiplier), currency)}</strong>
              </li>
              <li>
                <span>Para recuperar 1,00 necesitas</span>
                <strong>{fmtMoney(Math.round(100 * breakEvenFactor), currency)}</strong>
              </li>
              <li>
                <span>Comisión por cada 1,00 ganado</span>
                <strong>{fmtMoney(Math.round(100 * (config.commissionPct / 100)), currency)}</strong>
              </li>
              <li>
                <span>Pasos que cubre tu capital</span>
                <strong>{affordable.steps} de {config.maxSteps}</strong>
              </li>
            </ul>
            <p className="insight-foot">
              {config.mode === 'recovery'
                ? 'En modo recuperar, el paso ganador te deja en cero: no ganas, pero tampoco pierdes.'
                : 'En modo ganar, el paso ganador te devuelve lo perdido y suma la meta.'}
            </p>
          </Card>
        </div>
      </div>

      <Card className="ladder-table-card">
        <div className="card-head">
          <div>
            <Micro>Detalle</Micro>
            <h2>Escalera completa</h2>
          </div>
          <button type="button" className="text-btn" onClick={copyLadder}>
            <Icon name="copy" size={14} /> Copiar
          </button>
        </div>
        <div className="table-wrap">
          <table className="ladder-table">
            <thead>
              <tr>
                <th>Paso</th>
                <th className="num">Monto</th>
                <th className="num">Acumulado</th>
                <th className="num">Comisión</th>
                <th className="num">Neto si gana</th>
                <th className="num">Saldo restante</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((row) => (
                <tr key={row.step} className={row.affordable ? '' : 'is-off'}>
                  <td><span className="step-badge">{row.step}</span></td>
                  <td className="num strong">{fmtMoney(row.stakeCents, currency)}</td>
                  <td className="num">{fmtMoney(row.totalAtRiskCents, currency)}</td>
                  <td className="num muted">{fmtMoney(row.winCommissionCents, currency)}</td>
                  <td className="num pos">+{fmtMoney(Math.max(0, row.roundNetIfWinCents), currency)}</td>
                  <td className="num">{fmtMoney(row.remainingAfterLossCents ?? 0, currency)}</td>
                  <td>
                    <span className={`table-state ${row.affordable ? 'is-ok' : 'is-off'}`}>
                      {row.affordable ? 'Alcanza' : 'Sin saldo'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ladder-foot">
          <span>
            Total expuesto: <strong>{fmtMoney(plan.totalRequiredCents, currency)}</strong>
          </span>
          <span>
            Meta por ronda: <strong>{fmtMoney(plan.targetCents, currency)}</strong>
          </span>
          <span>
            Pasos alcanzables: <strong>{plan.affordableSteps} de {config.maxSteps}</strong>
          </span>
        </div>
      </Card>
    </div>
  );
}
