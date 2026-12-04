'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  collection, query, where, onSnapshot, doc, setDoc, addDoc, updateDoc, deleteDoc, getDocs, serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { createAccount, tempPassword } from '@/lib/secondaryAuth';
import { isEleve, genMatricule, rolesOf } from '@/lib/adminSchool';
import { useAdminPage } from '@/components/admin/useAdminPage';
import {
  PageHeader, EcolePicker, Btn, Field, inputCls, Modal, Notice, Empty, Loading, ReadOnlyBanner, ResultBox,
} from '@/components/admin/ui';

interface Eleve { id: string; name?: string; email?: string | null; classe?: string; matricule?: string; ecoleId?: string; hasAuth?: boolean; [k: string]: unknown }

const EMPTY = { name: '', email: '', classe: '', matricule: '', telephonePere: '', telephoneMere: '' };

export default function AdminElevesPage() {
  const { uid, ecoles, ecole, selectEcole, loading: loadingSchool, expired, allowed } = useAdminPage();
  const [byAdmin, setByAdmin] = useState<Eleve[]>([]);
  const [byEcole, setByEcole] = useState<Eleve[]>([]);
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [classeFilter, setClasseFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ title: string; lines: string[] } | null>(null);

  // Élèves ajoutés par cet admin (comme l'app) + élèves rattachés à l'école
  useEffect(() => {
    if (!uid || !allowed) return;
    return onSnapshot(query(collection(db, 'users'), where('adminUid', '==', uid)), s => {
      setByAdmin(s.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    }, () => setLoading(false));
  }, [uid, allowed]);
  useEffect(() => {
    if (!ecole?.id) { setByEcole([]); return; }
    return onSnapshot(query(collection(db, 'users'), where('ecoleId', '==', ecole.id)), s => {
      setByEcole(s.docs.map(d => ({ id: d.id, ...d.data() })));
    }, () => {});
  }, [ecole?.id]);

  // Classes de l'admin / de l'école
  useEffect(() => {
    if (!uid) return;
    const names = new Map<string, Set<string>>();
    const push = (key: string, list: string[]) => { names.set(key, new Set(list)); setClasses([...new Set([...names.values()].flatMap(x => [...x]))].sort()); };
    const u1 = onSnapshot(query(collection(db, 'classes'), where('adminUid', '==', uid)), s => push('a', s.docs.map(d => (d.data().nom || d.data().name || '') as string).filter(Boolean)), () => {});
    const u2 = ecole?.id
      ? onSnapshot(query(collection(db, 'classes'), where('ecoleId', '==', ecole.id)), s => push('e', s.docs.map(d => (d.data().nom || d.data().name || '') as string).filter(Boolean)), () => {})
      : () => {};
    return () => { u1(); u2(); };
  }, [uid, ecole?.id]);

  const eleves = useMemo(() => {
    const map = new Map<string, Eleve>();
    [...byAdmin, ...byEcole].forEach(e => map.set(e.id, e));
    return [...map.values()]
      .filter(u => isEleve(u))
      .filter(u => !(ecole && u.ecoleId && u.ecoleId !== ecole.id))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [byAdmin, byEcole, ecole]);

  const filtered = eleves.filter(e => {
    const s = search.toLowerCase();
    const okS = !s || (e.name || '').toLowerCase().includes(s) || (e.classe || '').toLowerCase().includes(s)
      || (e.matricule || '').toLowerCase().includes(s) || (e.email || '').toLowerCase().includes(s);
    return okS && (!classeFilter || e.classe === classeFilter);
  });

  const openAdd = () => { setForm(EMPTY); setError(''); setOpen(true); };

  const handleAdd = async () => {
    if (expired) return;
    if (!form.name.trim() || !form.classe.trim()) { setError('Le nom et la classe sont obligatoires.'); return; }
    setSaving(true); setError('');
    const mat = form.matricule.trim() || genMatricule(form.name);
    const base = {
      name: form.name.trim(), role: 'eleve', roles: ['eleve'],
      ecoleId: ecole?.id || null, ecoleNom: ecole?.nom || null,
      classe: form.classe.trim(), matricule: mat,
      telephonePere: form.telephonePere.trim(), telephoneMere: form.telephoneMere.trim(),
      adminUid: uid, createdAt: serverTimestamp(),
    };
    const email = form.email.trim();
    try {
      if (email) {
        const pwd = tempPassword('Eleve');
        const newUid = await createAccount(email, pwd);
        await setDoc(doc(db, 'users', newUid), { uid: newUid, email, hasAuth: true, authUid: newUid, ...base });
        setResult({ title: '✅ Élève ajouté', lines: [`${form.name} peut se connecter avec :`, `Email : ${email}`, `Mot de passe temporaire : ${pwd}`, 'Notez-le et transmettez-le à l’élève.'] });
      } else {
        await addDoc(collection(db, 'users'), { email: null, hasAuth: false, authUid: null, ...base });
        setResult({ title: '✅ Élève ajouté', lines: [`${form.name} a été créé sans compte de connexion.`, 'Vous pourrez lui ajouter un email plus tard depuis son dossier.'] });
      }
      setOpen(false);
    } catch (e: unknown) {
      const code = (e as { code?: string }).code;
      if (code === 'auth/email-already-in-use') {
        // Compte existant : on lui ajoute le rôle élève (comme l'app)
        const snap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
        if (snap.empty) { setError('Un compte existe avec cet email mais son profil est introuvable.'); }
        else {
          const ex = snap.docs[0]; const d = ex.data();
          if (rolesOf(d).some(r => ['admin', 'superadmin'].includes(r))) { setError('Cet email appartient à un compte administrateur.'); }
          else {
            const newRoles = Array.from(new Set([...rolesOf(d), 'eleve']));
            await updateDoc(doc(db, 'users', ex.id), {
              roles: newRoles, role: newRoles.length === 1 ? newRoles[0] : newRoles,
              classe: form.classe.trim(), matricule: form.matricule.trim() || d.matricule || mat,
              adminUid: uid, name: form.name.trim() || d.name || '',
              ...(ecole?.id && !d.ecoleId ? { ecoleId: ecole.id, ecoleNom: ecole.nom || null } : {}),
            });
            setOpen(false);
            setResult({ title: '✅ Rôle ajouté', lines: [`${email} est maintenant élève.`, 'Il garde son mot de passe actuel.'] });
          }
        }
      } else if (code === 'auth/invalid-email') setError('Email invalide.');
      else if (code === 'auth/weak-password') setError('Mot de passe trop faible.');
      else setError((e as Error).message || 'Erreur');
    }
    setSaving(false);
  };

  const handleDelete = async (e: Eleve) => {
    if (expired) return;
    if (!confirm(`Supprimer ${e.name || 'cet élève'} ?\nSon profil sera supprimé de l'école.`)) return;
    try { await deleteDoc(doc(db, 'users', e.id)); } catch (err) { alert((err as Error).message); }
  };

  if (!allowed) return null;
  return (
    <div>
      <PageHeader title="Élèves" icon="🎓" subtitle={`${eleves.length} inscrit${eleves.length > 1 ? 's' : ''}`} color="from-blue-800 to-blue-600">
        <EcolePicker ecoles={ecoles} ecole={ecole} onChange={selectEcole} />
        {!expired && <Btn variant="light" onClick={openAdd}>+ Ajouter un élève</Btn>}
      </PageHeader>

      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 space-y-4">
        <ReadOnlyBanner show={expired} />
        {!loadingSchool && ecoles.length === 0 && (
          <Notice kind="warn">Aucune école n'est rattachée à votre compte. Créez votre école dans l'application ou demandez au SuperAdmin.</Notice>
        )}

        <div className="flex flex-wrap gap-3">
          <input className={`${inputCls} flex-1 min-w-[220px]`} placeholder="🔍 Rechercher (nom, classe, matricule, email)…"
            value={search} onChange={e => setSearch(e.target.value)} />
          <select className={`${inputCls} w-auto`} value={classeFilter} onChange={e => setClasseFilter(e.target.value)}>
            <option value="">Toutes les classes</option>
            {classes.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        {loading ? <Loading /> : filtered.length === 0 ? (
          <Empty icon="🎓" title={eleves.length ? 'Aucun résultat' : 'Aucun élève pour le moment'} text={eleves.length ? undefined : 'Cliquez sur « Ajouter un élève » pour commencer.'} />
        ) : (
          <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Élève</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Classe</th>
                  <th className="text-left px-4 py-3 hidden md:table-cell">Matricule</th>
                  <th className="text-left px-4 py-3 hidden lg:table-cell">Connexion</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filtered.map(e => (
                  <tr key={e.id} className="border-t hover:bg-blue-50/40">
                    <td className="px-4 py-3">
                      <Link href={`/admin/eleves/${e.id}`} className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-blue-100 text-blue-700 font-black flex items-center justify-center">
                          {(e.name || '?').trim()[0]?.toUpperCase()}
                        </span>
                        <span>
                          <span className="block font-bold text-gray-900">{e.name || '—'}</span>
                          <span className="block text-xs text-gray-400 md:hidden">{e.classe} {e.matricule ? `· #${e.matricule}` : ''}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">{e.classe || '—'}</td>
                    <td className="px-4 py-3 hidden md:table-cell text-gray-500">{e.matricule ? `#${e.matricule}` : '—'}</td>
                    <td className="px-4 py-3 hidden lg:table-cell text-xs text-gray-500">{e.email || <span className="italic">sans compte</span>}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Link href={`/admin/eleves/${e.id}`} className="text-blue-700 font-bold text-xs mr-3">Dossier →</Link>
                      {!expired && <button onClick={() => handleDelete(e)} className="text-red-500 hover:text-red-700 text-xs font-bold">Supprimer</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={open} title="Ajouter un élève" onClose={() => setOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setOpen(false)}>Annuler</Btn><Btn onClick={handleAdd} disabled={saving}>{saving ? 'Enregistrement…' : 'Ajouter'}</Btn></>}>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Nom complet *">
          <input className={inputCls} value={form.name} autoFocus
            onChange={e => setForm(p => ({ ...p, name: e.target.value, matricule: e.target.value.trim().length >= 2 && !p.matricule ? genMatricule(e.target.value) : p.matricule }))} />
        </Field>
        <Field label="Classe *">
          <input className={inputCls} list="classes-list" value={form.classe} onChange={e => setForm(p => ({ ...p, classe: e.target.value }))} placeholder="Choisir ou taper une classe" />
          <datalist id="classes-list">{classes.map(c => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Email (facultatif)" hint="Avec un email, un compte de connexion est créé et un mot de passe temporaire s'affiche.">
          <input className={inputCls} type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Téléphone du père"><input className={inputCls} value={form.telephonePere} onChange={e => setForm(p => ({ ...p, telephonePere: e.target.value }))} /></Field>
          <Field label="Téléphone de la mère"><input className={inputCls} value={form.telephoneMere} onChange={e => setForm(p => ({ ...p, telephoneMere: e.target.value }))} /></Field>
        </div>
        <Field label="Matricule" hint="Généré automatiquement, modifiable.">
          <input className={inputCls} value={form.matricule} onChange={e => setForm(p => ({ ...p, matricule: e.target.value }))} />
        </Field>
      </Modal>
      <ResultBox result={result} onClose={() => setResult(null)} />
    </div>
  );
}
