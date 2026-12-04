'use client';
import { useEffect, useState } from 'react';
import {
  collection, query, where, onSnapshot, doc, setDoc, updateDoc, deleteDoc, getDocs, serverTimestamp, arrayUnion,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { createAccount, tempPassword } from '@/lib/secondaryAuth';
import { rolesOf } from '@/lib/adminSchool';
import { useProfs, type Row } from '@/lib/adminData';
import { useAdminPage } from '@/components/admin/useAdminPage';
import {
  PageHeader, EcolePicker, Btn, Field, inputCls, Modal, Notice, Empty, Loading, ReadOnlyBanner, ResultBox,
} from '@/components/admin/ui';

const EMPTY = { name: '', email: '', telephone: '', code: '' };

export default function AdminProfesseursPage() {
  const { uid, ecoles, ecole, selectEcole, expired, allowed } = useAdminPage();
  const { profs, loading } = useProfs(uid, ecole?.id);
  const [matieresDispo, setMatieresDispo] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Row | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [matieres, setMatieres] = useState<string[]>([]);
  const [newMat, setNewMat] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ title: string; lines: string[] } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(query(collection(db, 'programmes'), where('adminUid', '==', uid), where('categorie', '==', 'matiere')),
      s => setMatieresDispo([...new Set(s.docs.map(d => (d.data().nom || d.data().titre || d.data().name || '') as string).filter(Boolean))].sort()),
      () => {});
  }, [uid]);

  const openAdd = () => { setEdit(null); setForm(EMPTY); setMatieres([]); setError(''); setOpen(true); };
  const openEdit = (p: Row) => {
    setEdit(p); setError('');
    setForm({ name: p.name || '', email: p.email || '', telephone: p.telephone || '', code: p.code || '' });
    setMatieres(Array.isArray(p.matieres) ? p.matieres : p.matiere ? [p.matiere] : []);
    setOpen(true);
  };
  const toggleMat = (m: string) => setMatieres(prev => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]);
  const addMat = () => { const m = newMat.trim(); if (m && !matieres.includes(m)) setMatieres(p => [...p, m]); setNewMat(''); };

  const save = async () => {
    if (expired) return;
    if (!form.name.trim()) { setError('Le nom est obligatoire.'); return; }
    setSaving(true); setError('');
    const name = form.name.trim();
    try {
      if (edit) {
        await updateDoc(doc(db, 'users', edit.id), { name, telephone: form.telephone.trim(), matieres, matiere: matieres[0] || '' });
        setOpen(false);
      } else {
        const code = form.code.trim() || 'PROF-' + Math.random().toString(36).slice(2, 6).toUpperCase();
        const common = {
          name, code, role: 'professeur', roles: ['professeur'], matieres, matiere: matieres[0] || '',
          telephone: form.telephone.trim(), adminUids: [uid], ecoleIds: ecole?.id ? [ecole.id] : [], createdAt: serverTimestamp(),
        };
        const email = form.email.trim();
        if (email) {
          try {
            const pwd = tempPassword('Prof');
            const newUid = await createAccount(email, pwd);
            await setDoc(doc(db, 'users', newUid), { uid: newUid, email, ...common });
            setResult({ title: '✅ Professeur ajouté', lines: [`Email : ${email}`, `Code : ${code}`, `Mot de passe temporaire : ${pwd}`, 'Transmettez-le au professeur.'] });
            setOpen(false);
          } catch (e: unknown) {
            if ((e as { code?: string }).code !== 'auth/email-already-in-use') throw e;
            const snap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
            if (snap.empty) { setError('Compte existant introuvable dans la base de données.'); setSaving(false); return; }
            const ex = snap.docs[0]; const d = ex.data();
            const newRoles = Array.from(new Set([...rolesOf(d), 'professeur']));
            await updateDoc(doc(db, 'users', ex.id), {
              roles: newRoles, role: newRoles.length === 1 ? newRoles[0] : newRoles,
              matieres, matiere: matieres[0] || '', telephone: form.telephone.trim() || d.telephone || '',
              adminUids: arrayUnion(uid), ...(ecole?.id ? { ecoleIds: arrayUnion(ecole.id) } : {}),
              name: name || d.name || '',
            });
            setResult({ title: '✅ Rôle ajouté', lines: [`${email} est maintenant professeur.`, 'Il garde son mot de passe actuel.'] });
            setOpen(false);
          }
        } else {
          const fakeUid = 'prof_' + Math.random().toString(36).slice(2, 10);
          await setDoc(doc(db, 'users', fakeUid), { uid: fakeUid, email: '', noAuth: true, ...common });
          setResult({ title: '✅ Professeur ajouté', lines: [`${name} — code ${code}`, 'Sans compte de connexion.'] });
          setOpen(false);
        }
      }
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      setError(code === 'auth/invalid-email' ? 'Email invalide.' : (e as Error).message || 'Erreur');
    }
    setSaving(false);
  };

  const remove = async (p: Row) => {
    if (expired || !confirm(`Supprimer ${p.name || 'ce professeur'} ?`)) return;
    try { await deleteDoc(doc(db, 'users', p.id)); } catch (e) { alert((e as Error).message); }
  };

  if (!allowed) return null;
  const s = search.toLowerCase();
  const list = profs.filter(p => !s || String(p.name || '').toLowerCase().includes(s)
    || (Array.isArray(p.matieres) ? p.matieres.join(' ') : String(p.matiere || '')).toLowerCase().includes(s));
  const allMats = [...new Set([...matieresDispo, ...matieres])];

  return (
    <div>
      <PageHeader title="Professeurs" icon="👨‍🏫" subtitle={`${profs.length} professeur${profs.length > 1 ? 's' : ''}`} color="from-orange-700 to-orange-500">
        <EcolePicker ecoles={ecoles} ecole={ecole} onChange={selectEcole} />
        {!expired && <Btn variant="light" onClick={openAdd}>+ Ajouter un professeur</Btn>}
      </PageHeader>
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 space-y-4">
        <ReadOnlyBanner show={expired} />
        <input className={inputCls} placeholder="🔍 Rechercher (nom, matière)…" value={search} onChange={e => setSearch(e.target.value)} />
        {loading ? <Loading /> : list.length === 0 ? (
          <Empty icon="👨‍🏫" title={profs.length ? 'Aucun résultat' : 'Aucun professeur'} text={profs.length ? undefined : 'Ajoutez votre premier professeur.'} />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {list.map(p => (
              <div key={p.id} className="bg-white rounded-2xl border shadow-sm p-4 flex flex-col">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-full bg-orange-100 text-orange-700 font-black flex items-center justify-center">{String(p.name || '?').trim()[0]?.toUpperCase()}</span>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 truncate">{p.name || '—'}</p>
                    <p className="text-xs text-gray-400 truncate">{p.code || ''} {p.email ? `· ${p.email}` : '· sans compte'}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 mt-3 flex-1">
                  {(Array.isArray(p.matieres) ? p.matieres : p.matiere ? [p.matiere] : []).map((m: string) => (
                    <span key={m} className="text-[11px] bg-orange-50 text-orange-700 rounded-full px-2 py-0.5 font-semibold">{m}</span>
                  ))}
                </div>
                {p.telephone && <p className="text-xs text-gray-500 mt-2">📞 {p.telephone}</p>}
                {!expired && (
                  <div className="flex gap-3 justify-end mt-3 text-xs font-bold">
                    <button onClick={() => openEdit(p)} className="text-gray-700">✏️ Modifier</button>
                    <button onClick={() => remove(p)} className="text-red-500">Supprimer</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal open={open} title={edit ? 'Modifier le professeur' : 'Ajouter un professeur'} onClose={() => setOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Annuler</Btn><Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn></>}>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Nom complet *"><input className={inputCls} autoFocus value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} /></Field>
        {!edit && (
          <Field label="Email (facultatif)" hint="Avec un email, un compte de connexion est créé et un mot de passe temporaire s'affiche.">
            <input className={inputCls} type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Téléphone"><input className={inputCls} value={form.telephone} onChange={e => setForm(p => ({ ...p, telephone: e.target.value }))} /></Field>
          {!edit && <Field label="Code / Matricule" hint="Auto si vide"><input className={inputCls} value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} placeholder="PROF-001" /></Field>}
        </div>
        <Field label="Matières">
          <div className="flex flex-wrap gap-2 mb-2">
            {allMats.length === 0 && <span className="text-xs text-gray-400">Aucune matière définie — ajoutez-en une ci-dessous.</span>}
            {allMats.map(m => (
              <button type="button" key={m} onClick={() => toggleMat(m)}
                className={`text-xs rounded-full px-3 py-1 font-semibold border ${matieres.includes(m) ? 'bg-orange-600 text-white border-orange-600' : 'bg-white text-gray-700'}`}>{m}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <input className={inputCls} placeholder="Autre matière…" value={newMat} onChange={e => setNewMat(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMat(); } }} />
            <Btn variant="secondary" onClick={addMat}>Ajouter</Btn>
          </div>
        </Field>
      </Modal>
      <ResultBox result={result} onClose={() => setResult(null)} />
    </div>
  );
}
