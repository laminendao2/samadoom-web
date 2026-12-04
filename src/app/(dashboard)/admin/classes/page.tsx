'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

interface Classe {
  id: string;
  nom: string;
  capacite?: number;
  professeurPrincipal?: string;
  professeurPrincipalUid?: string;
  ecoleId: string;
  createdAt?: Timestamp;
}

interface Prof { uid: string; name: string; email: string; }

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminClassesPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [classes, setClasses] = useState<Classe[]>([]);
  const [profs, setProfs] = useState<Prof[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [editItem, setEditItem] = useState<Classe | null>(null);
  const [form, setForm] = useState({ nom: '', capacite: '30', professeurPrincipalUid: '' });
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [cSnap, pSnap] = await Promise.all([
      getDocs(query(collection(db, 'classes'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
    ]);
    setClasses(cSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Classe));
    setProfs(
      pSnap.docs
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
    setForm({ nom: '', capacite: '30', professeurPrincipalUid: '' });
    setModal(true);
  }

  function openEdit(c: Classe) {
    setEditItem(c);
    setForm({ nom: c.nom, capacite: String(c.capacite ?? 30), professeurPrincipalUid: c.professeurPrincipalUid ?? '' });
    setModal(true);
  }

  async function handleSave() {
    if (!form.nom.trim()) { showToast('❌ Le nom est obligatoire'); return; }
    setSaving(true);
    const prof = profs.find(p => p.uid === form.professeurPrincipalUid);
    const data: Partial<Classe> & { updatedAt: ReturnType<typeof serverTimestamp> } = {
      nom: form.nom.trim(),
      capacite: parseInt(form.capacite) || 30,
      professeurPrincipalUid: form.professeurPrincipalUid || '',
      professeurPrincipal: prof?.name ?? '',
      updatedAt: serverTimestamp(),
    };
    try {
      if (editItem) {
        await updateDoc(doc(db, 'classes', editItem.id), data);
        showToast('✅ Classe modifiée');
      } else {
        await addDoc(collection(db, 'classes'), { ...data, ecoleId, createdAt: serverTimestamp() });
        showToast('✅ Classe ajoutée');
      }
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur lors de la sauvegarde'); }
    setSaving(false);
  }

  async function handleDelete(c: Classe) {
    if (!confirm(`Supprimer la classe "${c.nom}" ?`)) return;
    setDeleting(c.id);
    try {
      await deleteDoc(doc(db, 'classes', c.id));
      showToast('🗑️ Classe supprimée');
      setClasses(prev => prev.filter(x => x.id !== c.id));
    } catch { showToast('❌ Erreur lors de la suppression'); }
    setDeleting(null);
  }

  const filtered = classes.filter(c =>
    !search || c.nom.toLowerCase().includes(search.toLowerCase())
  );

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Classes</h1>
          <p className="text-gray-500 text-sm mt-1">{classes.length} classe{classes.length > 1 ? 's' : ''}</p>
        </div>
        <button
          onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors flex items-center gap-2"
        >
          + Ajouter une classe
        </button>
      </div>

      {/* Search */}
      <div className="mb-4">
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="🔍  Rechercher une classe…"
          className="w-full max-w-sm bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
        />
      </div>

      {/* Content */}
      {!ecoleId ? (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-8 text-center">
          <div className="text-4xl mb-3">⚠️</div>
          <p className="font-semibold text-orange-800">Votre compte n&apos;est pas lié à une école</p>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-gray-400">
          <div className="text-5xl mb-4 animate-pulse">📚</div><p>Chargement…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">📚</div>
          <p>{search ? 'Aucun résultat' : 'Aucune classe pour le moment'}</p>
          {!search && <button onClick={openAdd} className="mt-4 text-green-700 font-semibold text-sm hover:underline">Créer la première classe →</button>}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filtered.map(c => {
            const prof = profs.find(p => p.uid === c.professeurPrincipalUid);
            return (
              <div key={c.id} className="bg-white rounded-2xl border border-gray-100 p-5 hover:border-green-200 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 bg-green-100 rounded-xl flex items-center justify-center text-xl flex-shrink-0">📚</div>
                    <div>
                      <p className="font-bold text-gray-900">{c.nom}</p>
                      <p className="text-xs text-gray-400 mt-0.5">Capacité : {c.capacite ?? '—'} élèves</p>
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    <button onClick={() => openEdit(c)}
                      className="p-2 rounded-lg hover:bg-gray-100 transition-colors text-gray-500 hover:text-gray-700">
                      ✏️
                    </button>
                    <button onClick={() => handleDelete(c)}
                      disabled={deleting === c.id}
                      className="p-2 rounded-lg hover:bg-red-50 transition-colors text-gray-400 hover:text-red-500 disabled:opacity-50">
                      🗑️
                    </button>
                  </div>
                </div>
                {(prof || c.professeurPrincipal) && (
                  <div className="mt-3 pt-3 border-t border-gray-50 flex items-center gap-2">
                    <span className="text-xs text-gray-400">Prof principal :</span>
                    <span className="text-xs font-semibold text-gray-700">{prof?.name ?? c.professeurPrincipal}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h2 className="font-black text-lg text-gray-900 mb-5">
              {editItem ? '✏️ Modifier la classe' : '➕ Nouvelle classe'}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Nom de la classe *</label>
                <input
                  value={form.nom} onChange={e => setForm(f => ({ ...f, nom: e.target.value }))}
                  placeholder="ex : CE1-A, Niveau 3…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Capacité (nb d&apos;élèves)</label>
                <input
                  value={form.capacite} onChange={e => setForm(f => ({ ...f, capacite: e.target.value }))}
                  type="number" min="1" max="200"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Professeur principal</label>
                <select
                  value={form.professeurPrincipalUid}
                  onChange={e => setForm(f => ({ ...f, professeurPrincipalUid: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white"
                >
                  <option value="">— Aucun —</option>
                  {profs.map(p => <option key={p.uid} value={p.uid}>{p.name || p.email}</option>)}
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
