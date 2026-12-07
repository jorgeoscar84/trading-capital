import { useMemo, useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { fmtMoney, fmtPct } from '../lib/format.js';
import { planRound, suggestBaseStake, normalizeConfig } from '../../shared/martingale.js';
import { Icon, Logo } from '../components/Icons.jsx';
import {
  Button,
  Field,
  Micro,
  MoneyInput,
  PercentInput,
  Stepper,
} from '../components/ui.jsx';

export function Setup() {
  const { actions, busy, toast } = useApp();
  const [form, setForm] = useState({
    balanceCents: null,
    baseStakeCents: 100,
    commissionPct: 18,
    payoutPct: 100,
    commissionOn: 'profit',
    maxSteps: 10,
    mode: 'profit',
    targetMultiplier: 1,
  });
  const [error, setError] = useState('');

  const patch = (next) => setForm((current) => ({ ...current, ...next }));
  const config = useMemo(() => normalizeConfig(form), [form]);
  const plan = useMemo(
    () => planRound(config, { steps: config.maxSteps, budgetCents: form.balanceCents ?? 0 }),
    [config, form.balanceCents],
  );
  const suggested = useMemo(
    () => (form.balanceCents ? suggestBaseStake(form.balanceCents, config, 0.5) : 0),
    [form.balanceCents, config],
  );
  const fitsEverything = plan.rows.length === config.maxSteps && plan.affordableSteps === config.maxSteps;

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (!form.balanceCents || form.balanceCents <= 0) {
      setError('Escribe cuánto tienes en la cuenta para empezar.');
      return;
    }
    if (!form.baseStakeCents || form.baseStakeCents <= 0) {
      setError('Define el monto de tu primera operación.');
      return;
    }
    try {
      await actions.setup({ ...form, ...config });
      toast({ tone: 'win', title: 'Cuenta lista', text: 'Ya puedes registrar tu primera operación.' });
    } catch (failure) {
      setError(failure.message || 'No se pudo guardar');
    }
  }

  return (
    <div className="setup">
      <header className="setup-head">
        <span className="auth-mark"><Logo size={28} /></span>
        <div>
          <Micro>Configuración inicial</Micro>
          <h1>Preparemos tu cuenta</h1>
          <p>Tres datos y la app calcula sola cuánto operar en cada paso.</p>
        </div>
      </header>

      <form className="setup-grid" onSubmit={onSubmit}>
        <div className="setup-form card">
          <div className="setup-block">
            <Micro>01 · Tu capital</Micro>
            <Field
              label="¿Cuánto tienes en la cuenta?"
              hint="Es tu saldo real disponible para operar. Podrás ajustarlo cuando quieras."
              htmlFor="balance"
            >
              <MoneyInput id="balance" cents={form.balanceCents} onChange={(cents) => patch({ balanceCents: cents })} autoFocus />
            </Field>
          </div>

          <div className="setup-block">
            <Micro>02 · La operación</Micro>
            <div className="grid-2">
              <Field
                label="Primera operación"
                hint={
                  suggested ? (
                    <>
                      Sugerida: {fmtMoney(suggested)} para 10 pasos con la mitad de tu saldo.{' '}
                      <button
                        type="button"
                        className="field-link"
                        onClick={() => patch({ baseStakeCents: suggested })}
                      >
                        Usar
                      </button>
                    </>
                  ) : (
                    'El monto con el que arrancas la ronda.'
                  )
                }
                htmlFor="base"
              >
                <MoneyInput id="base" cents={form.baseStakeCents} onChange={(cents) => patch({ baseStakeCents: cents })} />
              </Field>

              <Field label="Comisión del banco" hint="Lo que retiene el broker de tu ganancia." htmlFor="commission">
                <PercentInput id="commission" value={form.commissionPct} onChange={(value) => patch({ commissionPct: value ?? 0 })} />
              </Field>
            </div>
          </div>

          <div className="setup-block">
            <Micro>03 · La estrategia</Micro>
            <div className="choice-grid">
              <button
                type="button"
                className={`choice ${form.mode === 'profit' ? 'is-active' : ''}`}
                onClick={() => patch({ mode: 'profit' })}
              >
                <span className="choice-icon"><Icon name="trendUp" size={18} /></span>
                <strong>Recuperar + ganar</strong>
                <span>Al ganar recuperas todo lo perdido y además ganas la semilla.</span>
              </button>
              <button
                type="button"
                className={`choice ${form.mode === 'recovery' ? 'is-active' : ''}`}
                onClick={() => patch({ mode: 'recovery' })}
              >
                <span className="choice-icon"><Icon name="shield" size={18} /></span>
                <strong>Solo recuperar</strong>
                <span>Al ganar quedas en cero. La versión menos agresiva.</span>
              </button>
            </div>

            <Field
              label="¿Hasta cuántos pasos de Martingala?"
              hint="Puedes cambiarlo cuando quieras. 10 o más te da margen para rachas largas."
            >
              <div className="steps-row">
                <Stepper value={form.maxSteps} onChange={(value) => patch({ maxSteps: value })} min={2} max={30} suffix="pasos" />
                <span className="steps-hint">
                  {!form.balanceCents
                    ? 'Escribe tu saldo y te digo hasta dónde llega.'
                    : plan.affordableSteps >= config.maxSteps
                      ? 'Tu saldo alcanza para todos.'
                      : `Tu saldo alcanza para ${plan.affordableSteps} de ${config.maxSteps}.`}
                </span>
              </div>
            </Field>

            <details className="advanced">
              <summary>Ajustes finos del broker</summary>
              <div className="grid-2">
                <Field label="Pago por acierto" hint="100% = ganas lo mismo que arriesgas." htmlFor="payout">
                  <PercentInput id="payout" value={form.payoutPct} onChange={(value) => patch({ payoutPct: value ?? 0 })} />
                </Field>
                <Field label="La comisión se cobra sobre" htmlFor="commission-on">
                  <select
                    id="commission-on"
                    className="input"
                    value={form.commissionOn}
                    onChange={(event) => patch({ commissionOn: event.target.value })}
                  >
                    <option value="profit">La ganancia</option>
                    <option value="stake">El monto operado</option>
                  </select>
                </Field>
              </div>
            </details>
          </div>

          {error ? <p className="form-error" role="alert">{error}</p> : null}

          <Button type="submit" full size="lg" loading={busy} iconRight="arrowRight">
            Empezar a operar
          </Button>
        </div>

        <aside className="setup-preview card">
          <Micro>Vista previa de tu escalera</Micro>

          <div className="preview-amount">
            <span>Paso 1</span>
            <strong>{fmtMoney(plan.next?.stakeCents ?? form.baseStakeCents ?? 0)}</strong>
          </div>

          <div className="preview-rows">
            {plan.rows.slice(0, 5).map((row) => (
              <div className="preview-row" key={row.step}>
                <span className="preview-step">{row.step}</span>
                <span className="preview-stake">{fmtMoney(row.stakeCents)}</span>
                <span className={`preview-cum ${row.affordable ? '' : 'is-off'}`}>{fmtMoney(row.totalAtRiskCents)}</span>
                <span className="preview-goal">
                  {row.isFirst || row.roundNetIfWinCents > 0 ? `+${fmtMoney(Math.max(0, row.roundNetIfWinCents))}` : fmtMoney(0)}
                </span>
              </div>
            ))}
          </div>
          <div className="preview-legend">
            <span>Paso</span>
            <span>Monto</span>
            <span>Acumulado</span>
            <span>Si gana</span>
          </div>

          <div className={`preview-callout ${!form.balanceCents ? 'is-warn' : fitsEverything ? 'is-ok' : 'is-warn'}`}>
            <Icon name={form.balanceCents && fitsEverything ? 'check' : 'alert'} size={17} />
            <div>
              <strong>
                {!form.balanceCents
                  ? 'Falta tu saldo'
                  : fitsEverything
                    ? 'Tu saldo cubre la escalera completa'
                    : `Te faltan ${fmtMoney(Math.max(0, plan.totalRequiredCents - (form.balanceCents ?? 0)))}`}
              </strong>
              <p>
                {config.maxSteps} pasos con {fmtPct(config.commissionPct)} de comisión cuestan{' '}
                {fmtMoney(plan.totalRequiredCents)} en total.
              </p>
            </div>
          </div>

          <div className="preview-note">
            Con {fmtPct(config.commissionPct)} de comisión necesitas{' '}
            <strong>{fmtMoney(plan.rows[1]?.stakeCents ?? 0)}</strong> en el paso 2 para recuperar{' '}
            {fmtMoney(form.baseStakeCents ?? 0)}.
          </div>
        </aside>
      </form>
    </div>
  );
}
