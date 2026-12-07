import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icons.jsx';
import { useAnimatedCents } from '../lib/hooks.js';
import {
  centsToInput,
  fmtMoney,
  percentToInput,
  parseMoneyToCents,
  parsePercent,
} from '../lib/format.js';

export function Card({ className = '', children, as: Tag = 'section', ...rest }) {
  return (
    <Tag className={`card ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

export function Micro({ children, className = '', as: Tag = 'div' }) {
  return <Tag className={`micro ${className}`}>{children}</Tag>;
}

export function Money({ cents, currency = 'USD', signed = false, className = '', animate = true }) {
  const animated = useAnimatedCents(cents);
  const value = animate ? animated : cents;
  const text = signed
    ? `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmtMoney(Math.abs(value), currency)}`
    : fmtMoney(value, currency);
  return <span className={`money ${className}`}>{text}</span>;
}

export function Button({
  variant = 'primary',
  size = 'md',
  full = false,
  loading = false,
  icon,
  iconRight,
  children,
  className = '',
  type = 'button',
  ...rest
}) {
  return (
    <button
      type={type}
      className={`btn btn-${variant} btn-${size} ${full ? 'btn-full' : ''} ${className}`}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 18} /> : null}
      <span>{children}</span>
      {iconRight && !loading ? <Icon name={iconRight} size={size === 'sm' ? 15 : 18} /> : null}
    </button>
  );
}

export function IconButton({ name, label, className = '', ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon name={name} size={18} />
    </button>
  );
}

export function Segmented({ options, value, onChange, ariaLabel, size = 'md', className = '' }) {
  return (
    <div className={`segmented segmented-${size} ${className}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            className={`segmented-item ${active ? 'is-active' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.icon ? <Icon name={option.icon} size={15} /> : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor, aside }) {
  return (
    <div className="field">
      {label ? (
        <div className="field-head">
          <label className="field-label" htmlFor={htmlFor}>{label}</label>
          {aside}
        </div>
      ) : null}
      {children}
      {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function MoneyInput({
  cents,
  onChange,
  id,
  placeholder = '0,00',
  autoFocus,
  disabled,
  currency = 'USD',
  symbol,
  className = '',
}) {
  const [text, setText] = useState(() => centsToInput(cents));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(centsToInput(cents));
  }, [cents]);

  return (
    <div className={`money-input ${disabled ? 'is-disabled' : ''} ${className}`}>
      <span className="money-prefix">{symbol || (currency === 'USD' ? '$' : currency)}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck="false"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        onFocus={(event) => {
          focused.current = true;
          event.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          setText(centsToInput(cents));
        }}
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          onChange(raw.trim() === '' ? null : parseMoneyToCents(raw));
        }}
      />
    </div>
  );
}

export function PercentInput({ value, onChange, id, disabled, className = '' }) {
  const [text, setText] = useState(() => percentToInput(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(percentToInput(value));
  }, [value]);

  return (
    <div className={`money-input percent-input ${disabled ? 'is-disabled' : ''} ${className}`}>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        placeholder="0"
        disabled={disabled}
        onFocus={(event) => {
          focused.current = true;
          event.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          setText(percentToInput(value));
        }}
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          onChange(raw.trim() === '' ? null : parsePercent(raw));
        }}
      />
      <span className="money-suffix">%</span>
    </div>
  );
}

export function Stepper({ value, onChange, min = 1, max = 30, suffix = '', id }) {
  const clamp = (n) => Math.min(max, Math.max(min, n));
  return (
    <div className="stepper" id={id}>
      <button type="button" onClick={() => onChange(clamp(value - 1))} disabled={value <= min} aria-label="Disminuir">
        <Icon name="minus" size={16} />
      </button>
      <div className="stepper-value">
        <strong>{value}</strong>
        {suffix ? <span>{suffix}</span> : null}
      </div>
      <button type="button" onClick={() => onChange(clamp(value + 1))} disabled={value >= max} aria-label="Aumentar">
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

export function Chips({ options, value, onChange, ariaLabel }) {
  return (
    <div className="chips" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          className={`chip ${Number(option.value) === Number(value) ? 'is-active' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Range({ value, onChange, min, max, step = 1, id }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      id={id}
      type="range"
      className="range"
      min={min}
      max={max}
      step={step}
      value={value}
      style={{ '--pct': `${pct}%` }}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="modal-layer" role="presentation">
      <div className="modal-scrim" onClick={onClose} />
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            {title ? <h2 className="modal-title">{title}</h2> : null}
            {subtitle ? <p className="modal-subtitle">{subtitle}</p> : null}
          </div>
          <IconButton name="x" label="Cerrar" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function Spinner({ size = 18 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Toast({ toast, onClose }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.tone || 'neutral'}`} role="status" aria-live="polite">
      <span className="toast-icon">
        <Icon name={toast.tone === 'win' ? 'check' : toast.tone === 'warn' ? 'alert' : toast.tone === 'error' ? 'x' : 'info'} size={17} />
      </span>
      <div className="toast-text">
        {toast.title ? <strong>{toast.title}</strong> : null}
        {toast.text ? <span>{toast.text}</span> : null}
      </div>
      {toast.action ? (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.action.onClick?.();
            onClose?.();
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <button type="button" className="toast-close" onClick={onClose} aria-label="Cerrar aviso">
        <Icon name="x" size={15} />
      </button>
    </div>
  );
}

export function StatusPill({ status }) {
  const label = { open: 'Abierta', won: 'Ganada', exhausted: 'Sin pasos', abandoned: 'Cerrada' }[status] || status;
  return <span className={`pill pill-${status}`}>{label}</span>;
}

export function EmptyState({ icon = 'layers', title, children, action }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Sparkline({ points = [], height = 64, currency = 'USD', tone = 'auto' }) {
  const gradientId = useId().replace(/:/g, '');
  if (!points || points.length < 2) {
    return (
      <div className="spark-empty" style={{ height }}>
        <span>Aún no hay suficientes rondas para graficar</span>
      </div>
    );
  }
  const width = 320;
  const values = points.map((point) => point.cents);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (points.length - 1);
  const coords = values.map((value, index) => {
    const x = index * step;
    const y = height - 6 - ((value - min) / span) * (height - 14);
    return [x, y];
  });
  const line = coords.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const positive = values[values.length - 1] >= values[0];
  const color = tone === 'auto' ? (positive ? 'var(--win)' : 'var(--loss)') : tone;
  const last = coords[coords.length - 1];

  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" height={height} role="img" aria-label="Evolución del saldo">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="3" fill={color} />
    </svg>
  );
}

export function Dots({ total, done, current = done + 1 }) {
  if (total > 14) {
    return (
      <div className="dots-bar" role="img" aria-label={`${done} de ${total} pasos usados`}>
        <span style={{ width: `${(done / total) * 100}%` }} />
      </div>
    );
  }
  return (
    <div className="dots" role="img" aria-label={`${done} de ${total} pasos usados`}>
      {Array.from({ length: total }, (_, index) => {
        const state = index < done ? 'done' : index === done ? 'current' : 'idle';
        return <span key={index} className={`dot dot-${state}`} />;
      })}
    </div>
  );
}

export function Metric({ label, value, hint, tone = 'default', className = '' }) {
  return (
    <div className={`metric metric-${tone} ${className}`}>
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}</strong>
      {hint ? <span className="metric-hint">{hint}</span> : null}
    </div>
  );
}

export function Skeleton({ lines = 3, className = '' }) {
  return (
    <div className={`skeleton ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} style={{ width: `${100 - index * 12}%` }} />
      ))}
    </div>
  );
}
