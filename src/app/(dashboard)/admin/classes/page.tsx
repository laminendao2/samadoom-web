'use client';
import { useState } from 'react';
import { collection, query, where, doc, addDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { isEleve } from '@/lib/adminSchool';
import { useMergedQueries, useProfs, type Row } from '@/lib/adminData';
import { useAdminPage } from '@/components/admin/useAdminPage';
import {
  PageHeader, EcolePicker, Btn, Field, inputCls, Modal, Notice, Empty, Loading, ReadOnlyBanner,
} from '@/components/admin/ui';

const EMPTY = { nom: '', capacite: '', professeurPrincipalUid: '' };

export default function AdminClassesPage() {
  const { uid, ecoles, ecole, selectEcole, expired, allowed } = useAdminPage();
  const ecoleId = ecole?.id || '';
  const { rows: classesRaw, loading } = useMergedQueries([uid || null, ecoleId], () => [
    query(collection(db, 'classes'), where('adminUid', '==', uid)),
    ...(ecoleId ? [query(collection(db, 'classes'), where('ecoleId', '==', ecoleId))] : []),
  ]);
  const { rows: users } = useMergedQueries([uid || null, ecoleId], () => [
    query(collection(db, 'users'), where('adminUid', '==', uid)),
    ...(ecoleId ? [query(collection(db, 'users'), where('ecoleId', '==', ecoleId))] : []),
  ]);
  const { profs } = useProfs(uid, ecole?.id);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Row | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const classes = classesRaw
    .filter(c => !(ecoleId && c.ecoleId && c.ecoleId !== ecoleId))
    .sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr', { numeric: true }));
  const eleves = users.filter(isEleve);
  const effectif = (nom: string) => eleves.filter(e => e.classe === nom).length;

  const openAdd = () => { setEdit(null); setForm(EMPTY); setError(''); setOpen(true); };
  const openEdit = (c: Row) => { setEdit(c); setError(''); setForm({ nom: c.nom || '', capacite: String(c.capacite || ''), professeurPrincipalUid: c.professeurPrincipalUid || '' }); setOpen(true); };

  const save = async () => {
    if (expired) return;
    if (!form.nom.trim()) { setError('Le nom de la classe est obligatoire.'); return; }
    setSaving(true); setError('');
    const prof = profs.find(p => p.id === form.professeurPrincipalUid);
    const data = {
      nom: form.nom.trim(), capacite: parseInt(form.capacite) || 40,
      professeurPrincipal: prof?.name || '', professeurPrincipalUid: prof ? prof.id : '',
      ecoleId: ecole?.id || null, ecoleNom: ecole?.nom || null,
    };
    try {
      if (edit) await updateDoc(doc(db, 'classes', edit.id), data);
      else await addDoc(collection(db, 'classes'), { ...data, adminUid: uid, createdAt: serverTimestamp(), effectif: 0 });
      setOpen(false);
    } catch (e) { setError((e as Error).message); }
    setSaving(false);
  };

  const remove = async (c: Row) => {
    if (expired || !confirm(`Supprimer la classe ${c.nom} ?\nLes élèves ne sont pas supprimés.`)) return;
    try { await deleteDoc(doc(db, 'classes', c.id)); } catch (e) { alert((e as Error).message); }
  };

  if (!allowed) return null;
  return (
    <div>
      <PageHeader title="Classes" icon="🏫" subtitle={`${classes.length} classe${classes.length > 1 ? 's' : ''}`} color="from-teal-800 to-teal-600">
        <EcolePicker ecoles={ecoles} ecole={ecole} onChange={selectEcole} />
        {!expired && <Btn variant="light" onClick={openAdd}>+ Nouvelle classe</Btn>}
      </PageHeader>
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 space-y-4">
        <ReadOnlyBanner show={expired} />
        {loading ? <Loading /> : classes.length === 0 ? (
          <Empty icon="🏫" title="Aucune classe" text="Créez vos classes pour y ranger les élèves." />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {classes.map(c => {
              const n = effectif(c.nom); const cap = c.capacite || 40;
              const pct = Math.min(100, Math.round((n / cap) * 100));
              return (
                <div key={c.id} className="bg-white rounded-2xl border shadow-sm p-4">
                  <p className="font-black text-lg text-gray-900">{c.nom}</p>
                  <p className="text-sm text-gray-500">{c.professeurPrincipal ? `👨‍🏫 ${c.professeurPrincipal}` : 'Pas de professeur principal'}</p>
                  <div className="mt-3 text-xs text-gray-500 flex justify-between"><span>Effectif : {n}/{cap}</span><span>{pct}%</span></div>
                  <div className="h-2 bg-gray-100 rounded-full mt-1 overflow-hidden"><div className="h-full bg-teal-600" style={{ width: `${pct}%` }} /></div>
                  {!expired && (
                    <div className="flex gap-3 justify-end mt-3 text-xs font-bold">
                      <button onClick={() => openEdit(c)} className="text-gray-700">✏️ Modifier</button>
                      <button onClick={() => remove(c)} className="text-red-500">Supprimer</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <Modal open={open} title={edit ? 'Modifier la classe' : 'Nouvelle classe'} onClose={() => setOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Annuler</Btn><Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn></>}>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Nom de la classe *"><input className={inputCls} autoFocus value={form.nom} onChange={e => setForm(p => ({ ...p, nom: e.target.value }))} placeholder="Ex : CM2 A" /></Field>
        <Field label="Capacité" hint="40 par défaut"><input className={inputCls} type="number" min={1} value={form.capacite} onChange={e => setForm(p => ({ ...p, capacite: e.target.value }))} /></Field>
        <Field label="Professeur principal">
          <select className={inputCls} value={form.professeurPrincipalUid} onChange={e => setForm(p => ({ ...p, professeurPrincipalUid: e.target.value }))}>
            <option value="">— Aucun —</option>
            {profs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      </Modal>
    </div>
  );
}
