'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

interface Paiement {
  id: string;
  eleveUid: string;
  eleveNom: string;
  montant: number;
  type: string;  // frais_scolarite, inscription, cantine, autre
  mois?: string;
  annee?: string;
  statut: 'payé' | 'en_attente' | 'partiel';
  note?: string;
  ecoleId: string;
  createdAt?: Timestamp;
}

interface Eleve { uid: string; name: string; email: string; }

const TYPES: Record<string, { label: string; icon: string }> = {
  frais_scolarite: { label: 'Frais de scolarité', icon: '📚' },
  inscription:     { label: 'Inscription', icon: '📝' },
  cantine:         { label: 'Cantine', icon: '🍽️' },
  fournitures:     { label: 'Fournitures', icon: '📦' },
  autre:           { label: 'Autre', icon: '💰' },
};

const STATUTS: Record<string, { label: string; color: string; bg: string }> = {
  'payé':       { label: '✅ Payé',       color: '#16a34a', bg: '#f0fdf4' },
  'en_attente': { label: '⏳ En attente', color: '#d97706', bg: '#fffbeb' },
  'partiel':    { label: '⚠️ Partiel',    color: '#dc2626', bg: '#fef2f2' },
};

const MOIS = ['Septembre', 'Octobre', 'Novembre', 'Décembre', 'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août'];

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminPaiementsPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [paiements, setPaiements] = useState<Paiement[]>([]);
  const [eleves, setEleves] = useState<Eleve[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editItem, setEditItem] = useState<Paiement | null>(null);
  const [filterStatut, setFilterStatut] = useState<string>('tous');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({
    eleveUid: '', montant: '', type: 'frais_scolarite',
    mois: MOIS[0], annee: new Date().getFullYear().toString(),
    statut: 'en_attente' as Paiement['statut'], note: '',
  });

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [pSnap, uSnap] = await Promise.all([
      getDocs(query(collection(db, 'paiements'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
    ]);
    setPaiements(pSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Paiement));
    setEleves(
      uSnap.docs
        .map(d => ({ uid: d.id, ...d.data() }) as Eleve & { role?: string })
        .filter((u: any) => u.role === 'eleve')
    );
    setLoading(false);
  }, [ecoleId]);

  useEffect(() => {
    if (!profile) return;
    if (!isAdmin) { router.replace('/dashboard'); return; }
    loadData();
  }, [profile]);

  function openAdd() {
    setEditItem(null);
    setForm({
      eleveUid: '', montant: '', type: 'frais_scolarite',
      mois: MOIS[0], annee: new Date().getFullYear().toString(),
      statut: 'en_attente', note: '',
    });
    setModal(true);
  }

  function openEdit(p: Paiement) {
    setEditItem(p);
    setForm({
      eleveUid: p.eleveUid, montant: String(p.montant), type: p.type,
      mois: p.mois ?? MOIS[0], annee: p.annee ?? new Date().getFullYear().toString(),
      statut: p.statut, note: p.note ?? '',
    });
    setModal(true);
  }

  async function handleSave() {
    if (!form.eleveUid) { showToast('❌ Choisissez un élève'); return; }
    if (!form.montant || isNaN(Number(form.montant))) { showToast('❌ Montant invalide'); return; }
    setSaving(true);
    const eleve = eleves.find(e => e.uid === form.eleveUid);
    const data = {
      eleveUid: form.eleveUid,
      eleveNom: eleve?.name ?? '',
      montant: Number(form.montant),
      type: form.type,
      mois: form.mois,
      annee: form.annee,
      statut: form.statut,
      note: form.note.trim(),
      updatedAt: serverTimestamp(),
    };
    try {
      if (editItem) {
        await updateDoc(doc(db, 'paiements', editItem.id), data);
        showToast('✅ Paiement modifié');
      } else {
        await addDoc(collection(db, 'paiements'), { ...data, ecoleId, createdAt: serverTimestamp() });
        showToast('✅ Paiement enregistré');
      }
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur lors de l\'enregistrement'); }
    setSaving(false);
  }

  async function handleDelete(p: Paiement) {
    if (!confirm(`Supprimer le paiement de ${p.eleveNom} (${p.montant} FCFA) ?`)) return;
    try {
      await deleteDoc(doc(db, 'paiements', p.id));
      showToast('🗑️ Paiement supprimé');
      setPaiements(prev => prev.filter(x => x.id !== p.id));
    } catch { showToast('❌ Erreur'); }
  }

  async function updateStatut(p: Paiement, statut: Paiement['statut']) {
    try {
      await updateDoc(doc(db, 'paiements', p.id), { statut, updatedAt: serverTimestamp() });
      setPaiements(prev => prev.map(x => x.id === p.id ? { ...x, statut } : x));
      showToast('✅ Statut mis à jour');
    } catch { showToast('❌ Erreur'); }
  }

  const filtered = paiements
    .filter(p => {
      if (filterStatut !== 'tous' && p.statut !== filterStatut) return false;
      if (search && !p.eleveNom.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = a.createdAt instanceof Timestamp ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt instanceof Timestamp ? b.createdAt.toMillis() : 0;
      return tb - ta;
    });

  const totalPaye = paiements.filter(p => p.statut === 'payé').reduce((s, p) => s + p.montant, 0);
  const totalAttente = paiements.filter(p => p.statut !== 'payé').reduce((s, p) => s + p.montant, 0);

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Paiements scolaires</h1>
          <p className="text-gray-500 text-sm mt-1">{paiements.length} paiement{paiements.length > 1 ? 's' : ''}</p>
        </div>
        <button onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors">
          + Enregistrer un paiement
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="bg-green-50 rounded-2xl p-4 text-center">
          <p className="text-xl font-black text-green-700">{totalPaye.toLocaleString('fr-FR')}</p>
          <p className="text-xs font-semibold text-green-600 mt-0.5">FCFA perçus</p>
        </div>
        <div className="bg-orange-50 rounded-2xl p-4 text-center">
          <p className="text-xl font-black text-orange-600">{totalAttente.toLocaleString('fr-FR')}</p>
          <p className="text-xs font-semibold text-orange-500 mt-0.5">FCFA en attente</p>
        </div>
        <div className="bg-gray-50 rounded-2xl p-4 text-center">
          <p className="text-xl font-black text-gray-700">{paiements.length}</p>
          <p className="text-xs font-semibold text-gray-500 mt-0.5">paiements totaux</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-4 flex-wrap">
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
          {[
            { key: 'tous', label: 'Tous' },
            { key: 'payé', label: '✅ Payés' },
            { key: 'en_attente', label: '⏳ En attente' },
            { key: 'partiel', label: '⚠️ Partiels' },
          ].map(f => (
            <button key={f.key} onClick={() => setFilterStatut(f.key)}
              className={`px-3 py-2 rounded-lg text-sm font-semibold transition-all ${
                filterStatut === f.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}>
              {f.label}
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
        <div className="py-20 text-center text-gray-400"><div className="text-5xl mb-4 animate-pulse">💰</div><p>Chargement…</p></div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">💰</div>
          <p>{search ? 'Aucun résultat' : 'Aucun paiement enregistré'}</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Élève</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Type</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Période</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Montant</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Statut</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtered.map(p => {
                const st = STATUTS[p.statut] ?? STATUTS['en_attente'];
                const tp = TYPES[p.type] ?? TYPES['autre'];
                const date = p.createdAt instanceof Timestamp ? p.createdAt.toDate().toLocaleDateString('fr-FR') : '—';
                return (
                  <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center font-bold text-green-800 text-sm flex-shrink-0">
                          {(p.eleveNom || '?')[0].toUpperCase()}
                        </div>
                        <div>
                          <p className="font-semibold text-gray-900">{p.eleveNom || '—'}</p>
                          <p className="text-xs text-gray-400">{date}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-sm">{tp.icon} {tp.label}</span>
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-600">{p.mois} {p.annee}</td>
                    <td className="px-4 py-4 text-right">
                      <span className="font-bold text-gray-900">{p.montant.toLocaleString('fr-FR')}</span>
                      <span className="text-xs text-gray-400 ml-1">FCFA</span>
                    </td>
                    <td className="px-4 py-4">
                      <span style={{ color: st.color, background: st.bg }}
                        className="px-2.5 py-1 rounded-full text-xs font-semibold">
                        {st.label}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex gap-1.5 justify-end">
                        {p.statut !== 'payé' && (
                          <button onClick={() => updateStatut(p, 'payé')}
                            className="px-3 py-1.5 bg-green-100 text-green-700 rounded-lg text-xs font-semibold hover:bg-green-200 transition-colors">
                            ✅ Marquer payé
                          </button>
                        )}
                        <button onClick={() => openEdit(p)}
                          className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors text-gray-500">✏️</button>
                        <button onClick={() => handleDelete(p)}
                          className="p-1.5 rounded-lg hover:bg-red-50 transition-colors text-gray-400 hover:text-red-500">🗑️</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="font-black text-lg text-gray-900 mb-5">
              {editItem ? '✏️ Modifier le paiement' : '➕ Enregistrer un paiement'}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Élève *</label>
                <select value={form.eleveUid} onChange={e => setForm(f => ({ ...f, eleveUid: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Choisir un élève —</option>
                  {eleves.map(e => <option key={e.uid} value={e.uid}>{e.name || e.email}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Type de paiement</label>
                <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Montant (FCFA) *</label>
                <input type="number" value={form.montant} onChange={e => setForm(f => ({ ...f, montant: e.target.value }))}
                  placeholder="ex : 15000"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Mois</label>
                  <select value={form.mois} onChange={e => setForm(f => ({ ...f, mois: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                    {MOIS.map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Année</label>
                  <input value={form.annee} onChange={e => setForm(f => ({ ...f, annee: e.target.value }))}
                    type="number" min="2020" max="2030"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Statut</label>
                <select value={form.statut} onChange={e => setForm(f => ({ ...f, statut: e.target.value as Paiement['statut'] }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="en_attente">⏳ En attente</option>
                  <option value="payé">✅ Payé</option>
                  <option value="partiel">⚠️ Partiel</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Note (optionnel)</label>
                <input value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
                  placeholder="Reçu n°…, paiement Wave…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setModal(false)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors disabled:opacity-50">
                {saving ? 'Enregistrement…' : editItem ? 'Modifier' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast msg={toast} />
    </div>
  );
}
