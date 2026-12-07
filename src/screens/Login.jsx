import { useState } from 'react';
import { useApp } from '../lib/app-context.js';
import { Logo } from '../components/Icons.jsx';
import { Button, Field } from '../components/ui.jsx';

export function Login() {
  const { actions, busy } = useApp();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    if (!password.trim()) {
      setError('Escribe tu contraseña para entrar.');
      return;
    }
    try {
      await actions.login(password);
    } catch (failure) {
      setError(failure.message || 'No se pudo entrar');
      setShake(true);
      window.setTimeout(() => setShake(false), 420);
    }
  }

  return (
    <div className="auth">
      <div className={`auth-card ${shake ? 'is-shaking' : ''}`}>
        <div className="auth-brand">
          <span className="auth-mark"><Logo size={30} /></span>
          <div>
            <h1>Martingala</h1>
            <p>Trading Capital</p>
          </div>
        </div>

        <p className="auth-lead">
          Tu registro de operaciones y tu calculadora de escalera, en un solo lugar.
        </p>

        <form onSubmit={onSubmit} className="auth-form">
          <Field label="Contraseña de acceso" htmlFor="password">
            <input
              id="password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoFocus
              autoComplete="current-password"
            />
          </Field>

          {error ? <p className="form-error" role="alert">{error}</p> : null}

          <Button type="submit" full size="lg" loading={busy}>
            Entrar
          </Button>
        </form>

        <p className="auth-note">
          Acceso privado. La contraseña se configura con la variable <code>APP_PASSWORD</code> en Dokploy.
        </p>
      </div>
    </div>
  );
}
