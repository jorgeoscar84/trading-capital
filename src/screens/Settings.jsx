import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { fmtDate, fmtMoney, fmtMoneySigned, fmtPct } from '../lib/format.js';
import { planRound, normalizeConfig } from '../../shared/martingale.js';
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

const CURRENCIES = [
  { value: 'USD', label: 'Dólar (USD)' },
  { value: 'EUR', label: 'Euro (EUR)' },
  { value: 'COP', label: 'Peso colombiano (COP)' },
  { value: 'MXN', label: 'Peso mexicano (MXN)' },
  { value: 'ARS', label: 'Peso argentino (ARS)' },
  { value: 'CLP', label: 'Peso chileno (CLP)' },
  { value: 'PEN', label: 'Sol (PEN)' },
];

const toDraft = (settings) => ({
  currency: settings.currency,
  baseStakeCents: settings.baseStakeCents,
  commissionPct: settings.commissionPct,
  payoutPct: settings.payoutPct,
  commissionOn: settings.commissionOn,
  maxSteps: settings.maxSteps,
  mode: settings.mode,
  targetMultiplier: settings.targetMultiplier,
});

export function Settings() {
  const { state, actions, busy, toast } = useApp();
  const currency = state.settings.currency;
  const [draft, setDraft] = useState(() => toDraft(state.settings));
  const [balanceMode, setBalanceMode] = useState('set');
  const [balanceValue, setBalanceValue] = useState(state.settings.balanceCents);
  const [movement, setMovement] = useState(null);
  const [movementNote, setMovementNote] = useState('');

  useEffect(() => {
    setDraft(toDraft(state.settings));
  }, [
    state.settings.currency,
    state.settings.baseStakeCents,
    state.settings.commissionPct,
    state.settings.payoutPct,
    state.settings.commissionOn,
    state.settings.maxSteps,
    state.settings.mode,
    state.settings.targetMultiplier,
  ]);

  useEffect(() => {
    setBalanceValue(state.settings.balanceCents);
  }, [state.settings.balanceCents]);

  const config = useMemo(() => normalizeConfig(draft), [draft]);
  const preview = useMemo(
    () => planRound(config, { steps: config.maxSteps, budgetCents: state.settings.balanceCents }),
    [config, state.settings.balanceCents],
  );
  const saved = toDraft(state.settings);
  const dirty = Object.keys(saved).some((key) => saved[key] !== config[key]);

  const patch = (next) => setDraft((current) => ({ ...current, ...next }));

  const save = async () => {
    try {
      await actions.saveSettings({ ...config, currency: draft.currency });
      toast({ tone: 'win', title: 'Ajustes guardados', text: 'Se aplican desde la próxima operación.' });
    } catch (failure) {
      toast({ tone: 'error', title: 'No se guardó', text: failure.message });
    }
  };

  const applyBalance = async () => {
    try {
      if (balanceMode === 'set') {
        if (balanceValue == null || balanceValue < 0) {
          toast({ tone: 'error', title: 'Saldo inválido', text: 'Escribe un monto igual o mayor a cero.' });
          return;
        }
        await actions.adjustBalance({ mode: 'set', amountCents: balanceValue, note: 'Saldo ajustado' });
        toast({ tone: 'win', title: 'Saldo actualizado', text: fmtMoney(balanceValue, currency) });
      }
    } catch (failure) {
      toast({ tone: 'error', title: 'No se pudo', text: failure.message });
    }
  };

  const applyMovement = async (sign) => {
    const amount = Math.abs(Number(movement) || 0);
    if (!amount) {
      toast({ tone: 'error', title: 'Falta el monto', text: 'Escribe cuánto agregas o retiras.' });
      return;
    }
    try {
      await actions.adjustBalance({
        amountCents: sign * amount,
        note: movementNote || (sign > 0 ? 'Depósito' : 'Retiro'),
      });
      setMovement(null);
      setMovementNote('');
      toast({
        tone: 'win',
        title: sign > 0 ? 'Depósito registrado' : 'Retiro registrado',
        text: fmtMoneySigned(sign * amount, currency),
      });
    } catch (failure) {
      toast({ tone: 'error', title: 'No se pudo', text: failure.message });
    }
  };

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <div className="eyebrow"><span className="live-dot" /> Tu cuenta</div>
          <h1>Ajustes</h1>
          <p className="screen-sub">Saldo, comisión del banco y estrategia. Todo se puede cambiar cuando quieras.</p>
        </div>
      </header>

      <div className="settings-grid">
        <div className="stack-lg">
          <Card className="settings-card">
            <div className="card-head">
              <div>
                <Micro>Capital</Micro>
                <h2>Saldo en cuenta</h2>
              </div>
              <span className="current-balance">{fmtMoney(state.settings.balanceCents, currency)}</span>
            </div>

            <Segmented
              ariaLabel="Forma de ajustar el saldo"
              value={balanceMode}
              onChange={(value) => setBalanceMode(value)}
              options={[
                { value: 'set', label: 'Fijar saldo' },
                { value: 'move', label: 'Movimiento' },
              ]}
            />

            {balanceMode === 'set' ? (
              <>
                <Field label="Saldo real disponible" hint="Úsalo cuando cierres la plataforma y sepas el número exacto.">
                  <MoneyInput cents={balanceValue} onChange={setBalanceValue} currency={currency} />
                </Field>
                <Button loading={busy} onClick={applyBalance} icon="check">
                  Guardar saldo
                </Button>
              </>
            ) : (
              <>
                <Field label="Monto del movimiento" hint="Positivo para depositar, negativo para retirar.">
                  <MoneyInput cents={movement} onChange={setMovement} currency={currency} />
                </Field>
                <Field label="Nota">
                  <input
                    className="input"
                    value={movementNote}
                    onChange={(event) => setMovementNote(event.target.value)}
                    placeholder="Ej: depósito del lunes"
                    maxLength={160}
                  />
                </Field>
                <div className="row-actions">
                  <Button variant="ghost" loading={busy} onClick={() => applyMovement(-1)}>
                    Retirar
                  </Button>
                  <Button loading={busy} onClick={() => applyMovement(1)} icon="plus">
                    Agregar
                  </Button>
                </div>
              </>
            )}

            {state.adjustments.length > 0 ? (
              <details className="advanced">
                <summary>Últimos movimientos de saldo</summary>
                <ul className="movement-list">
                  {state.adjustments.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong className={item.amountCents < 0 ? 'neg' : 'pos'}>
                          {fmtMoneySigned(item.amountCents, currency)}
                        </strong>
                        <span>{item.note || 'Ajuste'} · {fmtDate(item.createdAt)}</span>
                      </div>
                      <span className="muted">{fmtMoney(item.balanceAfterCents, currency)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Card>

          <Card className="settings-card">
            <div className="card-head">
              <div>
                <Micro>Estrategia base</Micro>
                <h2>Parámetros de la Martingala</h2>
              </div>
              {dirty ? <span className="dirty-chip">Sin guardar</span> : null}
            </div>

            <div className="grid-2">
              <Field label="Monto semilla" hint="Primera operación de cada ronda.">
                <MoneyInput cents={draft.baseStakeCents} onChange={(cents) => patch({ baseStakeCents: cents })} currency={currency} />
              </Field>
              <Field label="Comisión del banco">
                <PercentInput value={draft.commissionPct} onChange={(value) => patch({ commissionPct: value ?? 0 })} />
              </Field>
            </div>

            <div className="grid-2">
              <Field label="Pago por acierto" hint="100% = ganas igual que arriesgas.">
                <PercentInput value={draft.payoutPct} onChange={(value) => patch({ payoutPct: value ?? 0 })} />
              </Field>
              <Field label="La comisión se cobra sobre">
                <Segmented
                  value={draft.commissionOn}
                  onChange={(value) => patch({ commissionOn: value })}
                  options={[
                    { value: 'profit', label: 'Ganancia' },
                    { value: 'stake', label: 'Monto' },
                  ]}
                />
              </Field>
            </div>

            <Field label="Estrategia">
              <Segmented
                value={draft.mode}
                onChange={(value) => patch({ mode: value })}
                options={[
                  { value: 'profit', label: 'Recuperar + ganar', icon: 'trendUp' },
                  { value: 'recovery', label: 'Solo recuperar', icon: 'shield' },
                ]}
              />
            </Field>

            {draft.mode === 'profit' ? (
              <Field label="Meta al ganar" hint="Múltiplos de la semilla.">
                <Chips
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

            <Field label={`Tope de pasos: ${config.maxSteps}`} hint="Puedes subirlo cuando quieras, incluso con una ronda abierta.">
              <Range value={config.maxSteps} onChange={(value) => patch({ maxSteps: value })} min={2} max={30} />
            </Field>

            <div className="preview-strip">
              <div>
                <span>Monto inicial</span>
                <strong>{fmtMoney(preview.next?.stakeCents ?? 0, currency)}</strong>
              </div>
              <div>
                <span>Capital para {config.maxSteps} pasos</span>
                <strong>{fmtMoney(preview.totalRequiredCents, currency)}</strong>
              </div>
              <div>
                <span>Tu saldo alcanza</span>
                <strong>{preview.affordableSteps} pasos</strong>
              </div>
            </div>

            <div className="row-actions end">
              {dirty ? (
                <button type="button" className="text-btn" onClick={() => setDraft(toDraft(state.settings))}>
                  Descartar cambios
                </button>
              ) : null}
              <Button loading={busy} onClick={save} disabled={!dirty} icon="check">
                Guardar ajustes
              </Button>
            </div>
          </Card>
        </div>

        <div className="stack-lg">
          <Card className="settings-card">
            <div className="card-head">
              <div>
                <Micro>Presentación</Micro>
                <h2>Moneda</h2>
              </div>
            </div>
            <Field label="Moneda de la cuenta" hint="Solo cambia cómo se muestran los montos.">
              <select
                className="input"
                value={draft.currency}
                onChange={(event) => {
                  patch({ currency: event.target.value });
                }}
              >
                {CURRENCIES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </Field>
            <p className="muted tiny">Si cambias la moneda, guarda los ajustes para aplicarla.</p>
          </Card>

          <Card className="settings-card">
            <div className="card-head">
              <div>
                <Micro>Datos</Micro>
                <h2>Respaldo</h2>
              </div>
            </div>
            <p className="muted small">
              Tu historial vive en una base SQLite dentro de un volumen persistente. Descarga una copia cuando quieras.
            </p>
            <div className="stack">
              <a className="btn btn-ghost btn-md btn-full" href="/api/export.csv" download>
                <Icon name="download" size={17} /> Operaciones en CSV
              </a>
              <a className="btn btn-ghost btn-md btn-full" href="/api/export.json" download>
                <Icon name="download" size={17} /> Respaldo completo JSON
              </a>
            </div>
          </Card>

          <Card className="settings-card">
            <div className="card-head">
              <div>
                <Micro>Seguridad</Micro>
                <h2>Sesión</h2>
              </div>
            </div>
            <p className="muted small">
              La contraseña se define en Dokploy con la variable <code>APP_PASSWORD</code>. Si la cambias allí,
              esta sesión seguirá abierta hasta que cierres sesión.
            </p>
            <Button variant="ghost" icon="logout" loading={busy} onClick={actions.logout}>
              Cerrar sesión
            </Button>
          </Card>

          <Card className="settings-card help-card">
            <Micro>Cómo se calcula</Micro>
            <ol className="help-list">
              <li>La primera operación es la semilla.</li>
              <li>
                Si pierdes, el siguiente monto cubre <b>todo lo perdido</b> más la meta, dividido por lo que
                realmente ganas después de comisión.
              </li>
              <li>
                Con {fmtPct(config.commissionPct)} de comisión, cada unidad que ganas neta vale{' '}
                <b>{fmtMoney(Math.round(100 * (1 - config.commissionPct / 100)), currency)}</b>.
              </li>
              <li>La escalera crece rápido: por eso importan el saldo y el tope de pasos.</li>
            </ol>
            <p className="muted tiny">Versión {state.version} · base local SQLite con respaldo en volumen.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
