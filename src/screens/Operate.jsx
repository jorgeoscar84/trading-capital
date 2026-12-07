import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { fmtMoney, fmtMoneySigned, fmtPct, fmtPctSmart, fmtTime, statusLabel } from '../lib/format.js';
import { Icon } from '../components/Icons.jsx';
import {
  Button,
  Card,
  Dots,
  Field,
  Micro,
  Modal,
  Money,
  MoneyInput,
  Segmented,
  Sparkline,
} from '../components/ui.jsx';

const modeLabel = (mode, multiplier) =>
  mode === 'recovery' ? 'Solo recuperar' : `Ganar ${Number(multiplier) === 1 ? '1×' : `${multiplier}×`}`;

const haptic = (pattern) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* sin soporte */
  }
};

export function Operate() {
  const { state, actions, busy, toast, go } = useApp();
  const { settings, round, plan, stats, config } = state;
  const currency = settings.currency;

  const next = plan.next;
  const stepNumber = round ? round.stepIndex + 1 : 1;
  const maxSteps = settings.maxSteps;
  const lostCents = round?.stakedCents ?? 0;
  const targetCents = plan.targetCents;
  const canOperate = Boolean(next && next.affordable);
  const remainingSteps = Math.max(0, maxSteps - (round?.stepIndex ?? 0));
  const ladderRiskPct = next ? Math.min(1, plan.totalRequiredCents / Math.max(1, settings.balanceCents)) : 0;

  const [manualOpen, setManualOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [manualResult, setManualResult] = useState('loss');
  const [manualStake, setManualStake] = useState(null);
  const [manualNet, setManualNet] = useState(null);
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState('');

  const equity = useMemo(() => {
    const points = [{ at: null, cents: settings.initialBalanceCents || settings.balanceCents }];
    return [...points, ...(stats.equity || [])];
  }, [stats.equity, settings.initialBalanceCents, settings.balanceCents]);

  const submit = useCallback(
    async (result, overrides = {}) => {
      try {
        const response = await actions.record(result, overrides);
        if (!response) return;
        haptic(result === 'win' ? [16, 36, 16] : 10);
        const undo = {
          label: 'Deshacer',
          onClick: async () => {
            try {
              await actions.undo();
              toast({ tone: 'neutral', title: 'Operación deshecha', text: 'El saldo volvió a su lugar.' });
            } catch (failure) {
              toast({ tone: 'error', title: 'No se pudo deshacer', text: failure.message });
            }
          },
        };
        if (result === 'win') {
          const net = response.round?.netCents ?? 0;
          toast({
            tone: 'win',
            title: `Ronda ganada ${fmtMoneySigned(net, currency)}`,
            text: `Cerraste en ${response.round?.stepIndex ?? 1} paso(s). Saldo: ${fmtMoney(response.settings.balanceCents, currency)}.`,
            action: undo,
          });
        } else if (response.round?.status === 'exhausted') {
          toast({
            tone: 'warn',
            title: 'Tope de pasos alcanzado',
            text: 'La ronda se cerró. Sube el nivel de pasos o ajusta el saldo para la próxima.',
          });
        } else {
          const following = response.plan?.next?.stakeCents;
          toast({
            tone: 'loss',
            title: 'Pérdida registrada',
            text: following
              ? `Siguiente operación: ${fmtMoney(following, currency)}`
              : 'No queda saldo para el siguiente paso.',
            action: undo,
          });
        }
      } catch (failure) {
        toast({ tone: 'error', title: 'No se registró', text: failure.message });
      }
    },
    [actions, currency, toast],
  );

  useEffect(() => {
    const onKey = (event) => {
      if (manualOpen || closeOpen) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.metaKey || event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === 'g' && canOperate && !busy) submit('win');
      if (key === 'p' && canOperate && !busy) submit('loss');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manualOpen, closeOpen, canOperate, busy, submit]);

  const openManual = () => {
    setManualResult('loss');
    setManualStake(next?.stakeCents ?? null);
    setManualNet(null);
    setManualNote('');
    setManualError('');
    setManualOpen(true);
  };

  const submitManual = async (event) => {
    event.preventDefault();
    setManualError('');
    if (!manualStake || manualStake <= 0) {
      setManualError('Escribe el monto que operaste.');
      return;
    }
    await submit(manualResult, {
      stakeCents: manualStake,
      netCents: manualResult === 'win' && manualNet != null ? manualNet : undefined,
      note: manualNote.trim() || undefined,
    });
    setManualOpen(false);
  };

  const heroSub = (() => {
    if (!next) return 'No hay un monto posible con esta configuración.';
    if (!round || lostCents === 0) {
      return (
        <>
          Arriesgas <b>{fmtMoney(next.stakeCents, currency)}</b>. Si ganas sumas{' '}
          <b className="pos">+{fmtMoney(next.winNetCents, currency)}</b>; si pierdes arranca la escalera.
        </>
      );
    }
    if (config.mode === 'recovery') {
      return (
        <>
          Recuperas <b>{fmtMoney(lostCents, currency)}</b> y cierras la ronda en cero.
        </>
      );
    }
    return (
      <>
        Recuperas <b>{fmtMoney(lostCents, currency)}</b> y te llevas{' '}
        <b className="pos">+{fmtMoney(targetCents, currency)}</b>.
      </>
    );
  })();

  const nextStake = next?.stakeCents ?? 0;
  const nextWin = next?.winNetCents ?? 0;

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <div className="eyebrow">
            <span className={`live-dot ${round ? 'is-live' : ''}`} />
            {round ? `Ronda #${round.id} en curso` : 'Sin ronda activa'}
            {round ? <span className="eyebrow-sep">·</span> : null}
            {round ? <span>inicio {fmtTime(round.startedAt)}</span> : <span>lista para operar</span>}
          </div>
          <h1>Operar</h1>
        </div>
        <div className="head-actions">
          <span className="mode-pill">
            <Icon name={config.mode === 'recovery' ? 'shield' : 'trendUp'} size={14} />
            {modeLabel(config.mode, config.targetMultiplier)}
          </span>
          {round ? (
            <button type="button" className="ghost-btn" onClick={() => setCloseOpen(true)}>
              Cerrar ronda
            </button>
          ) : null}
        </div>
      </header>

      <div className="operate-grid">
        <div className="col-main">
          <Card className={`hero-card ${!canOperate ? 'is-blocked' : ''}`}>
            <div className="hero-head">
              <div>
                <Micro>{round ? 'Próxima operación' : 'Primera operación de la ronda'}</Micro>
                <div className="hero-title">
                  {round ? `Paso ${stepNumber} de ${maxSteps}` : 'Nueva ronda'}
                </div>
              </div>
              <div className="hero-badge" aria-hidden="true">
                <span>{stepNumber}</span>
                <small>/{maxSteps}</small>
              </div>
            </div>

            <div className="hero-amount">
              <Money cents={nextStake} currency={currency} className="hero-value" />
            </div>

            <p className="hero-sub">{heroSub}</p>

            <Dots total={maxSteps} done={round?.stepIndex ?? 0} />

            <div className="hero-metrics">
              <div className="hero-metric">
                <span>En riesgo</span>
                <strong>{fmtMoney(next?.totalAtRiskCents ?? 0, currency)}</strong>
                <small>{fmtPctSmart(((next?.totalAtRiskCents ?? 0) / Math.max(1, settings.balanceCents)) * 100)} del saldo</small>
              </div>
              <div className="hero-metric">
                <span>Si pierdo</span>
                <strong className="neg">{fmtMoney(next?.remainingAfterLossCents ?? 0, currency)}</strong>
                <small>queda en la cuenta</small>
              </div>
              <div className="hero-metric">
                <span>Si gano</span>
                <strong className="pos">+{fmtMoney(next?.roundNetIfWinCents ?? nextWin, currency)}</strong>
                <small>neto de la ronda</small>
              </div>
            </div>

            {!canOperate && next ? (
              <div className="notice notice-warn">
                <Icon name="alert" size={17} />
                <div>
                  <strong>Te faltan {fmtMoney(Math.max(0, nextStake - settings.balanceCents), currency)}</strong>
                  <p>El paso {stepNumber} pide {fmtMoney(nextStake, currency)} y tienes {fmtMoney(settings.balanceCents, currency)}.</p>
                </div>
                <button type="button" className="notice-action" onClick={() => go('ajustes')}>Agregar saldo</button>
              </div>
            ) : null}

            {!next ? (
              <div className="notice notice-error">
                <Icon name="alert" size={17} />
                <div>
                  <strong>La escalera no puede continuar</strong>
                  <p>Con {fmtPct(config.commissionPct)} de comisión el próximo monto no se puede calcular. Revisa la configuración.</p>
                </div>
              </div>
            ) : null}

            {canOperate && plan.affordableSteps < remainingSteps ? (
              <div className="notice notice-info">
                <Icon name="info" size={17} />
                <div>
                  <strong>Tu saldo cubre {plan.affordableSteps} paso(s) más</strong>
                  <p>Si llegas al final de la escalera sin ganar, la ronda se cierra con la pérdida acumulada.</p>
                </div>
              </div>
            ) : null}

            <div className="trade-actions">
              <button
                type="button"
                className="trade-btn trade-loss"
                onClick={() => submit('loss')}
                disabled={!canOperate || busy}
              >
                <Icon name="trendDown" size={22} />
                <span className="trade-label">Perdí</span>
                <span className="trade-amount">−{fmtMoney(nextStake, currency).replace('$', '$')}</span>
              </button>
              <button
                type="button"
                className="trade-btn trade-win"
                onClick={() => submit('win')}
                disabled={!canOperate || busy}
              >
                <Icon name="trendUp" size={22} />
                <span className="trade-label">Gané</span>
                <span className="trade-amount">+{fmtMoney(nextWin, currency)}</span>
              </button>
            </div>

            <div className="hero-foot">
              <button type="button" className="text-btn" onClick={openManual}>
                <Icon name="edit" size={14} />
                Registrar con otro monto
              </button>
              <span className="kbd-hint">
                <kbd>G</kbd> gana <kbd>P</kbd> pierde
              </span>
            </div>
          </Card>

          <Card className="ladder-card">
            <div className="card-head">
              <div>
                <Micro>Escalera</Micro>
                <h2>Tus próximos pasos</h2>
              </div>
              <button type="button" className="text-btn" onClick={() => go('calculadora')}>
                Ver todo <Icon name="arrowRight" size={14} />
              </button>
            </div>

            <div className="ladder">
              {plan.rows.slice(0, 5).map((row) => (
                <div
                  key={row.step}
                  className={`ladder-row ${row.step === stepNumber ? 'is-current' : ''} ${row.affordable ? '' : 'is-off'}`}
                >
                  <span className="ladder-step">{row.step}</span>
                  <div className="ladder-main">
                    <strong>{fmtMoney(row.stakeCents, currency)}</strong>
                    <span>{row.isFirst ? 'monto semilla' : `acumulado ${fmtMoney(row.cumulativeBeforeCents, currency)}`}</span>
                  </div>
                  <div className="ladder-end">
                    <span>{row.affordable ? 'si gana' : 'sin saldo'}</span>
                    <strong className={row.affordable ? 'pos' : 'muted'}>
                      {row.affordable ? `+${fmtMoney(Math.max(0, row.roundNetIfWinCents), currency)}` : '—'}
                    </strong>
                  </div>
                </div>
              ))}
              {plan.rows.length === 0 ? <p className="muted">No hay pasos disponibles.</p> : null}
            </div>
          </Card>
        </div>

        <aside className="col-side">
          <Card className="balance-card">
            <div className="balance-top">
              <Micro>Saldo en cuenta</Micro>
              <span className={`delta-chip ${stats.netCents < 0 ? 'is-neg' : 'is-pos'}`}>
                {fmtMoneySigned(stats.netCents, currency)}
              </span>
            </div>
            <div className="balance-value">
              <Money cents={settings.balanceCents} currency={currency} />
            </div>
            <p className="balance-sub">
              Capital inicial {fmtMoney(settings.initialBalanceCents, currency)} · comisión {fmtPct(config.commissionPct)}
            </p>
            <Sparkline points={equity} />
            <div className="balance-stats">
              <div>
                <span>Rondas</span>
                <strong>{stats.rounds.closed}</strong>
              </div>
              <div>
                <span>Ganadas</span>
                <strong>{stats.rounds.closed ? fmtPct(stats.rounds.winRate * 100) : '—'}</strong>
              </div>
              <div>
                <span>Comisión</span>
                <strong>{fmtMoney(stats.operations.commissionCents, currency)}</strong>
              </div>
            </div>
          </Card>

          <Card className="facts-card">
            <Micro>Resumen de la ronda</Micro>
            <ul className="facts">
              <li>
                <span>Pasos usados</span>
                <strong>{round?.stepIndex ?? 0} de {maxSteps}</strong>
              </li>
              <li>
                <span>Perdido en la ronda</span>
                <strong className={lostCents > 0 ? 'neg' : ''}>{fmtMoney(lostCents, currency)}</strong>
              </li>
              <li>
                <span>Objetivo al ganar</span>
                <strong className="pos">
                  {config.mode === 'recovery' ? fmtMoney(0, currency) : `+${fmtMoney(targetCents, currency)}`}
                </strong>
              </li>
              <li>
                <span>Capital para completar</span>
                <strong>{fmtMoney(plan.totalRequiredCents, currency)}</strong>
              </li>
              <li>
                <span>Riesgo de la escalera</span>
                <strong>{fmtPctSmart(ladderRiskPct * 100)}</strong>
              </li>
              <li>
                <span>Modo</span>
                <strong>{modeLabel(config.mode, config.targetMultiplier)}</strong>
              </li>
            </ul>
          </Card>

          <Card className="recent-card">
            <div className="card-head">
              <Micro>Actividad</Micro>
              <button type="button" className="text-btn" onClick={() => go('historial')}>
                Historial <Icon name="arrowRight" size={14} />
              </button>
            </div>
            {state.recentRounds.length === 0 ? (
              <p className="muted small">Todavía no hay rondas registradas.</p>
            ) : (
              <ul className="mini-rounds">
                {state.recentRounds.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>Ronda #{item.id}</strong>
                      <span>{statusLabel(item.status)}{item.operations?.length ? ` · ${item.operations.length} ops` : ''}</span>
                    </div>
                    <span className={item.netCents < 0 ? 'neg' : 'pos'}>{fmtMoneySigned(item.netCents, currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>

      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Registrar operación"
        subtitle="Usa el monto real que ejecutaste en el broker."
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => setManualOpen(false)}>Cancelar</button>
            <Button type="submit" form="manual-form" loading={busy}>Registrar</Button>
          </>
        }
      >
        <form id="manual-form" className="stack" onSubmit={submitManual}>
          <Segmented
            ariaLabel="Resultado"
            value={manualResult}
            onChange={(value) => setManualResult(value)}
            options={[
              { value: 'loss', label: 'Perdí', icon: 'trendDown' },
              { value: 'win', label: 'Gané', icon: 'trendUp' },
            ]}
          />
          <Field label="Monto operado" htmlFor="manual-stake">
            <MoneyInput id="manual-stake" cents={manualStake} onChange={setManualStake} currency={currency} autoFocus />
          </Field>
          {manualResult === 'win' ? (
            <Field
              label="Ganancia neta real (opcional)"
              hint={next ? `Calculada: ${fmtMoney(next.winNetCents, currency)}. Cámbiala si el broker pagó distinto.` : 'Solo si el broker pagó distinto a lo calculado.'}
              htmlFor="manual-net"
            >
              <MoneyInput id="manual-net" cents={manualNet} onChange={setManualNet} currency={currency} placeholder="Automática" />
            </Field>
          ) : null}
          <Field label="Nota (opcional)" htmlFor="manual-note">
            <input
              id="manual-note"
              className="input"
              value={manualNote}
              maxLength={200}
              onChange={(event) => setManualNote(event.target.value)}
              placeholder="Ej: entrada en EUR/USD 1.0850"
            />
          </Field>
          {manualError ? <p className="form-error" role="alert">{manualError}</p> : null}
        </form>
      </Modal>

      <Modal
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        title="¿Cerrar la ronda?"
        subtitle={`Se cerrará con la pérdida acumulada de ${fmtMoney(lostCents, currency)}. El saldo no cambia.`}
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => setCloseOpen(false)}>Cancelar</button>
            <Button
              variant="danger"
              loading={busy}
              onClick={async () => {
                try {
                  await actions.closeRound('manual');
                  toast({ tone: 'neutral', title: 'Ronda cerrada', text: 'Puedes empezar una nueva cuando quieras.' });
                  setCloseOpen(false);
                } catch (failure) {
                  toast({ tone: 'error', title: 'No se cerró', text: failure.message });
                }
              }}
            >
              Cerrar ronda
            </Button>
          </>
        }
      >
        <p className="muted small">
          Útil cuando decides dejar de insistir en una racha. Las operaciones quedan guardadas en el historial.
        </p>
      </Modal>
    </div>
  );
}
