'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  collection, query, where, getDocs, getDoc, doc, setDoc, updateDoc, onSnapshot, serverTimestamp,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import app, { db } from '@/lib/firebase';
import { createAccount, tempPassword } from '@/lib/secondaryAuth';
import { rolesOf } from '@/lib/adminSchool';
import { useAdminPage } from '@/components/admin/useAdminPage';
import {
  PageHeader, Btn, Field, inputCls, Notice, Loading, ReadOnlyBanner, ResultBox,
} from '@/components/admin/ui';

type U = { id: string; [k: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

export default function EleveDossierPage() {
  const { id } = useParams<{ id: string }>();
  const { uid, allowed, expired } = useAdminPage();
  const [eleve, setEleve] = useState<U | null>(null);
  const [missing, setMissing] = useState(false);
  const [parents, setParents] = useState<U[]>([]);
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ name: '', classe: '', telephonePere: '', telephoneMere: '', email: '' });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [parentMode, setParentMode] = useState<'email' | 'phone'>('email');
  const [parentVal, setParentVal] = useState('');
  const [linking, setLinking] = useState(false);
  const [result, setResult] = useState<{ title: string; lines: string[] } | null>(null);

  useEffect(() => {
    if (!id || !allowed) return;
    return onSnapshot(doc(db, 'users', id), s => {
      if (!s.exists()) { setMissing(true); return; }
      setEleve({ id: s.id, ...s.data() });
    }, () => setMissing(true));
  }, [id, allowed]);

  const parentIds: string[] = Array.isArray(eleve?.parents) ? eleve!.parents.filter((p: unknown) => typeof p === 'string') : [];
  const parentKey = parentIds.join(',');
  useEffect(() => {
    if (!parentKey) { setParents([]); return; }
    Promise.all(parentKey.split(',').map(pid => getDoc(doc(db, 'users', pid)).then(s => (s.exists() ? { id: s.id, ...s.data() } : { id: pid, name: 'Compte introuvable' })).catch(() => ({ id: pid, name: '—' }))))
      .then(setParents);
  }, [parentKey]);

  const startEdit = () => {
    if (!eleve) return;
    setForm({ name: eleve.name || '', classe: eleve.classe || '', telephonePere: eleve.telephonePere || '', telephoneMere: eleve.telephoneMere || '', email: eleve.email || '' });
    setMsg(null); setEdit(true);
  };

  const save = async () => {
    if (!eleve || expired) return;
    setSaving(true); setMsg(null);
    try {
      await updateDoc(doc(db, 'users', eleve.id), {
        name: form.name.trim(), classe: form.classe.trim(),
        telephonePere: form.telephonePere.trim(), telephoneMere: form.telephoneMere.trim(),
      });
      const newEmail = form.email.trim();
      const oldEmail = eleve.email || '';
      if (newEmail && (newEmail !== oldEmail || oldEmail.endsWith('@samadoom.local'))) {
        try {
          const fn = httpsCallable(getFunctions(app, 'us-east1'), 'setEleveEmail');
          const res = await fn({ eleveDocId: eleve.id, newEmail }) as { data?: { created?: boolean } };
          setMsg({ kind: 'success', text: res.data?.created ? `Email de connexion créé : ${newEmail}` : `Email de connexion mis à jour : ${newEmail}` });
        } catch (e: unknown) {
          const code = (e as { code?: string }).code || '';
          setMsg({ kind: 'error', text: code.includes('already-exists') ? 'Cet email est déjà utilisé par un autre compte. Les autres informations sont enregistrées.' : `Email non modifié : ${(e as Error).message}` });
          setSaving(false); setEdit(false); return;
        }
      } else setMsg({ kind: 'success', text: 'Informations enregistrées.' });
      setEdit(false);
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
    setSaving(false);
  };

  const addParent = async () => {
    if (!eleve || expired) return;
    const byPhone = parentMode === 'phone';
    const v = parentVal.trim();
    if (!v) return;
    setLinking(true); setMsg(null);
    try {
      const snap = await getDocs(query(collection(db, 'users'), where(byPhone ? 'telephone' : 'email', '==', v)));
      let parentUid: string;
      if (!snap.empty) {
        const pd = snap.docs[0]; const data = pd.data();
        parentUid = data.uid || pd.id;
        const newRoles = Array.from(new Set([...rolesOf(data), 'parent']));
        const linkedEleves = Array.from(new Set([...(data.linkedEleves || []), eleve.id]));
        await updateDoc(doc(db, 'users', pd.id), { roles: newRoles, linkedEleves });
      } else if (!byPhone) {
        const pwd = tempPassword('Parent');
        parentUid = await createAccount(v, pwd);
        await setDoc(doc(db, 'users', parentUid), {
          uid: parentUid, name: v.split('@')[0], email: v,
          role: 'parent', roles: ['parent'], linkedEleves: [eleve.id],
          adminUid: uid, createdAt: serverTimestamp(),
        });
        setResult({ title: '✅ Compte parent créé', lines: [`Email : ${v}`, `Mot de passe temporaire : ${pwd}`, 'Transmettez-le au parent.'] });
      } else {
        setMsg({ kind: 'error', text: `Aucun compte trouvé avec le numéro ${v}. Le parent doit d’abord s’inscrire dans l’application avec ce numéro.` });
        setLinking(false); return;
      }
      const fresh = await getDoc(doc(db, 'users', eleve.id));
      const current: string[] = fresh.exists() ? (fresh.data().parents || []) : parentIds;
      const next = Array.from(new Set([...current.filter(p => typeof p === 'string'), parentUid]));
      await updateDoc(doc(db, 'users', eleve.id), { parents: next });
      setParentVal('');
      if (!snap.empty) setMsg({ kind: 'success', text: 'Parent lié.' });
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
    setLinking(false);
  };

  const removeParent = async (p: U) => {
    if (!eleve || expired) return;
    if (!confirm(`Retirer ${p.name || 'ce parent'} du dossier ?`)) return;
    try {
      const fresh = await getDoc(doc(db, 'users', eleve.id));
      const current: string[] = fresh.exists() ? (fresh.data().parents || []) : [];
      await updateDoc(doc(db, 'users', eleve.id), { parents: current.filter(x => x !== p.id) });
      if (p.linkedEleves) await updateDoc(doc(db, 'users', p.id), { linkedEleves: (p.linkedEleves as string[]).filter(x => x !== eleve.id) }).catch(() => {});
    } catch (e) { alert((e as Error).message); }
  };

  if (!allowed) return null;
  if (missing) return <div className="p-8"><Notice kind="error">Élève introuvable.</Notice><Link href="/admin/eleves" className="text-blue-700 font-bold">← Retour</Link></div>;
  if (!eleve) return <Loading />;

  const info: [string, string][] = [
    ['Classe', eleve.classe || '—'], ['Matricule', eleve.matricule ? `#${eleve.matricule}` : '—'],
    ['Email de connexion', eleve.email || 'Sans compte'], ['École', eleve.ecoleNom || '—'],
    ['Tél. père', eleve.telephonePere || '—'], ['Tél. mère', eleve.telephoneMere || '—'],
  ];

  return (
    <div>
      <PageHeader title={eleve.name || 'Élève'} icon="📁" subtitle="Dossier élève" color="from-blue-800 to-blue-600">
        <Link href="/admin/eleves" className="text-white/80 hover:text-white text-sm font-bold">← Tous les élèves</Link>
      </PageHeader>
      <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 space-y-5">
        <ReadOnlyBanner show={expired} />
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

        <section className="bg-white rounded-2xl shadow-sm border p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-black text-gray-900">Informations</h2>
            {!edit && !expired && <Btn small variant="secondary" onClick={startEdit}>✏️ Modifier</Btn>}
          </div>
          {!edit ? (
            <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3">
              {info.map(([k, v]) => (
                <div key={k}><dt className="text-xs text-gray-400 font-bold uppercase">{k}</dt><dd className="text-gray-900">{v}</dd></div>
              ))}
            </dl>
          ) : (
            <div className="space-y-1">
              <Field label="Nom complet"><input className={inputCls} value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} /></Field>
              <Field label="Classe"><input className={inputCls} value={form.classe} onChange={e => setForm(p => ({ ...p, classe: e.target.value }))} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Téléphone du père"><input className={inputCls} value={form.telephonePere} onChange={e => setForm(p => ({ ...p, telephonePere: e.target.value }))} /></Field>
                <Field label="Téléphone de la mère"><input className={inputCls} value={form.telephoneMere} onChange={e => setForm(p => ({ ...p, telephoneMere: e.target.value }))} /></Field>
              </div>
              <Field label="Email de connexion" hint="Ajouter ou changer l'email crée / met à jour le compte de connexion de l'élève.">
                <input className={inputCls} type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} />
              </Field>
              <div className="flex gap-2 justify-end pt-2">
                <Btn variant="secondary" onClick={() => setEdit(false)}>Annuler</Btn>
                <Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
              </div>
            </div>
          )}
        </section>

        <section className="bg-white rounded-2xl shadow-sm border p-5">
          <h2 className="font-black text-gray-900 mb-3">👨‍👩‍👧 Parents</h2>
          {parents.length === 0 ? <p className="text-sm text-gray-400 mb-3">Aucun parent lié</p> : (
            <ul className="divide-y mb-4">
              {parents.map(p => (
                <li key={p.id} className="flex items-center justify-between py-2">
                  <span><span className="font-bold">{p.name || '—'}</span> <span className="text-xs text-gray-400">{p.email || p.telephone || ''}</span></span>
                  {!expired && <button onClick={() => removeParent(p)} className="text-red-500 text-xs font-bold">Retirer</button>}
                </li>
              ))}
            </ul>
          )}
          {!expired && (
            <div className="flex flex-wrap gap-2 items-center">
              <select className={`${inputCls} w-auto`} value={parentMode} onChange={e => setParentMode(e.target.value as 'email' | 'phone')}>
                <option value="email">Par email</option>
                <option value="phone">Par téléphone</option>
              </select>
              <input className={`${inputCls} flex-1 min-w-[200px]`} placeholder={parentMode === 'email' ? 'email du parent' : 'téléphone du parent'}
                value={parentVal} onChange={e => setParentVal(e.target.value)} />
              <Btn onClick={addParent} disabled={linking || !parentVal.trim()}>{linking ? '…' : '+ Lier'}</Btn>
            </div>
          )}
          <p className="text-xs text-gray-400 mt-2">Par email : si le parent n’a pas de compte, il est créé avec un mot de passe temporaire.</p>
        </section>
      </div>
      <ResultBox result={result} onClose={() => setResult(null)} />
    </div>
  );
}
