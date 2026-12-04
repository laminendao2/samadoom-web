'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  collection, query, where, orderBy, onSnapshot, doc, getDoc, addDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove, serverTimestamp,
} from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { PageHeader, Btn, Field, inputCls, Modal, Notice, Empty, Loading } from '@/components/admin/ui';

type Row = { id: string; [k: string]: any };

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
  const [tab, setTab] = useState<'dossiers' | 'eleves' | 'sousgroupes'>('dossiers');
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
        <span className="bg-white/15 rounded-lg px-3 py-2 text-sm font-bold">Code d&apos;invitation : <span className="tracking-widest">{groupe.code}</span></span>
        <Link href="/prof/video" className="bg-white text-orange-700 rounded-xl px-4 py-2.5 text-sm font-bold">🎥 Classe vidéo</Link>
      </PageHeader>
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6">
        <div className="flex gap-2 mb-5 flex-wrap">
          {(['dossiers', 'eleves', 'sousgroupes'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === t ? 'bg-orange-600 text-white' : 'bg-white border text-gray-700'}`}>
              {t === 'dossiers' ? '📁 Dossiers & ressources' : t === 'eleves' ? '🎓 Élèves' : '👥 Sous-groupes'}
            </button>
          ))}
        </div>
        {tab === 'eleves' && (
          elevesOnly.length === 0 ? <Empty icon="🎓" title="Aucun élève" text={`Donnez le code ${groupe.code} à vos élèves : ils rejoignent depuis l'application.`} /> : (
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
        )}
        {tab === 'sousgroupes' && <SousGroupes groupeId={groupe.id} uid={uid} eleves={elevesOnly} />}
        {tab === 'dossiers' && <Dossiers groupeId={groupe.id} uid={uid} eleves={elevesOnly} />}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════
   SOUS-GROUPES
