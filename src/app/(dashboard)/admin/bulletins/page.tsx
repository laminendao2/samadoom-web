'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  collection, query, where, getDocs, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';

interface Note {
  matiereId?: string;
  matiereNom: string;
  note: number;
  coefficient?: number;
  commentaire?: string;
}

interface Bulletin {
  id: string;
  eleveUid: string;
  eleveNom: string;
  periode: string;
  annee: string;
  classeNom?: string;
  notes: Note[];
  moyenne?: number;
  mention?: string;
  appréciation?: string;
  ecoleId: string;
  createdAt?: Timestamp;
}

interface Eleve { uid: string; name: string; }
interface Matiere { id: string; nom: string; coefficient?: number; }

const PERIODES = ['1er Trimestre', '2ème Trimestre', '3ème Trimestre', '1er Semestre', '2ème Semestre'];

function getMention(avg: number) {
  if (avg >= 16) return { label: 'Très Bien', color: '#16a34a' };
  if (avg >= 14) return { label: 'Bien', color: '#2563eb' };
  if (avg >= 12) return { label: 'Assez Bien', color: '#d97706' };
  if (avg >= 10) return { label: 'Passable', color: '#7c3aed' };
  return { label: 'Insuffisant', color: '#dc2626' };
}

function calcMoyenne(notes: Note[]) {
  if (!notes.length) return 0;
  const total = notes.reduce((s, n) => s + n.note * (n.coefficient ?? 1), 0);
  const coef = notes.reduce((s, n) => s + (n.coefficient ?? 1), 0);
  return coef > 0 ? Math.round((total / coef) * 100) / 100 : 0;
}

function Toast({ msg }: { msg: string }) {
  if (!msg) return null;
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-6 py-3 rounded-2xl text-sm font-medium shadow-xl z-50">
      {msg}
    </div>
  );
}

