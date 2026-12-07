import { useEffect, useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtDay, fmtMoney, fmtMoneySigned, fmtPct, fmtTime } from '../lib/format.js';
import { Icon } from '../components/Icons.jsx';
import {
  Card,
  EmptyState,
  Metric,
  Micro,
  Skeleton,
  StatusPill,
} from '../components/ui.jsx';

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'won', label: 'Ganadas' },
  { id: 'lost', label: 'Perdidas' },
  { id: 'open', label: 'Abiertas' },
];

export function History() {
  const { state } = useApp();
  const currency = state.settings.currency;
  const [rounds, setRounds] = useState(state.recentRounds);
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(() => state.recentRounds[0]?.id ?? null);
  const [loading, setLoading] = useState(true);

  const stats = state.stats;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get('/api/rounds?limit=100')
      .then((response) => {
        if (alive) setRounds(response.rounds);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [stats.operations.total, state.round?.stepIndex, state.settings.balanceCents]);

  const filtered = rounds.filter((round) => {
    if (filter === 'won') return round.status === 'won';
    if (filter === 'lost') return round.status === 'exhausted' || round.status === 'abandoned';
    if (filter === 'open') return round.status === 'open';
    return true;
  });

  const counts = {
    all: rounds.length,
    won: rounds.filter((round) => round.status === 'won').length,
    lost: rounds.filter((round) => round.status === 'exhausted' || round.status === 'abandoned').length,
    open: rounds.filter((round) => round.status === 'open').length,
  };

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <div className="eyebrow"><span className="live-dot" /> Registro</div>
          <h1>Historial</h1>
          <p className="screen-sub">Cada ronda con sus pasos, comisiones y el saldo resultante.</p>
        </div>
        <div className="head-actions">
          <a className="btn btn-ghost btn-sm" href="/api/export.csv" download>
            <Icon name="download" size={15} /> CSV
          </a>
          <a className="btn btn-ghost btn-sm" href="/api/export.json" download>
            <Icon name="download" size={15} /> Respaldo
          </a>
        </div>
      </header>

      <div className="kpi-grid">
        <Card className="kpi">
          <Metric
            label="Neto histórico"
            value={fmtMoneySigned(stats.netCents, currency)}
            tone={stats.netCents < 0 ? 'loss' : 'win'}
            hint={`${fmtMoney(stats.operations.netCents, currency)} solo operaciones`}
          />
        </Card>
        <Card className="kpi">
          <Metric
            label="Rondas cerradas"
            value={stats.rounds.closed}
            hint={`${stats.rounds.won} ganadas · ${stats.rounds.lost} perdidas`}
          />
        </Card>
        <Card className="kpi">
          <Metric
            label="Tasa de cierre"
            value={stats.rounds.closed ? fmtPct(stats.rounds.winRate * 100) : '—'}
            hint={stats.rounds.closed ? 'rondas ganadas' : 'sin rondas cerradas'}
          />
        </Card>
        <Card className="kpi">
          <Metric
            label="Pasos promedio"
            value={stats.rounds.won ? stats.rounds.avgStepsWon.toFixed(1).replace('.', ',') : '—'}
            hint="hasta cerrar ganando"
          />
        </Card>
        <Card className="kpi">
          <Metric
            label="Comisión pagada"
            value={fmtMoney(stats.operations.commissionCents, currency)}
            hint={`${stats.operations.total} operaciones`}
          />
        </Card>
      </div>

      <div className="filter-row">
        <div className="filters">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`filter ${filter === item.id ? 'is-active' : ''}`}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span>{counts[item.id]}</span>
            </button>
          ))}
        </div>
        <span className="muted small">
          {rounds.length === 1 ? '1 ronda cargada' : `${rounds.length} rondas cargadas`}
        </span>
      </div>

      {loading && rounds.length === 0 ? (
        <Card><Skeleton lines={4} /></Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState icon="history" title="Todavía no hay rondas aquí">
            Registra tu primera operación desde la pantalla Operar y aparecerá en este historial.
          </EmptyState>
        </Card>
      ) : (
        <div className="rounds">
          {filtered.map((round) => {
            const open = expanded === round.id;
            const operations = round.operations || [];
            return (
              <article key={round.id} className={`round-card ${open ? 'is-open' : ''}`}>
                <button
                  type="button"
                  className="round-head"
                  onClick={() => setExpanded(open ? null : round.id)}
                  aria-expanded={open}
                >
                  <span className="round-id">#{round.id}</span>
                  <span className="round-main">
                    <strong>{fmtDay(round.startedAt)} · {fmtTime(round.startedAt)}</strong>
                    <span>{operations.length} operaciones · {round.mode === 'recovery' ? 'recuperar' : 'ganar'}</span>
                  </span>
                  <StatusPill status={round.status} />
                  <span className={`round-net ${round.netCents < 0 ? 'neg' : round.netCents > 0 ? 'pos' : 'muted'}`}>
                    {fmtMoneySigned(round.netCents, currency)}
                  </span>
                  <Icon name="chevronDown" size={16} className={`round-chevron ${open ? 'is-open' : ''}`} />
                </button>

                {open ? (
                  <div className="round-body">
                    {operations.length === 0 ? (
                      <p className="muted small">Esta ronda no tiene operaciones registradas.</p>
                    ) : (
                      <>
                        <div className="table-wrap ops-table-wrap">
                          <table className="ops-table">
                            <thead>
                              <tr>
                                <th>Paso</th>
                                <th>Resultado</th>
                                <th className="num">Monto</th>
                                <th className="num">Comisión</th>
                                <th className="num">Neto</th>
                                <th className="num">Saldo después</th>
                                <th>Hora</th>
                              </tr>
                            </thead>
                            <tbody>
                              {operations.map((operation) => (
                                <tr key={operation.id}>
                                  <td><span className="step-badge">{operation.step}</span></td>
                                  <td>
                                    <span className={`result-tag ${operation.result === 'win' ? 'is-win' : 'is-loss'}`}>
                                      {operation.result === 'win' ? 'Ganó' : 'Perdió'}
                                    </span>
                                  </td>
                                  <td className="num strong">{fmtMoney(operation.stakeCents, currency)}</td>
                                  <td className="num muted">{fmtMoney(operation.commissionCents, currency)}</td>
                                  <td className={`num ${operation.netCents < 0 ? 'neg' : 'pos'}`}>
                                    {fmtMoneySigned(operation.netCents, currency)}
                                  </td>
                                  <td className="num">{fmtMoney(operation.balanceAfterCents, currency)}</td>
                                  <td className="muted small">{fmtTime(operation.createdAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <ul className="op-list">
                          {operations.map((operation) => (
                            <li key={operation.id} className="op-item">
                              <span className="op-step">{operation.step}</span>
                              <div className="op-body">
                                <span className={`result-tag ${operation.result === 'win' ? 'is-win' : 'is-loss'}`}>
                                  {operation.result === 'win' ? 'Ganó' : 'Perdió'}
                                </span>
                                <span className="op-money">
                                  {fmtMoney(operation.stakeCents, currency)} · comisión {fmtMoney(operation.commissionCents, currency)}
                                </span>
                              </div>
                              <div className="op-end">
                                <strong className={operation.netCents < 0 ? 'neg' : 'pos'}>
                                  {fmtMoneySigned(operation.netCents, currency)}
                                </strong>
                                <span>saldo {fmtMoney(operation.balanceAfterCents, currency)}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}

                    <div className="round-summary">
                      <div><span>Inicio</span><strong>{fmtMoney(round.balanceStartCents, currency)}</strong></div>
                      <div><span>Fin</span><strong>{fmtMoney(round.balanceEndCents ?? round.balanceStartCents, currency)}</strong></div>
                      <div><span>Arriesgado</span><strong>{fmtMoney(round.stakedCents, currency)}</strong></div>
                      <div><span>Objetivo</span><strong>{round.mode === 'recovery' ? 'Cero' : `+${fmtMoney(Math.round(round.baseStakeCents * round.targetMultiplier), currency)}`}</strong></div>
                      <div><span>Cerrada</span><strong>{round.closedAt ? fmtDate(round.closedAt) : '—'}</strong></div>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <Card className="history-note">
        <Micro>Sobre el registro</Micro>
        <p>
          Cada ronda guarda el modo, la comisión y el pago del broker vigentes al momento de operar.
          Si cambias la comisión mañana, el historial de ayer no se altera.
        </p>
      </Card>
    </div>
  );
}
