
'use client';

import { useEffect, useState, useCallback } from 'react';
import { api } from '@/lib/api';

export const Card = ({ title, action, children, className = '' }) => (
  <section className={`rounded-xl border border-stone-200 bg-white p-5 ${className}`}>
    {(title || action) && (
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-stone-900">{title}</h2>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const Stat = ({ label, value, hint }) => (
  <div className="rounded-xl border border-stone-200 bg-white p-4">
    <div className="text-sm text-stone-500">{label}</div>
    <div className="mt-1 text-2xl font-semibold text-stone-900">{value}</div>
    {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
  </div>
);

export const Btn = ({ kind = 'primary', className = '', ...p }) => (
  <button
    {...p}
    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${
      kind === 'primary'
        ? 'bg-brand-700 text-white hover:bg-brand-800'
        : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
    } ${className}`}
  />
);

const COLORS = {
  converted: 'bg-green-100 text-green-800',
  payment_pending: 'bg-emerald-100 text-emerald-800',
  interested: 'bg-sky-100 text-sky-800',
  undecided: 'bg-amber-100 text-amber-800',
  qualified: 'bg-indigo-100 text-indigo-800',
  engaged: 'bg-stone-200 text-stone-700',
  new: 'bg-stone-100 text-stone-600',
  escalated: 'bg-red-100 text-red-800',
  lost: 'bg-stone-200 text-stone-600',
  opted_out: 'bg-rose-100 text-rose-800'
};

export const Badge = ({ status, children }) => (
  <span
    className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
      COLORS[status] || 'bg-stone-100 text-stone-700'
    }`}
  >
    {children || (status ? String(status).replaceAll('_', ' ') : 'Unknown')}
  </span>
);

export const Sev = ({ s }) => {
  const c = {
    high: 'bg-red-100 text-red-800',
    warn: 'bg-amber-100 text-amber-800',
    info: 'bg-sky-100 text-sky-800',
    good: 'bg-green-100 text-green-800'
  }[s] || 'bg-stone-100 text-stone-700';

  return (
    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${c}`}>
      {s || 'info'}
    </span>
  );
};

export const Bar = ({ pct, color = 'bg-brand-600' }) => (
  <div className="h-2 w-full rounded bg-stone-100">
    <div
      className={`h-2 rounded ${color}`}
      style={{ width: `${Math.max(2, Math.min(100, Number(pct) || 0))}%` }}
    />
  </div>
);

export const Err = ({ e }) =>
  e ? (
    <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
      {e}
    </div>
  ) : null;

export function useConfig() {
  const [cfg, setCfg] = useState(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api('/api/config');
      setCfg(data);
      setErr('');
      return data;
    } catch (e) {
      setErr(e.message);
      throw e;
    }
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  return { cfg, err, reload: load };
}