export default function AdminBulletinsPage() {
  const { profile } = useAuth();
  const router = useRouter();

  const [bulletins, setBulletins] = useState<Bulletin[]>([]);
  const [eleves, setEleves] = useState<Eleve[]>([]);
  const [matieres, setMatieres] = useState<Matiere[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewItem, setViewItem] = useState<Bulletin | null>(null);
  const [search, setSearch] = useState('');
  const [filterPeriode, setFilterPeriode] = useState('');
  const [toast, setToast] = useState('');
  const [form, setForm] = useState({
    eleveUid: '', periode: PERIODES[0], annee: new Date().getFullYear().toString(),
    appreciation: '',
    notes: [] as Note[],
  });

  const isAdmin =
    profile?.role === 'admin' || profile?.role === 'superadmin' ||
    (profile?.roles ?? []).some((r: string) => r === 'admin' || r === 'superadmin');

  const ecoleId = profile?.ecoleId ?? '';
  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const loadData = useCallback(async () => {
    if (!ecoleId) { setLoading(false); return; }
    setLoading(true);
    const [bSnap, uSnap, mSnap] = await Promise.all([
      getDocs(query(collection(db, 'bulletins'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'users'), where('ecoleId', '==', ecoleId))),
      getDocs(query(collection(db, 'programmes'), where('ecoleId', '==', ecoleId))),
    ]);
    setBulletins(bSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Bulletin));
    setEleves(
      uSnap.docs
        .map(d => ({ uid: d.id, ...d.data() }) as Eleve & { role?: string })
        .filter((u: any) => u.role === 'eleve')
    );
    setMatieres(mSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Matiere));
    setLoading(false);
  }, [ecoleId]);

  useEffect(() => {
    if (!profile) return;
    if (!isAdmin) { router.replace('/dashboard'); return; }
    loadData();
  }, [profile]);

  function openAdd() {
    const initNotes = matieres.map(m => ({
      matiereId: m.id, matiereNom: m.nom,
      note: 0, coefficient: m.coefficient ?? 1, commentaire: '',
    }));
    setForm({ eleveUid: '', periode: PERIODES[0], annee: new Date().getFullYear().toString(), appreciation: '', notes: initNotes });
    setModal(true);
  }

  function updateNote(idx: number, field: keyof Note, value: string | number) {
    setForm(f => ({
      ...f,
      notes: f.notes.map((n, i) => i === idx ? { ...n, [field]: value } : n),
    }));
  }

  function addNote() {
    setForm(f => ({ ...f, notes: [...f.notes, { matiereNom: '', note: 0, coefficient: 1, commentaire: '' }] }));
  }

  function removeNote(idx: number) {
    setForm(f => ({ ...f, notes: f.notes.filter((_, i) => i !== idx) }));
  }

  async function handleSave() {
    if (!form.eleveUid) { showToast('❌ Choisissez un élève'); return; }
    if (!form.notes.length) { showToast('❌ Ajoutez au moins une note'); return; }
    const invalidNote = form.notes.find(n => !n.matiereNom.trim());
    if (invalidNote) { showToast('❌ Chaque matière doit avoir un nom'); return; }
    setSaving(true);
    const eleve = eleves.find(e => e.uid === form.eleveUid);
    const cleanNotes = form.notes.map(n => ({ ...n, note: Number(n.note) }));
    const moyenne = calcMoyenne(cleanNotes);
    const mention = getMention(moyenne);
    try {
      await addDoc(collection(db, 'bulletins'), {
        eleveUid: form.eleveUid,
        eleveNom: eleve?.name ?? '',
        periode: form.periode,
        annee: form.annee,
        notes: cleanNotes,
        moyenne,
        mention: mention.label,
        appréciation: form.appreciation.trim(),
        ecoleId,
        createdAt: serverTimestamp(),
      });
      showToast('✅ Bulletin créé');
      setModal(false);
      loadData();
    } catch { showToast('❌ Erreur'); }
    setSaving(false);
  }

  async function handleDelete(b: Bulletin) {
    if (!confirm(`Supprimer le bulletin de ${b.eleveNom} (${b.periode}) ?`)) return;
    try {
      await deleteDoc(doc(db, 'bulletins', b.id));
      showToast('🗑️ Bulletin supprimé');
      setBulletins(prev => prev.filter(x => x.id !== b.id));
    } catch { showToast('❌ Erreur'); }
  }

  const filtered = bulletins
    .filter(b => {
      if (search && !b.eleveNom.toLowerCase().includes(search.toLowerCase())) return false;
      if (filterPeriode && b.periode !== filterPeriode) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = a.createdAt instanceof Timestamp ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt instanceof Timestamp ? b.createdAt.toMillis() : 0;
      return tb - ta;
    });

  const previewMoyenne = calcMoyenne(form.notes.map(n => ({ ...n, note: Number(n.note) })));

  if (!isAdmin) return null;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Bulletins</h1>
          <p className="text-gray-500 text-sm mt-1">{bulletins.length} bulletin{bulletins.length > 1 ? 's' : ''}</p>
        </div>
        <button onClick={openAdd}
          className="px-4 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors">
          + Créer un bulletin
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-5 flex-wrap">
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Rechercher un élève…"
          className="bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
        <select value={filterPeriode} onChange={e => setFilterPeriode(e.target.value)}
          className="bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200">
          <option value="">Toutes les périodes</option>
          {PERIODES.map(p => <option key={p}>{p}</option>)}
        </select>
      </div>

      {!ecoleId ? (
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-8 text-center">
          <p className="font-semibold text-orange-800">Votre compte n&apos;est pas lié à une école</p>
        </div>
      ) : loading ? (
        <div className="py-20 text-center text-gray-400"><div className="text-5xl mb-4 animate-pulse">📊</div><p>Chargement…</p></div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-16 text-center text-gray-400">
          <div className="text-5xl mb-3">📊</div>
          <p>{search || filterPeriode ? 'Aucun résultat' : 'Aucun bulletin créé'}</p>
          {!search && !filterPeriode && (
            <button onClick={openAdd} className="mt-4 text-green-700 font-semibold text-sm hover:underline">
              Créer le premier bulletin →
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filtered.map(b => {
            const mention = b.moyenne !== undefined ? getMention(b.moyenne) : null;
            const date = b.createdAt instanceof Timestamp ? b.createdAt.toDate().toLocaleDateString('fr-FR') : '—';
            return (
              <div key={b.id} className="bg-white rounded-2xl border border-gray-100 p-5 hover:border-green-200 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 bg-purple-100 rounded-xl flex items-center justify-center font-bold text-purple-700 text-lg flex-shrink-0">
                      {(b.eleveNom || '?')[0].toUpperCase()}
                    </div>
                    <div>
                      <p className="font-bold text-gray-900">{b.eleveNom}</p>
                      <p className="text-xs text-gray-400">{b.periode} · {b.annee}</p>
                    </div>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    <button onClick={() => setViewItem(b)} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors text-gray-500 text-sm">👁️</button>
                    <button onClick={() => handleDelete(b)} className="p-1.5 rounded-lg hover:bg-red-50 transition-colors text-gray-400 hover:text-red-500 text-sm">🗑️</button>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-50 flex items-center justify-between">
                  <span className="text-xs text-gray-400">{b.notes?.length ?? 0} matière{(b.notes?.length ?? 0) > 1 ? 's' : ''}</span>
                  {b.moyenne !== undefined && (
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black text-gray-900">{b.moyenne}/20</span>
                      {mention && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                          style={{ color: mention.color, background: mention.color + '20' }}>
                          {mention.label}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail Modal */}
      {viewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setViewItem(null)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-black text-lg text-gray-900">Bulletin — {viewItem.eleveNom}</h2>
                <p className="text-sm text-gray-500">{viewItem.periode} · {viewItem.annee}</p>
              </div>
              <button onClick={() => setViewItem(null)} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
            </div>
            <div className="space-y-2 mb-4">
              {(viewItem.notes ?? []).map((n, i) => (
                <div key={i} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                  <div>
                    <p className="font-semibold text-gray-800 text-sm">{n.matiereNom}</p>
                    {n.commentaire && <p className="text-xs text-gray-400">{n.commentaire}</p>}
                  </div>
                  <div className="text-right">
                    <span className="font-black text-gray-900 text-lg">{n.note}</span>
                    <span className="text-xs text-gray-400">/20</span>
                    {n.coefficient !== 1 && <p className="text-xs text-gray-400">×{n.coefficient}</p>}
                  </div>
                </div>
              ))}
            </div>
            {viewItem.moyenne !== undefined && (
              <div className="bg-green-50 rounded-xl p-4 flex items-center justify-between">
                <span className="font-bold text-green-800">Moyenne générale</span>
                <div className="text-right">
                  <span className="text-2xl font-black text-green-700">{viewItem.moyenne}/20</span>
                  {viewItem.mention && (
                    <p className="text-xs font-semibold text-green-600">{viewItem.mention}</p>
                  )}
                </div>
              </div>
            )}
            {viewItem.appréciation && (
              <div className="mt-3 bg-gray-50 rounded-xl p-3">
                <p className="text-xs font-semibold text-gray-500 mb-1">Appréciation</p>
                <p className="text-sm text-gray-700 italic">&ldquo;{viewItem.appréciation}&rdquo;</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setModal(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="font-black text-lg text-gray-900 mb-5">📊 Créer un bulletin</h2>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Élève *</label>
                <select value={form.eleveUid} onChange={e => setForm(f => ({ ...f, eleveUid: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                  <option value="">— Choisir un élève —</option>
                  {eleves.map(e => <option key={e.uid} value={e.uid}>{e.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Période</label>
                  <select value={form.periode} onChange={e => setForm(f => ({ ...f, periode: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 bg-white">
                    {PERIODES.map(p => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Année</label>
                  <input value={form.annee} onChange={e => setForm(f => ({ ...f, annee: e.target.value }))}
                    type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" />
                </div>
              </div>
              {/* Notes */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-gray-600">Notes par matière</label>
                  <button onClick={addNote} className="text-xs text-green-700 font-semibold hover:underline">+ Ajouter</button>
                </div>
                {form.notes.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-3">Aucune note — cliquez &quot;+ Ajouter&quot;</p>
                )}
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {form.notes.map((n, i) => (
                    <div key={i} className="flex gap-2 items-center p-2 bg-gray-50 rounded-xl">
                      <input value={n.matiereNom}
                        onChange={e => updateNote(i, 'matiereNom', e.target.value)}
                        placeholder="Matière" className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-xs focus:outline-none" />
                      <input type="number" min="0" max="20" step="0.5" value={n.note}
                        onChange={e => updateNote(i, 'note', e.target.value)}
                        className="w-16 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-center focus:outline-none font-bold" />
                      <span className="text-xs text-gray-400">/20</span>
                      <button onClick={() => removeNote(i)} className="text-gray-400 hover:text-red-500 text-xs">✕</button>
                    </div>
                  ))}
                </div>
              </div>
              {form.notes.length > 0 && (
                <div className="bg-green-50 rounded-xl p-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-green-800">Moyenne prévisionnelle</span>
                  <span className="text-xl font-black text-green-700">{previewMoyenne}/20</span>
                </div>
              )}
              <div>
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Appréciation générale</label>
                <textarea value={form.appreciation} onChange={e => setForm(f => ({ ...f, appreciation: e.target.value }))}
                  rows={2} placeholder="Bon travail, doit s'améliorer en…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-200 resize-none" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setModal(false)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 py-2.5 bg-green-700 text-white rounded-xl text-sm font-bold hover:bg-green-800 transition-colors disabled:opacity-50">
                {saving ? 'Création…' : 'Créer le bulletin'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast msg={toast} />
    </div>
  );
}
