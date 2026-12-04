'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

interface Absence {
  id: string;
  eleveUid: string;
  eleveNom: string;
  classeNom?: string;
  jour: string;
  date?: string;
  periodeLabel?: string;
  justifiee: boolean;
  motif?: string;
  ecoleId: string;
  createdAt?: Timestamp;
}

interface Eleve { uid: string; name: string; email: string; }
interface Classe { id: string; nom: string; }

function Badge({ ok }: { ok: boolean }) {
  return (
    <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
      ok ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
    }`}>
      {ok ? '✅ Justifiée' : '❌ Non justifiée'}
    </span>
  );
}

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminAbsencesPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [absences, setAbsences] = useState<Absence[]>([]);
  const [eleves, setEleves] = useState<Eleve[]>([]);
  const [classes, setClasses] = useState<Classe[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'toutes' | 'justifiee' | 'non_justifiee'>('toutes');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({
    eleveUid: '', classeId: '', jour: JOURS[new Date().getDay() - 1] || JOURS[0],
    date: new Date().toISOString().slice(0, 10),
    justifiee: false, motif: '',
  });

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [aSnap, uSnap, cSnap] = await Promise.all([
      getDocs(query(collection(db, 'absences'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'classes'), where('ecoleId', '==', ecoleId))),
    ]);
    setAbsences(aSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Absence));
    setEleves(
      uSnap.docs
        .map(d => ({ uid: d.id, ...d.data() }) as Eleve & { role?: string })
        .filter((u: any) => u.role === 'eleve')
    );
    setClasses(cSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Classe));
    setLoading(false);
  }, [ecoleId]);

  useEffect(() => {
    if (!profile) return;
    if (!isAdmin) { router.replace('/dashboard'); return; }
    loadData();
  }, [profile]);

  function openAdd() {
    setForm({
      eleveUid: '', classeId: '', jour: JOURS[new Date().getDay() - 1] || JOURS[0],
      date: new Date().toISOString().slice(0, 10), justifiee: false, motif: '',
    });
    setModal(true);
  }

  async function handleSave() {
    if (!form.eleveUid) { showToast('❌ Choisissez un élève'); return; }
    setSaving(true);
    const eleve = eleves.find(e => e.uid === form.eleveUid);
    const classe = classes.find(c => c.id === form.classeId);
    try {
      await addDoc(collection(db, 'absences'), {
        eleveUid: form.eleveUid,
        eleveNom: eleve?.name ?? '',
        classeId: form.classeId || '',
        classeNom: classe?.nom ?? '',
        jour: form.jour,
        date: form.date,
        justifiee: form.justifiee,
        motif: form.motif.trim(),
        ecoleId,
        createdAt: serverTimestamp(),
      });
      showToast('✅ Absence enregistrée');
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur lors de l\'enregistrement'); }
    setSaving(false);
  }

  async function toggleJustifiee(a: Absence) {
    try {
      await updateDoc(doc(db, 'absences', a.id), { justifiee: !a.justifiee });
      setAbsences(prev => prev.map(x => x.id === a.id ? { ...x, justifiee: !a.justifiee } : x));
      showToast(a.justifiee ? '❌ Marquée non justifiée' : '✅ Marquée justifiée');
    } catch { showToast('❌ Erreur'); }
  }

  async function handleDelete(a: Absence) {
    if (!confirm(`Supprimer l'absence de ${a.eleveNom} ?`)) return;
    try {
      await deleteDoc(doc(db, 'absences', a.id));
      showToast('🗑️ Absence supprimée');
      setAbsences(prev => prev.filter(x => x.id !== a.id));
    } catch { showToast('❌ Erreur'); }
  }

  const filtered = absences
    .filter(a => {
      if (filter === 'justifiee' && !a.justifiee) return false;
      if (filter === 'non_justifiee' && a.justifiee) return false;
      if (search && !a.eleveNom.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

  const stats = {
    total: absences.length,
    justifiees: absences.filter(a => a.justifiee).length,
    nonJustifiees: absences.filter(a => !a.justifiee).length,
  };

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Absences</h1>
          <p className="text-gray-500 text-sm mt-1">{stats.total} absence{stats.total > 1 ? 's' : ''}</p>
        </div>
        <button onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors">
          + Signaler une absence
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        {[
          { label: 'Total', value: stats.total, color: 'bg-gray-50 text-gray-700' },
          { label: 'Justifiées', value: stats.justifiees, color: 'bg-green-50 text-green-700' },
          { label: 'Non justifiées', value: stats.nonJustifiees, color: 'bg-red-50 text-red-600' },
        ].map(s => (
          <div key={s.label} className={`${s.color} rounded-2xl p-4 text-center`}>
            <p className="text-2xl font-black">{s.value}</p>
            <p className="text-xs font-semibold mt-0.5 opacity-70">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-4 flex-wrap">
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
          {(['toutes', 'justifiee', 'non_justifiee'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                filter === f ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}>
              {f === 'toutes' ? 'Toutes' : f === 'justifiee' ? 'Justifiées' : 'Non justifiées'}
            </button>
          ))}
        </div>
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Rechercher un élève…"
          className="bg-white border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
      </div>

      {!ecoleId ? (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-8 text-center">
          <p className="font-semibold text-orange-800">Votre compte n&apos;est pas lié à une école</p>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-gray-400"><div className="text-5xl mb-4 animate-pulse">📋</div><p>Chargement…</p></div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">✅</div>
          <p>{search ? 'Aucun résultat' : 'Aucune absence enregistrée'}</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Élève</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Date / Jour</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Classe</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Statut</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtered.map(a => (
                <tr key={a.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center font-bold text-green-800 text-sm flex-shrink-0">
                        {(a.eleveNom || '?')[0].toUpperCase()}
                      </div>
                      <div>
                        <p className="font-semibold text-gray-900">{a.eleveNom || '—'}</p>
                        {a.motif && <p className="text-xs text-gray-400">{a.motif}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium text-gray-700">{a.date || '—'}</p>
                    <p className="text-xs text-gray-400">{a.jour}</p>
                  </td>
                  <td className="px-4 py-4 text-sm text-gray-600">{a.classeNom || '—'}</td>
                  <td className="px-4 py-4"><Badge ok={a.justifiee} /></td>
                  <td className="px-4 py-4">
                    <div className="flex gap-1.5 justify-end">
                      <button onClick={() => toggleJustifiee(a)}
                        className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-200 transition-colors">
                        {a.justifiee ? 'Annuler' : 'Justifier'}
                      </button>
                      <button onClick={() => handleDelete(a)}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors">
                        🗑️
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="font-black text-lg text-gray-900 mb-5">📋 Signaler une absence</h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Élève *</label>
                <select value={form.eleveUid} onChange={e => setForm(f => ({ ...f, eleveUid: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Choisir un élève —</option>
                  {eleves.map(e => <option key={e.uid} value={e.uid}>{e.name || e.email}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Date</label>
                  <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Jour</label>
                  <select value={form.jour} onChange={e => setForm(f => ({ ...f, jour: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                    {JOURS.map(j => <option key={j}>{j}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Classe</label>
                <select value={form.classeId} onChange={e => setForm(f => ({ ...f, classeId: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Aucune —</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Motif (optionnel)</label>
                <input value={form.motif} onChange={e => setForm(f => ({ ...f, motif: e.target.value }))}
                  placeholder="Maladie, voyage…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
              </div>
              <label className="flex items-center gap-3 cursor-pointer p-3 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors">
                <input type="checkbox" checked={form.justifiee} onChange={e => setForm(f => ({ ...f, justifiee: e.target.checked }))}
                  className="w-4 h-4 accent-green-700" />
                <span className="text-sm font-semibold text-gray-700">Absence justifiée</span>
              </label>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setModal(false)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors disabled:opacity-50">
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast msg={toast} />
    </div>
  );
}