═══════════════════════════════════════════ */
function SousGroupes({ groupeId, uid, eleves }: { groupeId: string; uid: string; eleves: Row[] }) {
  const [sousGroupes, setSousGroupes] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [newOpen, setNewOpen] = useState(false);
  const [nom, setNom] = useState('');
  const [selected, setSelected] = useState<Row | null>(null);
  const [membres, setMembres] = useState<string[]>([]);
  const [membresOpen, setMembresOpen] = useState(false);

  useEffect(() => onSnapshot(
    query(collection(db, 'sousGroupes'), where('groupeId', '==', groupeId), where('profUid', '==', uid)),
    s => { setSousGroupes(s.docs.map(d => ({ id: d.id, ...d.data() }))); setLoading(false); },
    () => setLoading(false),
  ), [groupeId, uid]);

  const create = async () => {
    if (!nom.trim()) return;
    await addDoc(collection(db, 'sousGroupes'), { groupeId, profUid: uid, nom: nom.trim(), membres: [], createdAt: serverTimestamp() });
    setNom(''); setNewOpen(false);
  };

  const remove = async (sg: Row) => {
    if (!confirm(`Supprimer le sous-groupe « ${sg.nom} » ?`)) return;
    await deleteDoc(doc(db, 'sousGroupes', sg.id));
  };

  const openMembres = (sg: Row) => {
    setSelected(sg); setMembres(sg.membres || []); setMembresOpen(true);
  };

  const saveMembres = async () => {
    if (!selected) return;
    await updateDoc(doc(db, 'sousGroupes', selected.id), { membres });
    setMembresOpen(false);
  };

  const toggleMembre = (uid: string) => {
    setMembres(prev => prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid]);
  };

  if (loading) return <Loading />;

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <p className="text-sm text-gray-500">Les sous-groupes permettent de donner accès à des dossiers spécifiques à certains élèves seulement.</p>
        <Btn small onClick={() => setNewOpen(true)}>+ Nouveau sous-groupe</Btn>
      </div>

      {sousGroupes.length === 0 ? (
        <Empty icon="👥" title="Aucun sous-groupe" text="Créez des sous-groupes pour organiser vos élèves et contrôler l'accès aux dossiers (ex : débutants, avancés, groupe A…)." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sousGroupes.map(sg => {
            const membresData = eleves.filter(e => (sg.membres || []).includes(e.id));
            return (
              <div key={sg.id} className="bg-white rounded-2xl border shadow-sm p-4">
                <div className="flex justify-between items-start mb-3">
                  <h3 className="font-black text-gray-900">👥 {sg.nom}</h3>
                  <button onClick={() => remove(sg)} className="text-red-400 text-xs">🗑️</button>
                </div>
                <div className="space-y-1 mb-3 min-h-[40px]">
                  {membresData.length === 0
                    ? <p className="text-xs text-gray-400">Aucun élève dans ce groupe</p>
                    : membresData.map(e => (
                      <div key={e.id} className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-orange-100 text-orange-700 text-[10px] font-black flex items-center justify-center">{String(e.name||'E')[0]}</span>
                        <span className="text-xs font-medium truncate">{e.name || e.email}</span>
                      </div>
                    ))
                  }
                </div>
                <Btn small variant="secondary" onClick={() => openMembres(sg)}>✏️ Gérer les membres ({(sg.membres||[]).length})</Btn>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={newOpen} title="Nouveau sous-groupe" onClose={() => setNewOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setNewOpen(false)}>Annuler</Btn><Btn onClick={create} disabled={!nom.trim()}>Créer</Btn></>}>
        <Field label="Nom du sous-groupe">
          <input className={inputCls} autoFocus value={nom} onChange={e => setNom(e.target.value)} placeholder="Ex : Avancés, Débutants, Groupe A…" />
        </Field>
      </Modal>

      <Modal open={membresOpen} title={`Membres — ${selected?.nom}`} onClose={() => setMembresOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setMembresOpen(false)}>Annuler</Btn><Btn onClick={saveMembres}>Enregistrer</Btn></>}>
        {eleves.length === 0
          ? <p className="text-sm text-gray-400">Aucun élève dans la halaqa pour le moment.</p>
          : (
            <div className="space-y-2">
              <p className="text-xs text-gray-500 mb-3">Cochez les élèves à inclure dans ce sous-groupe :</p>
              {eleves.map(e => (
                <label key={e.id} className="flex items-center gap-3 cursor-pointer p-2 rounded-xl hover:bg-gray-50">
                  <input type="checkbox" className="w-4 h-4 accent-orange-600" checked={membres.includes(e.id)} onChange={() => toggleMembre(e.id)} />
                  <span className="w-7 h-7 rounded-full bg-orange-100 text-orange-700 text-xs font-black flex items-center justify-center">{String(e.name||'E')[0]}</span>
                  <span className="font-medium text-sm">{e.name || e.email}</span>
                </label>
              ))}
            </div>
          )}
      </Modal>
    </div>
  );
}

/* ═══════════════════════════════════════════
   ACCESS PICKER — sous-groupes OU élèves individuels
═══════════════════════════════════════════ */
function AccessPicker({ sousGroupes, eleves, value, onChange }: {
  sousGroupes: Row[]; eleves: Row[]; value: string[]; onChange: (v: string[]) => void;
}) {
  const [mode, setMode] = useState<'sousgroupes' | 'individuel'>('sousgroupes');

  if (sousGroupes.length === 0 && eleves.length === 0) {
    return <p className="text-xs text-gray-400">Visible par tous les élèves de la halaqa.</p>;
  }

  return (
    <Field label="Accès" hint="Aucun coché = tous les élèves">
      {sousGroupes.length > 0 && eleves.length > 0 && (
        <div className="flex gap-2 mb-2">
          <button type="button" onClick={() => setMode('sousgroupes')}
            className={`text-xs px-3 py-1 rounded-full font-semibold border ${mode === 'sousgroupes' ? 'bg-orange-600 text-white border-orange-600' : 'bg-white'}`}>
            Par sous-groupe
          </button>
          <button type="button" onClick={() => setMode('individuel')}
            className={`text-xs px-3 py-1 rounded-full font-semibold border ${mode === 'individuel' ? 'bg-orange-600 text-white border-orange-600' : 'bg-white'}`}>
            Par élève
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(mode === 'sousgroupes' ? sousGroupes : eleves).map(item => {
          const on = value.includes(item.id);
          const label = mode === 'sousgroupes' ? item.nom : (item.name || item.email || 'Élève');
          return (
            <button type="button" key={item.id}
              onClick={() => onChange(on ? value.filter(x => x !== item.id) : [...value, item.id])}
              className={`text-xs rounded-full px-3 py-1 font-semibold border ${on ? 'bg-orange-600 text-white border-orange-600' : 'bg-white'}`}>
              {label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

/* ═══════════════════════════════════════════
   DOSSIERS
═══════════════════════════════════════════ */
function Dossiers({ groupeId, uid, eleves }: { groupeId: string; uid: string; eleves: Row[] }) {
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
    // Check if IDs are sous-groupes or élèves
    const sgNames = ids.map(id => sousGroupes.find(sg => sg.id === id)?.nom).filter(Boolean);
    const eleveNames = ids.map(id => eleves.find(e => e.id === id)?.name).filter(Boolean);
    return [...sgNames, ...eleveNames].join(', ') || 'Accès restreint';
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
        {loading ? <Loading /> : dossiers.length === 0
          ? <p className="text-sm text-gray-400">Aucun dossier. Créez-en un pour y déposer vos cours.</p>
          : (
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
        {current
          ? <DossierContent dossier={current} groupeId={groupeId} sousGroupes={sousGroupes} eleves={eleves} onDelete={() => remove(current)} accessLabel={accessLabel(current)} />
          : <Empty icon="📂" title="Choisissez un dossier" text="Ses ressources s'afficheront ici. Vous pourrez y déposer des PDF, audios, vidéos, images…" />}
      </div>

      <Modal open={newOpen} title="Nouveau dossier" onClose={() => setNewOpen(false)}
        footer={<><Btn variant="secondary" onClick={() => setNewOpen(false)}>Annuler</Btn><Btn onClick={create} disabled={!nom.trim()}>Créer</Btn></>}>
        <Field label="Nom du dossier"><input className={inputCls} autoFocus value={nom} onChange={e => setNom(e.target.value)} placeholder="Ex : Tajwid — leçon 3" /></Field>
        <AccessPicker sousGroupes={sousGroupes} eleves={eleves} value={access} onChange={setAccess} />
      </Modal>
    </div>
  );
}

/* ═══════════════════════════════════════════
   DOSSIER CONTENT
═══════════════════════════════════════════ */
function DossierContent({ dossier, groupeId, sousGroupes, eleves, onDelete, accessLabel }: {
  dossier: Row; groupeId: string; sousGroupes: Row[]; eleves: Row[]; onDelete: () => void; accessLabel: string;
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
          <Btn small variant="secondary" onClick={() => { setAccess(dossier.accessSousGroupes || []); setAccessOpen(true); }}>👁️ Accès</Btn>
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
        <AccessPicker sousGroupes={sousGroupes} eleves={eleves} value={access} onChange={setAccess} />
      </Modal>
    </div>
  );
}
