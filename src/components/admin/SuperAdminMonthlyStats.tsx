'use client';
/**
 * SuperAdminMonthlyStats — filtre période + tuiles + tableau mensuel.
 * Inspiré du panel de la capture d'écran.
 * Props : allUsers (données brutes Firestore), allCours (videoRooms), allSessions.
 */
import { useMemo, useState } from 'react';

interface RawUser {
  role?: string;
  roles?: string[];
  createdAt?: { toDate?: () => Date } | string | null;
  platform?: string;
  subscriptionEnd?: { toDate?: () => Date } | string | null;
}

interface RawCours {
  startedAt?: { toDate?: () => Date } | string | null;
}

interface RawSession {
  createdAt?: { toDate?: () => Date } | string | null;
}

interface Props {
  allUsers: RawUser[];
  allCours?: RawCours[];
  allSessions?: RawSession[];
}

type Period = 'today' | 'week' | 'month' | 'total';

const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: "Aujourd'hui" },
  { id: 'week',  label: '7 jours' },
  { id: 'month', label: 'Ce mois' },
  { id: 'total', label: 'Total' },
];

const MONTHS_FR = ['Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin',
                   'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];

function toDate(ts: RawUser['createdAt']): Date | null {
  if (!ts) return null;
  if (typeof ts === 'object' && 'toDate' in ts && typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts === 'string') return new Date(ts);
  return null;
}

function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function startOf(daysAgo = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(0, 0, 0, 0);
  return d;
}

interface MonthRow {
  comptes: number;
  actifs: number;
  cours: number;
  abonn: number;
  comm: number;
  err: number;
}

function emptyRow(): MonthRow { return { comptes: 0, actifs: 0, cours: 0, abonn: 0, comm: 0, err: 0 }; }

export default function SuperAdminMonthlyStats({ allUsers, allCours = [], allSessions = [] }: Props) {
  const [period, setPeriod] = useState<Period>('total');

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth(); // 0-based

  // ── Pré-calcul ─────────────────────────────────────────────────────────
  const { tiles, monthlyRows, totals } = useMemo(() => {
    const t0 = startOf(0);
    const t7 = startOf(7);
    const t30 = startOf(30);
    const tMonth = new Date(curYear, curMonth, 1);

    // Comptes par date
    const countIn = (from: Date) => allUsers.filter(u => { const d = toDate(u.createdAt); return d && d >= from; }).length;

    // Abonnements actifs
    const abonnes = allUsers.filter(u => {
      if (!u.subscriptionEnd) return false;
      const end = typeof u.subscriptionEnd === 'object' && 'toDate' in u.subscriptionEnd && u.subscriptionEnd.toDate
        ? u.subscriptionEnd.toDate()
        : new Date(u.subscriptionEnd as string);
      return end > now;
    }).length;

    // Android / iOS
    const android = allUsers.filter(u => u.platform === 'android').length;
    const ios = allUsers.filter(u => u.platform === 'ios').length;

    // Cours par période
    const coursIn = (from: Date) => allCours.filter(c => { const d = toDate(c.startedAt as RawUser['createdAt']); return d && d >= from; }).length;

    // Sessions actifs
    const sessIn = (from: Date) => allSessions.filter(s => { const d = toDate(s.createdAt as RawUser['createdAt']); return d && d >= from; }).length;

    const tiles = {
      today: { comptes: countIn(t0), cours: coursIn(t0), actifs: sessIn(t0), abonn: abonnes },
      week:  { comptes: countIn(t7), cours: coursIn(t7), actifs: sessIn(t7), abonn: abonnes },
      month: { comptes: countIn(tMonth), cours: coursIn(tMonth), actifs: sessIn(tMonth), abonn: abonnes },
      total: { comptes: allUsers.length, cours: allCours.length, actifs: null, abonn: abonnes },
    };

    // ── Tableau mensuel ──
    const monthlyMap: Record<string, MonthRow> = {};

    allUsers.forEach(u => {
      const d = toDate(u.createdAt);
      if (!d) return;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!monthlyMap[key]) monthlyMap[key] = emptyRow();
      monthlyMap[key].comptes++;
    });

    allSessions.forEach(s => {
      const d = toDate(s.createdAt as RawUser['createdAt']);
      if (!d) return;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!monthlyMap[key]) monthlyMap[key] = emptyRow();
      monthlyMap[key].actifs++;
    });

    allCours.forEach(c => {
      const d = toDate(c.startedAt as RawUser['createdAt']);
      if (!d) return;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!monthlyMap[key]) monthlyMap[key] = emptyRow();
      monthlyMap[key].cours++;
    });

    const monthlyRows = Array.from({ length: 12 }, (_, i) => ({
      label: MONTHS_FR[i],
      row: monthlyMap[`${curYear}-${i}`] || emptyRow(),
      current: i === curMonth,
    }));

    const todayRow: MonthRow = { ...emptyRow(), comptes: countIn(t0), actifs: sessIn(t0), cours: coursIn(t0) };
    const weekRow:  MonthRow = { ...emptyRow(), comptes: countIn(t7), actifs: sessIn(t7), cours: coursIn(t7) };
    const totalRow: MonthRow = { ...emptyRow(), comptes: allUsers.length, cours: allCours.length, abonn: abonnes };

    const totals = { totalRow, todayRow, weekRow };

    return { tiles, monthlyRows, totals };
  }, [allUsers, allCours, allSessions]); // eslint-disable-line react-hooks/exhaustive-deps

  const tile = tiles[period];

  // ── Rendu ──────────────────────────────────────────────────────────────
  return (
    <div className="mb-8">
      {/* ── En-tête + filtre période ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-black text-gray-800">📊 Statistiques utilisateurs</h2>
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 self-start sm:self-auto">
          {PERIODS.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                period === p.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Tuiles ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <Tile label="nouveaux comptes" value={fmt(tile.comptes)} color="#2563eb" bg="#eff6ff" />
        <Tile label="cours vidéo"      value={fmt(tile.cours)}   color="#16a34a" bg="#f0fdf4" />
        <Tile label="abonnements actifs" value={fmt(tile.abonn)} color="#d97706" bg="#fffbeb" />
        <Tile label="sessions actives"  value={tile.actifs !== null ? fmt(tile.actifs) : '—'} color="#7c3aed" bg="#f5f3ff" />
      </div>

      {/* ── Tableau mensuel ── */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="bg-red-800 text-white">
                <th className="text-left px-4 py-3 font-bold text-xs uppercase tracking-wide w-28">Période</th>
                {['Comptes', 'Actifs', 'Cours', 'Abonn.', 'Comm.', 'Err.'].map(c => (
                  <th key={c} className="text-center px-3 py-3 font-bold text-xs uppercase tracking-wide">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <TRow label="Aujourd'hui"   row={totals.todayRow} />
              <TRow label="7 derniers j." row={totals.weekRow}  highlight />
              {monthlyRows.map(({ label, row, current }) => (
                <TRow key={label} label={label} row={row} current={current} />
              ))}
              <TRow label="Total" row={totals.totalRow} highlight />
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Sous-composants ──────────────────────────────────────────────────────────

function Tile({ label, value, color, bg }: { label: string; value: string; color: string; bg: string }) {
  return (
    <div style={{ background: bg, border: `1px solid ${color}20` }} className="rounded-2xl p-5 text-center">
      <div style={{ color }} className="text-2xl font-black">{value}</div>
      <div className="text-xs text-gray-500 mt-1 font-medium">{label}</div>
    </div>
  );
}

function TRow({ label, row, highlight, current }: { label: string; row: MonthRow; highlight?: boolean; current?: boolean }) {
  const bg = current ? 'bg-amber-50 border-l-4 border-l-amber-400' : highlight ? 'bg-gray-50' : '';
  const lbl = current ? 'font-black text-amber-700' : highlight ? 'font-bold text-gray-700' : 'text-gray-600';

  function valCls(key: keyof MonthRow, v: number) {
    if (v === 0) return 'text-gray-300';
    if (key === 'err')     return 'text-red-600 font-bold';
    if (key === 'cours')   return 'text-orange-600 font-bold';
    if (key === 'actifs')  return 'text-green-600 font-bold';
    if (key === 'comptes') return 'text-blue-600 font-bold';
    if (key === 'abonn')   return 'text-amber-600 font-bold';
    return 'text-gray-500';
  }

  const vals: (keyof MonthRow)[] = ['comptes', 'actifs', 'cours', 'abonn', 'comm', 'err'];

  return (
    <tr className={`border-b border-gray-50 ${bg}`}>
      <td className={`px-4 py-2.5 text-sm ${lbl} truncate max-w-[112px]`}>{label}</td>
      {vals.map(k => (
        <td key={k} className={`px-3 py-2.5 text-center text-sm ${valCls(k, row[k])}`}>
          {row[k] === 0 ? '0' : fmt(row[k])}
        </td>
      ))}
    </tr>
  );
}
