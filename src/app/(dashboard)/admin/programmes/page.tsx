'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

interface Matiere {
  id: string;
  nom: string;
  description?: string;
  coefficient?: number;
  couleur?: string;
  classeId?: string;
  classeNom?: string;
  profUid?: string;
  profNom?: string;
  ecoleId: string;
}

interface Classe { id: string; nom: string; }
interface Prof { uid: string; name: string; }

const COULEURS = [
  { value: '#3b82f6', label: 'Bleu' },
  { value: '#10b981', label: 'Vert' },
  { value: '#f59e0b', label: 'Orange' },
  { value: '#8b5cf6', label: 'Violet' },
  { value: '#ef4444', label: 'Rouge' },
  { value: '#06b6d4', label: 'Cyan' },
  { value: '#ec4899', label: 'Rose' },
  { value: '#6b7280', label: 'Gris' },
];

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminProgrammesPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [matieres, setMatieres] = useState<Matiere[]>([]);
  const [classes, setClasses] = useState<Classe[]>([]);
  const [profs, setProfs] = useState<Prof[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editItem, setEditItem] = useState<Matiere | null>(null);
  const [search, setSearch] = useState('');
  const [filterClasse, setFilterClasse] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({
    nom: '', description: '', coefficient: '1',
    couleur: COULEURS[0].value, classeId: '', profUid: '',
  });

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [mSnap, cSnap, uSnap] = await Promise.all([
      getDocs(query(collection(db, 'programmes'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'classes'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
    ]);
    setMatieres(mSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Matiere));
    setClasses(cSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Classe));
    setProfs(
      uSnap.docs
        .map(d => ({ uid: d.id, ...d.data() }) as Prof & { role?: string })
        .filter((u: any) => u.role === 'professeur')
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
    setForm({ nom: '', description: '', coefficient: '1', couleur: COULEURS[0].value, classeId: '', profUid: '' });
    setModal(true);
  }

  function openEdit(m: Matiere) {
    setEditItem(m);
    setForm({
      nom: m.nom, description: m.description ?? '', coefficient: String(m.coefficient ?? 1),
      couleur: m.couleur ?? COULEURS[0].value, classeId: m.classeId ?? '', profUid: m.profUid ?? '',
    });
    setModal(true);
  }

  async function handleSave() {
    if (!form.nom.trim()) { showToast('❌ Le nom est obligatoire'); return; }
    setSaving(true);
    const classe = classes.find(c => c.id === form.classeId);
    const prof = profs.find(p => p.uid === form.profUid);
    const data = {
      nom: form.nom.trim(),
      description: form.description.trim(),
      coefficient: parseFloat(form.coefficient) || 1,
      couleur: form.couleur,
      classeId: form.classeId || '',
      classeNom: classe?.nom ?? '',
      profUid: form.profUid || '',
      profNom: prof?.name ?? '',
      updatedAt: serverTimestamp(),
    };
    try {
      if (editItem) {
        await updateDoc(doc(db, 'programmes', editItem.id), data);
        showToast('✅ Matière modifiée');
      } else {
        await addDoc(collection(db, 'programmes'), { ...data, ecoleId, createdAt: serverTimestamp() });
        showToast('✅ Matière ajoutée');
      }
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur lors de la sauvegarde'); }
    setSaving(false);
  }

  async function handleDelete(m: Matiere) {
    if (!confirm(`Supprimer la matière "${m.nom}" ?`)) return;
    try {
      await deleteDoc(doc(db, 'programmes', m.id));
      showToast('🗑️ Matière supprimée');
      setMatieres(prev => prev.filter(x => x.id !== m.id));
    } catch { showToast('❌ Erreur'); }
  }

  const filtered = matieres.filter(m => {
    if (search && !m.nom.toLowerCase().includes(search.toLowerCase())) return false;
    if (filterClasse && m.classeId !== filterClasse) return false;
    return true;
  });

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Matières</h1>
          <p className="text-gray-500 text-sm mt-1">{matieres.length} matière{matieres.length > 1 ? 's' : ''}</p>
        </div>
        <button onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors">
          + Ajouter une matière
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-5 flex-wrap">
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Rechercher une matière…"
          className="bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
        <select value={filterClasse} onChange={e => setFilterClasse(e.target.value)}
          className="bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200">
          <option value="">Toutes les classes</option>
          {classes.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
      </div>

      {!ecoleId ? (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-8 text-center">
          <p className="font-semibold text-orange-800">Votre compte n&apos;est pas lié à une école</p>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-gray-400"><div className="text-5xl mb-4 animate-pulse">📋</div><p>Chargement…</p></div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">📋</div>
          <p>{search || filterClasse ? 'Aucun résultat' : 'Aucune matière définie'}</p>
          {!search && !filterClasse && (
            <button onClick={openAdd} className="mt-4 text-green-700 font-semibold text-sm hover:underline">
              Créer la première matière →
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(m => (
            <div key={m.id} className="bg-white rounded-2xl border border-gray-100 p-5 hover:border-gray-200 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ background: (m.couleur ?? '#6b7280') + '20' }}>
                    <div className="w-4 h-4 rounded-full" style={{ background: m.couleur ?? '#6b7280' }} />
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">{m.nom}</p>
                    <p className="text-xs text-gray-400 mt-0.5">Coeff. {m.coefficient ?? 1}</p>
                  </div>
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button onClick={() => openEdit(m)} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors text-gray-500 text-sm">✏️</button>
                  <button onClick={() => handleDelete(m)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors text-gray-400 hover:text-red-500 text-sm">🗑️</button>
                </div>
              </div>
              {m.description && <p className="text-xs text-gray-500 mt-2 line-clamp-2">{m.description}</p>}
              <div className="mt-3 pt-3 border-t border-gray-50 flex flex-wrap gap-2">
                {m.classeNom && <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">📚 {m.classeNom}</span>}
                {m.profNom && <span className="text-xs bg-orange-50 text-orange-700 px-2 py-0.5 rounded-full">👨‍🏫 {m.profNom}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="font-black text-lg text-gray-900 mb-5">
              {editItem ? '✏️ Modifier la matière' : '➕ Nouvelle matière'}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Nom *</label>
                <input value={form.nom} onChange={e => setForm(f => ({ ...f, nom: e.target.value }))}
                  placeholder="ex : Arabe, Coran, Mathématiques…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Description</label>
                <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  rows={2} placeholder="Contenu du cours, objectifs…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 resize-none" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Coefficient</label>
                  <input type="number" step="0.5" min="0.5" max="10" value={form.coefficient}
                    onChange={e => setForm(f => ({ ...f, coefficient: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Couleur</label>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {COULEURS.map(c => (
                      <button key={c.value} onClick={() => setForm(f => ({ ...f, couleur: c.value }))}
                        className={`w-7 h-7 rounded-full transition-all ${form.couleur === c.value ? 'ring-2 ring-offset-2 ring-gray-400 scale-110' : ''}`}
                        style={{ background: c.value }}
                        title={c.label}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Classe</label>
                <select value={form.classeId} onChange={e => setForm(f => ({ ...f, classeId: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Toutes les classes —</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Professeur</label>
                <select value={form.profUid} onChange={e => setForm(f => ({ ...f, profUid: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Aucun —</option>
                  {profs.map(p => <option key={p.uid} value={p.uid}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setModal(false)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors disabled:opacity-50">
                {saving ? 'Sauvegarde…' : editItem ? 'Modifier' : 'Créer'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast msg={toast} />
    </div>
  );
}
