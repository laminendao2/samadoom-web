'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

interface Creneau {
  id: string;
  jour: string;
  heureDebut: string;
  heureFin: string;
  matiere: string;
  classeId?: string;
  classeNom?: string;
  profUid?: string;
  profNom?: string;
  ecoleId: string;
}

interface Classe { id: string; nom: string; }
interface Prof { uid: string; name: string; }

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminEmploisPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [creneaux, setCreneaux] = useState<Creneau[]>([]);
  const [classes, setClasses] = useState<Classe[]>([]);
  const [profs, setProfs] = useState<Prof[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editItem, setEditItem] = useState<Creneau | null>(null);
  const [activeJour, setActiveJour] = useState(JOURS[new Date().getDay() - 1] || JOURS[0]);
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({
    jour: JOURS[0], heureDebut: '08:00', heureFin: '09:00',
    matiere: '', classeId: '', profUid: '',
  });

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [eSnap, cSnap, uSnap] = await Promise.all([
      getDocs(query(collection(db, 'emplois'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'classes'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
    ]);
    setCreneaux(eSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Creneau));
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
    setForm({ jour: activeJour, heureDebut: '08:00', heureFin: '09:00', matiere: '', classeId: '', profUid: '' });
    setModal(true);
  }

  function openEdit(c: Creneau) {
    setEditItem(c);
    setForm({ jour: c.jour, heureDebut: c.heureDebut, heureFin: c.heureFin, matiere: c.matiere, classeId: c.classeId ?? '', profUid: c.profUid ?? '' });
    setModal(true);
  }

  async function handleSave() {
    if (!form.matiere.trim()) { showToast('❌ La matière est obligatoire'); return; }
    if (form.heureDebut >= form.heureFin) { showToast('❌ Heure de fin doit être après le début'); return; }
    setSaving(true);
    const classe = classes.find(c => c.id === form.classeId);
    const prof = profs.find(p => p.uid === form.profUid);
    const data = {
      jour: form.jour,
      heureDebut: form.heureDebut,
      heureFin: form.heureFin,
      matiere: form.matiere.trim(),
      classeId: form.classeId || '',
      classeNom: classe?.nom ?? '',
      profUid: form.profUid || '',
      profNom: prof?.name ?? '',
      updatedAt: serverTimestamp(),
    };
    try {
      if (editItem) {
        await updateDoc(doc(db, 'emplois', editItem.id), data);
        showToast('✅ Créneau modifié');
      } else {
        await addDoc(collection(db, 'emplois'), { ...data, ecoleId, createdAt: serverTimestamp() });
        showToast('✅ Créneau ajouté');
      }
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur lors de la sauvegarde'); }
    setSaving(false);
  }

  async function handleDelete(c: Creneau) {
    if (!confirm(`Supprimer ce créneau (${c.matiere} - ${c.jour}) ?`)) return;
    try {
      await deleteDoc(doc(db, 'emplois', c.id));
      showToast('🗑️ Créneau supprimé');
      setCreneaux(prev => prev.filter(x => x.id !== c.id));
    } catch { showToast('❌ Erreur lors de la suppression'); }
  }

  const creneauxJour = creneaux
    .filter(c => c.jour === activeJour)
    .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut));

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Emploi du temps</h1>
          <p className="text-gray-500 text-sm mt-1">{creneaux.length} créneau{creneaux.length > 1 ? 'x' : ''} au total</p>
        </div>
        <button
          onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors"
        >
          + Ajouter un créneau
        </button>
      </div>

      {/* Day tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-6 overflow-x-auto">
        {JOURS.map(j => {
          const count = creneaux.filter(c => c.jour === j).length;
          return (
            <button key={j} onClick={() => setActiveJour(j)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all ${
                activeJour === j ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}>
              {j} {count > 0 && <span className="text-xs opacity-60">({count})</span>}
            </button>
          );
        })}
      </div>

      {!ecoleId ? (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-8 text-center">
          <p className="font-semibold text-orange-800">Votre compte n&apos;est pas lié à une école</p>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-gray-400">
          <div className="text-5xl mb-4 animate-pulse">📅</div><p>Chargement…</p>
        </div>
      ) : creneauxJour.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">📅</div>
          <p>Aucun créneau ce {activeJour.toLowerCase()}</p>
          <button onClick={openAdd} className="mt-4 text-green-700 font-semibold text-sm hover:underline">
            Ajouter un créneau →
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {creneauxJour.map(c => (
            <div key={c.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center gap-4 hover:border-green-200 transition-colors">
              {/* Time */}
              <div className="text-center bg-green-50 rounded-xl px-4 py-3 flex-shrink-0 min-w-[80px]">
                <p className="text-xs font-semibold text-green-700">{c.heureDebut}</p>
                <p className="text-[10px] text-green-500">↓</p>
                <p className="text-xs font-semibold text-green-700">{c.heureFin}</p>
              </div>
              {/* Info */}
              <div className="flex-1 min-w-0">
                <p className="font-bold text-gray-900">{c.matiere}</p>
                <div className="flex items-center gap-3 mt-1">
                  {c.classeNom && <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-medium">📚 {c.classeNom}</span>}
                  {c.profNom && <span className="text-xs bg-orange-50 text-orange-700 px-2 py-0.5 rounded-full font-medium">👨‍🏫 {c.profNom}</span>}
                </div>
              </div>
              {/* Actions */}
              <div className="flex gap-1.5 flex-shrink-0">
                <button onClick={() => openEdit(c)} className="p-2 rounded-lg hover:bg-gray-100 transition-colors text-gray-500">✏️</button>
                <button onClick={() => handleDelete(c)} className="p-2 rounded-lg hover:bg-red-50 transition-colors text-gray-400 hover:text-red-500">🗑️</button>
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
              {editItem ? '✏️ Modifier le créneau' : '➕ Nouveau créneau'}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Jour</label>
                <select value={form.jour} onChange={e => setForm(f => ({ ...f, jour: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  {JOURS.map(j => <option key={j}>{j}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Heure début</label>
                  <input type="time" value={form.heureDebut} onChange={e => setForm(f => ({ ...f, heureDebut: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Heure fin</label>
                  <input type="time" value={form.heureFin} onChange={e => setForm(f => ({ ...f, heureFin: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Matière *</label>
                <input value={form.matiere} onChange={e => setForm(f => ({ ...f, matiere: e.target.value }))}
                  placeholder="ex : Arabe, Coran, Mathématiques…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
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
