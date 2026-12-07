import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './lib/api.js';
import { AppContext } from './lib/app-context.js';
import { fmtMoneySigned } from './lib/format.js';
import { Icon, Logo } from './components/Icons.jsx';
import { Money, Spinner, Toast } from './components/ui.jsx';
import { Login } from './screens/Login.jsx';
import { Setup } from './screens/Setup.jsx';
import { Operate } from './screens/Operate.jsx';
import { Calculator } from './screens/Calculator.jsx';
import { History } from './screens/History.jsx';
import { Settings } from './screens/Settings.jsx';

const TABS = [
  { id: 'operar', label: 'Operar', icon: 'target' },
  { id: 'calculadora', label: 'Calculadora', icon: 'calculator' },
  { id: 'historial', label: 'Historial', icon: 'history' },
  { id: 'ajustes', label: 'Ajustes', icon: 'sliders' },
];

const readTab = () => {
  const raw = window.location.hash.replace(/^#\/?/, '');
  return TABS.some((tab) => tab.id === raw) ? raw : 'operar';
};

export function App() {
  const [phase, setPhase] = useState('loading');
  const [state, setState] = useState(null);
  const [tab, setTab] = useState(readTab);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [offlineMessage, setOfflineMessage] = useState('');
  const toastTimer = useRef(0);
  const inFlight = useRef(false);

  const showToast = useCallback((next) => {
    window.clearTimeout(toastTimer.current);
    setToast(next);
    const duration = next.duration ?? (next.action ? 9000 : 5200);
    toastTimer.current = window.setTimeout(() => setToast(null), duration);
  }, []);

  const closeToast = useCallback(() => {
    window.clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api.get('/api/state');
      setState(data);
      setPhase(data.needsSetup ? 'setup' : 'ready');
    } catch (error) {
      if (error.status === 401) {
        setState(null);
        setPhase('login');
      } else {
        setOfflineMessage(error.message || 'No se pudo cargar tu cuenta');
        setPhase('offline');
      }
    }
  }, []);

  const boot = useCallback(async () => {
    try {
      const session = await api.get('/api/session');
      if (!session.authed) {
        setPhase('login');
        return;
      }
      await load();
    } catch (error) {
      setOfflineMessage(error.message || 'No se pudo cargar tu cuenta');
      setPhase('offline');
    }
  }, [load]);

  useEffect(() => {
    boot();
  }, [boot]);

  useEffect(() => {
    const onHash = () => setTab(readTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (phase === 'ready') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [phase]);

  const go = useCallback((next) => {
    setTab(next);
    if (window.location.hash !== `#/${next}`) {
      window.history.replaceState(null, '', `#/${next}`);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const act = useCallback(async (fn) => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    try {
      return await fn();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const actions = useMemo(
    () => ({
      login: (password) =>
        act(async () => {
          await api.post('/api/login', { password });
          await load();
        }),
      logout: () =>
        act(async () => {
          await api.post('/api/logout');
          setState(null);
          setPhase('login');
          closeToast();
        }),
      setup: (payload) =>
        act(async () => {
          await api.post('/api/setup', payload);
          await load();
        }),
      record: (result, options = {}) =>
        act(async () => {
          const response = await api.post('/api/operations', { result, ...options });
          await load();
          return response;
        }),
      undo: () =>
        act(async () => {
          const response = await api.del('/api/operations/last');
          await load();
          return response;
        }),
      closeRound: (reason = 'manual') =>
        act(async () => {
          const response = await api.post('/api/rounds/close', { reason });
          await load();
          return response;
        }),
      saveSettings: (patch) =>
        act(async () => {
          const response = await api.patch('/api/settings', patch);
          await load();
          return response;
        }),
      adjustBalance: (payload) =>
        act(async () => {
          const response = await api.post('/api/balance', payload);
          await load();
          return response;
        }),
    }),
    [act, load, closeToast],
  );

  const context = useMemo(
    () => ({ state, actions, busy, toast: showToast, closeToast, tab, go }),
    [state, actions, busy, showToast, closeToast, tab, go],
  );

  if (phase === 'loading') {
    return (
      <div className="boot">
        <span className="boot-mark"><Logo size={34} /></span>
        <Spinner size={22} />
      </div>
    );
  }

  if (phase === 'login') {
    return (
      <AppContext.Provider value={context}>
        <Login />
      </AppContext.Provider>
    );
  }

  if (phase === 'setup') {
    return (
      <AppContext.Provider value={context}>
        <Setup />
      </AppContext.Provider>
    );
  }

  if (phase === 'offline') {
    return (
      <div className="boot boot-offline">
        <Icon name="alert" size={28} />
        <h1>No pudimos cargar tu cuenta</h1>
        <p>{offlineMessage}</p>
        <button type="button" className="btn btn-primary btn-md" onClick={() => { setPhase('loading'); load(); }}>
          Reintentar
        </button>
      </div>
    );
  }

  const screen = {
    operar: <Operate />,
    calculadora: <Calculator />,
    historial: <History />,
    ajustes: <Settings />,
  }[tab];

  const balance = state.settings.balanceCents;
  const net = state.stats.netCents;
  const currency = state.settings.currency;
  const openRound = Boolean(state.round);

  return (
    <AppContext.Provider value={context}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark"><Logo size={26} /></span>
            <div className="brand-text">
              <strong>Martingala</strong>
              <span>Trading Capital</span>
            </div>
          </div>

          <nav className="nav" aria-label="Navegación principal">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => go(item.id)}
                aria-current={tab === item.id ? 'page' : undefined}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
                {item.id === 'operar' && openRound ? <i className="nav-live" aria-label="Ronda en curso" /> : null}
              </button>
            ))}
          </nav>

          <div className="sidebar-foot">
            <div className="side-balance">
              <span className="micro">Saldo disponible</span>
              <strong><Money cents={balance} currency={currency} /></strong>
              <span className={`side-delta ${net < 0 ? 'is-neg' : net > 0 ? 'is-pos' : ''}`}>
                {fmtMoneySigned(net, currency)} histórico
              </span>
            </div>
            <button type="button" className="side-logout" onClick={actions.logout} disabled={busy}>
              <Icon name="logout" size={16} />
              Cerrar sesión
            </button>
          </div>
        </aside>

        <div className="main">
          <header className="mobile-bar">
            <div className="mobile-brand">
              <Logo size={20} />
              <span>Martingala</span>
            </div>
            <div className="mobile-balance">
              <span className="micro">Saldo</span>
              <strong><Money cents={balance} currency={currency} /></strong>
            </div>
          </header>

          <main className="content" id="contenido">
            {screen}
          </main>

          <nav className="bottom-nav" aria-label="Navegación">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`bottom-item ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => go(item.id)}
                aria-current={tab === item.id ? 'page' : undefined}
              >
                <span className="bottom-icon">
                  <Icon name={item.icon} size={20} />
                  {item.id === 'operar' && openRound ? <i className="nav-live" /> : null}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>

      <Toast toast={toast} onClose={closeToast} />
    </AppContext.Provider>
  );
}
