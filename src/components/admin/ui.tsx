'use client';
/** Petits composants d'interface partagés par les pages Admin / Professeur. */
import { ReactNode, useEffect } from 'react';
import type { Ecole } from '@/lib/adminSchool';

export function PageHeader({ title, subtitle, icon, children, color = 'from-green-800 to-green-700' }: {
  title: string; subtitle?: string; icon?: string; children?: ReactNode; color?: string;
}) {
  return (
    <div className={`bg-gradient-to-r ${color} text-white px-6 md:px-8 pt-16 md:pt-8 pb-6`}>
      <div className="max-w-6xl mx-auto flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black">{icon} {title}</h1>
          {subtitle && <p className="text-white/70 text-sm mt-1">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}

export function EcolePicker({ ecoles, ecole, onChange }: { ecoles: Ecole[]; ecole: Ecole | null; onChange: (id: string) => void }) {
  if (ecoles.length <= 1) return ecole ? <span className="bg-white/15 rounded-lg px-3 py-2 text-sm font-semibold">🏫 {ecole.nom || 'Mon école'}</span> : null;
  return (
    <select value={ecole?.id || ''} onChange={e => onChange(e.target.value)}
      className="bg-white/15 text-white rounded-lg px-3 py-2 text-sm font-semibold outline-none [&>option]:text-gray-900">
      {ecoles.map(e => <option key={e.id} value={e.id}>🏫 {e.nom || e.id}</option>)}
    </select>
  );
}

export function Btn({ children, onClick, variant = 'primary', disabled, type = 'button', small }: {
  children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'light' | 'ghost';
  disabled?: boolean; type?: 'button' | 'submit'; small?: boolean;
}) {
  const v = {
    primary:   'bg-green-700 hover:bg-green-800 text-white',
    secondary: 'bg-gray-100 hover:bg-gray-200 text-gray-800',
    danger:    'bg-red-600 hover:bg-red-700 text-white',
    light:     'bg-white text-green-800 hover:bg-green-50',
    ghost:     'text-gray-500 hover:bg-gray-100',
  }[variant];
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      className={`${v} ${small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm'} rounded-xl font-bold transition disabled:opacity-50 disabled:cursor-not-allowed`}>
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-xs font-bold text-gray-600 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-green-600 focus:ring-2 focus:ring-green-100 bg-white';

export function Modal({ open, title, onClose, children, footer, wide }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={`relative bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <h2 className="text-lg font-black text-gray-900">{title}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-xl" aria-label="Fermer">✕</button>
        </div>
        <div className="px-6 py-5 overflow-y-auto space-y-4">{children}</div>
        {footer && <div className="px-6 py-4 border-t flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'success' | 'warn' | 'error'; children: ReactNode }) {
  const c = {
    info: 'bg-blue-50 text-blue-800 border-blue-200',
    success: 'bg-green-50 text-green-800 border-green-200',
    warn: 'bg-amber-50 text-amber-900 border-amber-200',
    error: 'bg-red-50 text-red-800 border-red-200',
  }[kind];
  return <div className={`border rounded-xl px-4 py-3 text-sm ${c}`}>{children}</div>;
}

export function Empty({ icon, title, text }: { icon: string; title: string; text?: string }) {
  return (
    <div className="text-center py-16 text-gray-500">
      <div className="text-5xl mb-3">{icon}</div>
      <p className="font-bold text-gray-700">{title}</p>
      {text && <p className="text-sm mt-1">{text}</p>}
    </div>
  );
}

export function Loading() {
  return <div className="text-center py-16 text-gray-400 animate-pulse">Chargement…</div>;
}

export function ReadOnlyBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <Notice kind="warn">🔒 Abonnement de l'école expiré — lecture seule. Renouvelez l'abonnement pour ajouter ou modifier.</Notice>
  );
}

/** Message de confirmation affiché dans une fenêtre (ex. mot de passe temporaire). */
export function ResultBox({ result, onClose }: { result: { title: string; lines: string[] } | null; onClose: () => void }) {
  return (
    <Modal open={!!result} title={result?.title || ''} onClose={onClose} footer={<Btn onClick={onClose}>OK</Btn>}>
      {result?.lines.map((l, i) => <p key={i} className="text-sm text-gray-700 whitespace-pre-wrap select-all">{l}</p>)}
    </Modal>
  );
}
