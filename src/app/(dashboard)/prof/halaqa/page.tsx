'use client';
/**
 * Halaqa du professeur depuis l'ordinateur : élèves + dossiers de cours.
 * Mêmes données que l'app (groupes, users.groupeId, dossiers/{id}/ressources, sousGroupes,
 * fichiers Storage dans dossiers/{groupeId}/{type}/…).
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  collection, query, where, orderBy, onSnapshot, doc, getDoc, addDoc, updateDoc, deleteDoc, serverTimestamp,
} from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { PageHeader, Btn, Field, inputCls, Modal, Notice, Empty, Loading } from '@/components/admin/ui';

type Row = { id: string; [k: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

const RESOURCE_TYPES = [
  { type: 'pdf_file', icon: '📑', label: 'PDF (fichier)', upload: 'pdfs', accept: 'application/pdf' },
  { type: 'audio_file', icon: '🎧', label: 'Audio (fichier)', upload: 'audio', accept: 'audio/*' },
  { type: 'video', icon: '🎬', label: 'Vidéo (fichier)', upload: 'videos', accept: 'video/*' },
  { type: 'image', icon: '🖼️', label: 'Image', upload: 'images', accept: 'image/*' },
  { type: 'youtube', icon: '▶️', label: 'YouTube', placeholder: 'https://youtube.com/watch?v=…' },
  { type: 'pdf', icon: '📄', label: 'PDF (lien)', placeholder: 'URL du PDF…' },
  { type: 'audio', icon: '🎵', label: 'Audio (lien)', placeholder: "URL de l'audio (mp3…)" },
  { type: 'text', icon: '📝', label: 'Texte', placeholder: 'Contenu du texte…' },
  { type: 'file', icon: '📎', label: 'Fichier (lien)', placeholder: 'URL du fichier…' },
] as const;
const typeInfo = (t: string) => RESOURCE_TYPES.find(x => x.type === t) || (t === 'audio_record' ? { icon: '🎙️', label: 'Enregistrement' } : { icon: '📎', label: t });
const MAX = 50 * 1024 * 1024;

function genCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = ''; for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
const progPercent = (prog: Record<string, { versesDone?: Record<string, boolean> }> | undefined) => {
  if (!prog) return 0;
  let done = 0;
  Object.values(prog).forEach(s => { done += Object.values(s?.versesDone || {}).filter(Boolean).length; });
  return Math.min(100, Math.round((done / 6236) * 100));
};

export default function ProfHalaqaPage() {
  const { user, profile } = useAuth();
  const uid = user?.uid || '';
  const [groupe, setGroupe] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [eleves, setEleves] = useState<Row[]>([]);
  const [tab, setTab] = useState<'eleves' | 'dossiers'>('dossiers');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(query(collection(db, 'groupes'), where('profUid', '==', uid)), s => {
      setGroupe(s.empty ? null : { id: s.docs[0].id, ...s.docs[0].data() });
      setLoading(false);
    }, () => setLoading(false));
  }, [uid]);
  useEffect(() => {
    if (!groupe?.id) { setEleves([]); return; }
    return onSnapshot(query(collection(db, 'users'), where('groupeId', '==', groupe.id)),
      s => setEleves(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a: Row, b: Row) => String(a.name || '').localeCompare(String(b.name || '')))), () => {});
  }, [groupe?.id]);

  const createGroupe = async () => {
    setCreating(true);
    try {
      const ps = await getDoc(doc(db, 'users', uid));
      const pd = ps.exists() ? ps.data() : {};
      await addDoc(collection(db, 'groupes'), {
        profUid: uid, profNom: pd.name || 'Professeur', code: genCode(),
        nom: `Halaqa de ${pd.name || 'Professeur'}`, ecoleId: pd.ecoleId || null, createdAt: serverTimestamp(),
      });
    } catch (e) { alert((e as Error).message); }
    setCreating(false);
  };

  const removeEleve = async (e: Row) => {
    if (!confirm(`Retirer ${e.name || 'cet élève'} du groupe ?`)) return;
    try { await updateDoc(doc(db, 'users', e.id), { groupeId: null }); } catch (err) { alert((err as Error).message); }
  };

  if (loading) return <Loading />;
  const roles = [...(profile?.roles ?? []), profile?.role ?? ''];
  if (profile && !roles.includes('professeur')) return <div className="p-8"><Notice kind="warn">Cette page est réservée aux professeurs.</Notice></div>;

  if (!groupe) return (
    <div>
      <PageHeader title="Ma halaqa" icon="🕌" color="from-orange-700 to-orange-500" />
      <div className="max-w-lg mx-auto p-8">
        <Empty icon="📚" title="Pas encore de groupe" text="Créez votre halaqa : vous obtiendrez un code à donner à vos élèves." />
        <div className="text-center"><Btn onClick={createGroupe} disabled={creating}>{creating ? 'Création…' : 'Créer ma halaqa'}</Btn></div>
      </div>
    </div>
  );

  const elevesOnly = eleves.filter(e => (e.roles || [e.role]).some((r: string) => ['eleve', 'élève'].includes(r)) || e.role === 'eleve');

  return (
    <div>
      <PageHeader title={groupe.nom || 'Ma halaqa'} icon="🕌" subtitle={`${elevesOnly.length} élève${elevesOnly.length > 1 ? 's' : ''}`} color="from-orange-700 to-orange-500">
        <span className="bg-white/15 rounded-lg px-3 py-2 text-sm font-bold">Code d’invitation : <span className="tracking-widest">{groupe.code}</span></span>
        <Link href="/prof/video" className="bg-white text-orange-700 rounded-xl px-4 py-2.5 text-sm font-bold">🎥 Classe vidéo</Link>
      </PageHeader>
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6">
        <div className="flex gap-2 mb-5">
          {(['dossiers', 'eleves'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === t ? 'bg-orange-600 text-white' : 'bg-white border text-gray-700'}`}>
              {t === 'dossiers' ? '📁 Dossiers & ressources' : '🎓 Élèves'}
            </button>
          ))}
        </div>
        {tab === 'eleves' ? (
          elevesOnly.length === 0 ? <Empty icon="🎓" title="Aucun élève" text={`Donnez le code ${groupe.code} à vos élèves : ils rejoignent depuis l’application.`} /> : (
            <div className="bg-white rounded-2xl border shadow-sm divide-y">
              {elevesOnly.map(e => {
                const pct = progPercent(e.coranProgress);
                return (
                  <div key={e.id} className="flex items-center gap-3 p-4">
                    <span className="w-9 h-9 rounded-full bg-orange-100 text-orange-700 font-black flex items-center justify-center">{String(e.name || 'E')[0].toUpperCase()}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold truncate">{e.name || e.email}</p>
                      <div className="h-1.5 bg-gray-100 rounded-full mt-1 max-w-xs"><div className="h-full bg-green-600 rounded-full" style={{ width: `${pct}%` }} /></div>
                      <p className="text-[11px] text-gray-400 mt-0.5">Coran : {pct}%</p>
                    </div>
                    <button onClick={() => removeEleve(e)} className="text-red-500 text-xs font-bold">Retirer</button>
                  </div>
                );
              })}
            </div>
          )
        ) : <Dossiers groupeId={groupe.id} uid={uid} />}
      </div>
    </div>
  );
}

function Dossiers({ groupeId, uid }: { groupeId: string; uid: string }) {
  const [dossiers, setDossiers] = useState<Row[]>([]);
  const [sousGroupes, setSousGroupes] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Row | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [nom, setNom] = useState('');
  const [access, setAccess] = useState<string[]>([]);

  useEffect(() => onSnapshot(
    query(collection(db, 'dossiers'), where('groupeId', '==', groupeId), where('profUid', '==', uid), orderBy('createdAt', 'desc')),
    s => { setDossiers(s.docs.map(d => ({ id: d.id, ...d.data() }))); setLoading(false); }, () => setLoading(false),
  ), [groupeId, uid]);
  useEffect(() => onSnapshot(
    query(collection(db, 'sousGroupes'), where('groupeId', '==', groupeId), where('profUid', '==', uid)),
    s => setSousGroupes(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {},
  ), [groupeId, uid]);

  const accessLabel = (d: Row) => {
    const ids: string[] = d.accessSousGroupes || [];
    if (!ids.length) return 'Tous les élèves';
    return ids.map(id => sousGroupes.find(sg => sg.id === id)?.nom).filter(Boolean).join(', ') || 'Sous-groupes spécifiques';
  };

  const create = async () => {
    if (!nom.trim()) return;
    await addDoc(collection(db, 'dossiers'), { groupeId, profUid: uid, nom: nom.trim(), accessSousGroupes: access, createdAt: serverTimestamp() });
    setNom(''); setAccess([]); setNewOpen(false);
  };
  const remove = async (d: Row) => {
    if (!confirm(`Supprimer « ${d.nom} » et tout son contenu ?`)) return;
    await deleteDoc(doc(db, 'dossiers', d.id));
    if (selected?.id === d.id) setSelected(null);
  };

  const current = selected ? dossiers.find(d => d.id === selected.id) || selected : null;

  return (
    <div className="grid lg:grid-cols-[300px_1fr] gap-5">
      <div>
        <div className="flex items-center justify-between mb-3">
          <p className="font-black text-gray-900">Dossiers</p>
          <Btn small onClick={() => setNewOpen(true)}>+ Nouveau</Btn>
        </div>
        {loading ? <Loading /> : dossiers.length === 0 ? <p className="text-sm text-gray-400">Aucun dossier. Créez-en un pour y déposer vos cours.</p> : (
          <div className="space-y-2">
            {dossiers.map(d => (
              <button key={d.id} onClick={() => setSelected(d)}
                className={`w-full text-left rounded-xl border p-3 ${current?.id === d.id ? 'bg-orange-50 border-orange-300' : 'bg-white hover:bg-gray-50'}`}>
                <p className="font-bold">📁 {d.nom}</p>
                <p className="text-[11px] text-gray-400">{accessLabel(d)}</p>
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        {current ? <DossierContent dossier={current} groupeId={groupeId} sousGroupes={sousGroupes} onDelete={() => remove(current)} accessLabel={accessLabel(current)} />
          : <Empty icon="📂" title="Choisissez un dossier" text="Ses ressources s’afficheront ici. Vous pourrez y déposer des PDF, audios, vidéos, images…" />}
      </div>

      <Modal open={newOpen} title="Nouveau dossier" onClose={() => setNewOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setNewOpen(false)}>Annuler</Btn><Btn onClick={create} disabled={!nom.trim()}>Créer</Btn></>}>
        <Field label="Nom du dossier"><input className={inputCls} autoFocus value={nom} onChange={e => setNom(e.target.value)} placeholder="Ex : Tajwid — leçon 3" /></Field>
        <AccessPicker sousGroupes={sousGroupes} value={access} onChange={setAccess} />
      </Modal>
    </div>
  );
}

function AccessPicker({ sousGroupes, value, onChange }: { sousGroupes: Row[]; value: string[]; onChange: (v: string[]) => void }) {
  if (!sousGroupes.length) return <p className="text-xs text-gray-400">Visible par tous les élèves de la halaqa.</p>;
  return (
    <Field label="Accès" hint="Aucun coché = tous les élèves">
      <div className="flex flex-wrap gap-2">
        {sousGroupes.map(sg => {
          const on = value.includes(sg.id);
          return <button type="button" key={sg.id} onClick={() => onChange(on ? value.filter(x => x !== sg.id) : [...value, sg.id])}
            className={`text-xs rounded-full px-3 py-1 font-semibold border ${on ? 'bg-orange-600 text-white border-orange-600' : 'bg-white'}`}>{sg.nom}</button>;
        })}
      </div>
    </Field>
  );
}

function DossierContent({ dossier, groupeId, sousGroupes, onDelete, accessLabel }: {
  dossier: Row; groupeId: string; sousGroupes: Row[]; onDelete: () => void; accessLabel: string;
}) {
  const [items, setItems] = useState<Row[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [access, setAccess] = useState<string[]>([]);
  const [type, setType] = useState<string>('pdf_file');
  const [titre, setTitre] = useState('');
  const [contenu, setContenu] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => onSnapshot(collection(db, 'dossiers', dossier.id, 'ressources'), s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a: Row, b: Row) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
    setItems(list);
  }, () => {}), [dossier.id]);

  const info = RESOURCE_TYPES.find(t => t.type === type)!;
  const isUpload = 'upload' in info;

  const upload = (f: File, folder: string) => new Promise<string>((resolve, reject) => {
    const safe = f.name.replace(/[^\w.\-]+/g, '_');
    const task = uploadBytesResumable(ref(storage, `dossiers/${groupeId}/${folder}/${Date.now()}_${safe}`), f, { contentType: f.type || undefined });
    task.on('state_changed', s => setProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)), reject,
      async () => resolve(await getDownloadURL(task.snapshot.ref)));
  });

  const openAdd = (t = 'pdf_file', f: File | null = null) => {
    setType(t); setFile(f); setTitre(f ? f.name.replace(/\.[^.]+$/, '') : ''); setContenu(''); setError(''); setProgress(null); setAddOpen(true);
  };

  const guessType = (f: File) => f.type === 'application/pdf' ? 'pdf_file' : f.type.startsWith('audio/') ? 'audio_file'
    : f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : null;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    const t = guessType(f);
    if (!t) { setError('Type de fichier non pris en charge (PDF, audio, vidéo ou image).'); return; }
    openAdd(t, f);
  };

  const save = async () => {
    setError('');
    if (!titre.trim()) { setError('Le titre est obligatoire.'); return; }
    try {
      const payload: Record<string, unknown> = { type: type === 'audio_file' ? 'audio' : type, titre: titre.trim(), createdAt: serverTimestamp() };
      if (isUpload) {
        if (!file) { setError('Choisissez un fichier.'); return; }
        if (file.size > MAX) { setError('Fichier trop lourd (50 Mo maximum).'); return; }
        payload.url = await upload(file, (info as { upload: string }).upload);
      } else if (type === 'text') {
        if (!contenu.trim()) { setError('Le contenu est vide.'); return; }
        payload.contenu = contenu.trim();
      } else {
        if (!/^https?:\/\//i.test(contenu.trim())) { setError('Saisissez une adresse commençant par http(s)://'); return; }
        payload.url = contenu.trim();
      }
      await addDoc(collection(db, 'dossiers', dossier.id, 'ressources'), payload);
      setAddOpen(false); setProgress(null);
    } catch (e) { setError(`Envoi impossible : ${(e as Error).message}`); setProgress(null); }
  };

  const removeItem = async (r: Row) => {
    if (!confirm(`Supprimer « ${r.titre} » ?`)) return;
    await deleteDoc(doc(db, 'dossiers', dossier.id, 'ressources', r.id));
  };

  const saveAccess = async () => {
    await updateDoc(doc(db, 'dossiers', dossier.id), { accessSousGroupes: access });
    setAccessOpen(false);
  };

  return (
    <div className="bg-white rounded-2xl border shadow-sm p-5"
      onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-black text-xl">📁 {dossier.nom}</h2>
          <p className="text-xs text-gray-400">👁️ {accessLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {sousGroupes.length > 0 && <Btn small variant="secondary" onClick={() => { setAccess(dossier.accessSousGroupes || []); setAccessOpen(true); }}>👁️ Accès</Btn>}
          <Btn small onClick={() => openAdd()}>+ Ajouter</Btn>
          <Btn small variant="ghost" onClick={onDelete}>🗑️</Btn>
        </div>
      </div>
      {error && !addOpen && <Notice kind="error">{error}</Notice>}

      <div className={`border-2 border-dashed rounded-xl p-4 text-center text-sm mb-4 transition ${dragOver ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-400'}`}>
        Glissez-déposez ici un PDF, un audio, une vidéo ou une image (50 Mo max)
      </div>

      {items.length === 0 ? <p className="text-sm text-gray-400">Ce dossier est vide.</p> : (
        <ul className="divide-y">
          {items.map(r => {
            const ti = typeInfo(r.type);
            return (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <span className="text-xl">{ti.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{r.titre}</p>
                  {r.type === 'text' ? <p className="text-xs text-gray-500 line-clamp-2 whitespace-pre-line">{r.contenu}</p>
                    : <p className="text-[11px] text-gray-400">{ti.label}</p>}
                </div>
                {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="text-blue-700 text-xs font-bold">Ouvrir ↗</a>}
                <button onClick={() => removeItem(r)} className="text-red-500 text-xs font-bold">Supprimer</button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={addOpen} title="Ajouter une ressource" onClose={() => progress === null && setAddOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setAddOpen(false)} disabled={progress !== null}>Annuler</Btn><Btn onClick={save} disabled={progress !== null}>{progress !== null ? `Envoi… ${progress}%` : 'Ajouter'}</Btn></>}>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Type">
          <div className="flex flex-wrap gap-2">
            {RESOURCE_TYPES.map(t => (
              <button type="button" key={t.type} onClick={() => { setType(t.type); setFile(null); setContenu(''); }}
                className={`text-xs rounded-full px-3 py-1.5 font-semibold border ${type === t.type ? 'bg-orange-600 text-white border-orange-600' : 'bg-white'}`}>{t.icon} {t.label}</button>
            ))}
          </div>
        </Field>
        <Field label="Titre *"><input className={inputCls} value={titre} onChange={e => setTitre(e.target.value)} /></Field>
        {isUpload ? (
          <Field label="Fichier" hint="50 Mo maximum">
            <input ref={fileInput} type="file" accept={(info as { accept: string }).accept} className="hidden"
              onChange={e => { const f = e.target.files?.[0] || null; setFile(f); if (f && !titre) setTitre(f.name.replace(/\.[^.]+$/, '')); }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="w-full border-2 border-dashed rounded-xl py-4 text-sm text-gray-600 hover:bg-gray-50">
              {file ? `📎 ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} Mo)` : 'Choisir un fichier sur l’ordinateur'}
            </button>
            {progress !== null && <div className="h-2 bg-gray-100 rounded-full mt-2"><div className="h-full bg-orange-600 rounded-full" style={{ width: `${progress}%` }} /></div>}
          </Field>
        ) : type === 'text' ? (
          <Field label="Contenu"><textarea className={`${inputCls} min-h-[140px]`} value={contenu} onChange={e => setContenu(e.target.value)} /></Field>
        ) : (
          <Field label="Adresse (URL)"><input className={inputCls} value={contenu} onChange={e => setContenu(e.target.value)} placeholder={'placeholder' in info ? info.placeholder : ''} /></Field>
        )}
      </Modal>

      <Modal open={accessOpen} title="Qui voit ce dossier ?" onClose={() => setAccessOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setAccessOpen(false)}>Annuler</Btn><Btn onClick={saveAccess}>Enregistrer</Btn></>}>
        <AccessPicker sousGroupes={sousGroupes} value={access} onChange={setAccess} />
      </Modal>
    </div>
  );
}
