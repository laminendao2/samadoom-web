'use client';
/**
 * Classe vidéo du professeur depuis l'ordinateur.
 * Même salle que l'application mobile : videoRooms/{uid du prof} + canal Agora.
 * Les élèves rejoignent depuis l'app (carte « Cours vidéo ») sans rien changer.
 * Partage d'écran : 2e connexion Agora qui publie l'écran, uid écrit dans profScreenUid
 * (exactement comme le fait l'app mobile).
 * Invitation / Salle d'attente :
 *  - invitedEleves[] : UIDs invités (vide = tout le monde peut rejoindre)
 *  - waitingRoom[]   : élèves qui demandent à entrer
 *  - acceptedEleves[]: élèves acceptés par le prof
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, setDoc, updateDoc, deleteDoc, getDoc, serverTimestamp, collection, query, where, onSnapshot, arrayUnion } from 'firebase/firestore';
import type {
  IAgoraRTCClient, IAgoraRTCRemoteUser, ICameraVideoTrack, IMicrophoneAudioTrack, ILocalVideoTrack, ILocalAudioTrack,
  IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';
import { db, auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { AGORA_APP_ID } from '@/lib/agora';
import { PageHeader, Btn, Field, inputCls, Notice } from '@/components/admin/ui';

const genChannelName = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let n = 'sd';
  for (let i = 0; i < 16; i++) n += chars[Math.floor(Math.random() * chars.length)];
  return n;
};
const genUid = () => Math.floor(Math.random() * 2000000000) + 1;

const TOKEN_ERRORS: Record<string, string> = {
  subscription_required: 'Un abonnement actif est nécessaire pour démarrer un cours vidéo.',
  unauthenticated: 'Session expirée : reconnectez-vous puis réessayez.',
  forbidden: "Seul un professeur peut démarrer un cours.",
};
async function fetchProfToken(channel: string, uid: number): Promise<string> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error(TOKEN_ERRORS.unauthenticated);
  const res = await fetch(`/api/agora/token?channel=${channel}&uid=${uid}&as=prof`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    const code = String(data?.code || '');
    throw new Error(TOKEN_ERRORS[code] || data?.error || `Impossible de récupérer le token vidéo (${res.status}).`);
  }
  return data.token as string;
}

type AgoraNS = typeof import('agora-rtc-sdk-ng').default;

function RemoteTile({ videoTrack, hasAudio, label }: { videoTrack?: IRemoteVideoTrack; hasAudio: boolean; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && videoTrack) {
      videoTrack.play(ref.current);
    }
    return () => { try { videoTrack?.stop(); } catch {} };
  }, [videoTrack]);
  return (
    <div className="relative bg-gray-800 rounded-xl overflow-hidden aspect-video">
      <div ref={ref} className="absolute inset-0" />
      {!videoTrack && <div className="absolute inset-0 flex items-center justify-center text-4xl">👤</div>}
      <span className="absolute bottom-1 left-1 text-[11px] bg-black/50 text-white rounded px-1.5">{label}{hasAudio ? '' : ' 🔇'}</span>
    </div>
  );
}

export default function ProfVideoPage() {
  const { user, profile } = useAuth();
  const uid = user?.uid || '';
  const roles = [...(profile?.roles ?? []), profile?.role ?? ''];
  const isTeacher = roles.includes('professeur') || roles.includes('admin') || roles.includes('superadmin');

  const [coursNom, setCoursNom] = useState('Cours');
  const [phase, setPhase] = useState<'lobby' | 'joining' | 'live'>('lobby');
  const [error, setError] = useState('');
  const [remotes, setRemotes] = useState<IAgoraRTCRemoteUser[]>([]);
  const [remoteVideoTracks, setRemoteVideoTracks] = useState<Map<number, IRemoteVideoTrack>>(new Map());
  const [remoteHasAudio, setRemoteHasAudio] = useState<Set<number>>(new Set());
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [controls, setControls] = useState({ muteAllAudio: false, muteAllVideo: false });
  const [elapsed, setElapsed] = useState(0);
  const [groupeEleves, setGroupeEleves] = useState<{id:string;name?:string;email?:string}[]>([]);
  const [groupeCode, setGroupeCode] = useState('');
  const [selectedEleves, setSelectedEleves] = useState<Set<string>>(new Set());
  const [waitingRoom, setWaitingRoom] = useState<{uid:string;name?:string}[]>([]);

  const AgoraRef = useRef<AgoraNS | null>(null);
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const screenClientRef = useRef<IAgoraRTCClient | null>(null);
  const micRef = useRef<IMicrophoneAudioTrack | null>(null);
  const camRef = useRef<ICameraVideoTrack | null>(null);
  const screenTracksRef = useRef<(ILocalVideoTrack | ILocalAudioTrack)[]>([]);
  const screenUidRef = useRef<number | null>(null);
  const channelRef = useRef<string>('');
  const localRef = useRef<HTMLDivElement>(null);
  const screenPreviewRef = useRef<HTMLDivElement>(null);
  const startedRef = useRef<number>(0);
  const liveRef = useRef(false);

  // Charger les élèves de la halaqa
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(query(collection(db, 'groupes'), where('profUid', '==', uid)), s => {
      if (s.empty) return;
      const g = { id: s.docs[0].id, ...s.docs[0].data() } as any;
      setGroupeCode(g.code || '');
      return onSnapshot(query(collection(db, 'users'), where('groupeId', '==', g.id)), us => {
        setGroupeEleves(us.docs.map(d => ({ id: d.id, name: d.data().name, email: d.data().email })));
      }, () => {});
    }, () => {});
  }, [uid]);

  // Écouter la salle d'attente en direct
  useEffect(() => {
    if (phase !== 'live' || !uid) return;
    return onSnapshot(doc(db, 'videoRooms', uid), snap => {
      if (snap.exists()) setWaitingRoom(snap.data().waitingRoom || []);
    });
  }, [phase, uid]);

  // Une salle existe déjà (lancée depuis le téléphone) ?
  const [existing, setExisting] = useState<boolean>(false);
  useEffect(() => {
    if (!uid) return;
    getDoc(doc(db, 'videoRooms', uid)).then(s => setExisting(s.exists() && !!s.data()?.active)).catch(() => {});
  }, [uid]);

  useEffect(() => {
    if (phase !== 'live') return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedRef.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const refreshRemotes = useCallback(() => {
    const c = clientRef.current;
    if (!c) return;
    setRemotes(c.remoteUsers.filter(u => u.uid !== screenUidRef.current));
  }, []);

  const stopShare = useCallback(async () => {
    const tracks = screenTracksRef.current;
    screenTracksRef.current = [];
    tracks.forEach(t => { try { t.stop(); t.close(); } catch {} });
    const sc = screenClientRef.current;
    screenClientRef.current = null;
    screenUidRef.current = null;
    if (sc) { try { await sc.leave(); } catch {} }
    setSharing(false);
    if (liveRef.current && uid) { try { await updateDoc(doc(db, 'videoRooms', uid), { profScreenUid: null }); } catch {} }
  }, [uid]);

  const cleanup = useCallback(async (removeRoom: boolean) => {
    liveRef.current = false;
    await stopShare();
    [micRef.current, camRef.current].forEach(t => { try { t?.stop(); t?.close(); } catch {} });
    micRef.current = null; camRef.current = null;
    const c = clientRef.current; clientRef.current = null;
    if (c) { try { c.removeAllListeners(); await c.leave(); } catch {} }
    if (removeRoom && uid) { try { await deleteDoc(doc(db, 'videoRooms', uid)); } catch {} }
    setRemotes([]);
    setRemoteVideoTracks(new Map());
    setRemoteHasAudio(new Set());
  }, [stopShare, uid]);

  // Fermer l'onglet = fin du cours
  useEffect(() => {
    const onUnload = () => { if (liveRef.current) cleanup(true); };
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('beforeunload', onUnload); if (liveRef.current) cleanup(true); };
  }, [cleanup]);

  // Accepter / Refuser un élève de la salle d'attente
  const acceptEleve = async (eUid: string, eName?: string) => {
    try {
      await updateDoc(doc(db, 'videoRooms', uid), {
        waitingRoom: waitingRoom.filter(e => e.uid !== eUid),
        acceptedEleves: arrayUnion(eUid),
      });
    } catch {}
  };
  const refuseEleve = async (eUid: string) => {
    try {
      await updateDoc(doc(db, 'videoRooms', uid), {
        waitingRoom: waitingRoom.filter(e => e.uid !== eUid),
      });
    } catch {}
  };

  const toggleSelectEleve = (id: string) => {
    setSelectedEleves(prev => {
      const s = new Set(prev);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });
  };

  const start = async () => {
    if (!uid) return;
    setError(''); setPhase('joining');
    try {
      const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
      AgoraRTC.setLogLevel(3);
      AgoraRef.current = AgoraRTC;
      const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      clientRef.current = client;
      client.on('user-published', async (u, mediaType) => {
        if (u.uid === screenUidRef.current) return;
        await client.subscribe(u, mediaType);
        if (mediaType === 'audio') {
          u.audioTrack?.play();
          setRemoteHasAudio(prev => new Set(prev).add(u.uid as number));
        }
        if (mediaType === 'video' && u.videoTrack) {
          setRemoteVideoTracks(prev => new Map(prev).set(u.uid as number, u.videoTrack!));
        }
        refreshRemotes();
      });
      client.on('user-unpublished', (u, mediaType) => {
        if (mediaType === 'video') {
          setRemoteVideoTracks(prev => { const m = new Map(prev); m.delete(u.uid as number); return m; });
        }
        if (mediaType === 'audio') {
          setRemoteHasAudio(prev => { const s = new Set(prev); s.delete(u.uid as number); return s; });
        }
        refreshRemotes();
      });
      client.on('user-joined', refreshRemotes);
      client.on('user-left', (u) => {
        setRemoteVideoTracks(prev => { const m = new Map(prev); m.delete(u.uid as number); return m; });
        setRemoteHasAudio(prev => { const s = new Set(prev); s.delete(u.uid as number); return s; });
        refreshRemotes();
      });

      const channelName = genChannelName();
      channelRef.current = channelName;
      const localUid = genUid();
      const agoraToken = await fetchProfToken(channelName, localUid);
      await client.join(AGORA_APP_ID, channelName, agoraToken, localUid);

      let mic: IMicrophoneAudioTrack | null = null;
      let cam: ICameraVideoTrack | null = null;
      try { mic = await AgoraRTC.createMicrophoneAudioTrack(); } catch { setMicOn(false); }
      try { cam = await AgoraRTC.createCameraVideoTrack({ encoderConfig: '720p_1' }); } catch { setCamOn(false); }
      micRef.current = mic; camRef.current = cam;
      const pub = [mic, cam].filter(Boolean) as (IMicrophoneAudioTrack | ICameraVideoTrack)[];
      if (pub.length) await client.publish(pub);

      await setDoc(doc(db, 'videoRooms', uid), {
        active: true, mode: 'agora', channelName, profAgoraUid: localUid, profScreenUid: null,
        creneauId: null, profUid: uid, profNom: profile?.name || 'Professeur', coursNom: coursNom.trim() || 'Cours',
        startedAt: serverTimestamp(), controls: { muteAllAudio: false, muteAllVideo: false },
        invitedEleves: selectedEleves.size > 0 ? [...selectedEleves] : [],
        waitingRoom: [], acceptedEleves: [],
      });
      liveRef.current = true;
      startedRef.current = Date.now();
      setControls({ muteAllAudio: false, muteAllVideo: false });
      setPhase('live');
      if (!mic || !cam) setError(!mic && !cam ? "Caméra et micro inaccessibles : autorisez-les dans le navigateur (icône 🔒 de la barre d'adresse)." : !cam ? "Caméra inaccessible — vous restez en audio." : "Micro inaccessible.");
    } catch (e) {
      await cleanup(true);
      setPhase('lobby');
      setError(`Impossible de démarrer : ${(e as Error).message}`);
    }
  };

  // Afficher sa propre caméra
  useEffect(() => {
    if (phase === 'live' && camRef.current && localRef.current) camRef.current.play(localRef.current);
  }, [phase, camOn, sharing]);
  // Aperçu de l'écran partagé
  useEffect(() => {
    const v = screenTracksRef.current[0] as ILocalVideoTrack | undefined;
    if (sharing && v && screenPreviewRef.current) v.play(screenPreviewRef.current, { fit: 'contain' });
  }, [sharing]);

  const toggleMic = async () => { const t = micRef.current; if (!t) return; await t.setMuted(micOn); setMicOn(!micOn); };
  const toggleCam = async () => { const t = camRef.current; if (!t) return; await t.setMuted(camOn); setCamOn(!camOn); };

  const startShare = async () => {
    const AgoraRTC = AgoraRef.current;
    if (!AgoraRTC || !uid || sharing) return;
    setError('');
    try {
      const created = await AgoraRTC.createScreenVideoTrack({ encoderConfig: '1080p_1', optimizationMode: 'detail' }, 'auto');
      const tracks = (Array.isArray(created) ? created : [created]) as (ILocalVideoTrack | ILocalAudioTrack)[];
      screenTracksRef.current = tracks;
      const video = tracks[0] as ILocalVideoTrack;
      video.on('track-ended', () => { stopShare(); });
      const sc = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
      screenClientRef.current = sc;
      const sUid = genUid();
      screenUidRef.current = sUid;
      const scToken = await fetchProfToken(channelRef.current, sUid);
      await sc.join(AGORA_APP_ID, channelRef.current, scToken, sUid);
      await sc.publish(tracks);
      await updateDoc(doc(db, 'videoRooms', uid), { profScreenUid: sUid });
      setSharing(true);
    } catch (e) {
      await stopShare();
      const name = (e as { name?: string; code?: string }).code || (e as Error).name;
      if (!String(name).includes('PERMISSION_DENIED') && !String((e as Error).message).toLowerCase().includes('permission'))
        setError(`Partage d'écran impossible : ${(e as Error).message}`);
    }
  };

  const setControl = async (key: 'muteAllAudio' | 'muteAllVideo', value: boolean) => {
    setControls(c => ({ ...c, [key]: value }));
    try { await updateDoc(doc(db, 'videoRooms', uid), { [`controls.${key}`]: value }); }
    catch { setControls(c => ({ ...c, [key]: !value })); }
  };

  const end = async () => { await cleanup(true); setPhase('lobby'); setSharing(false); setMicOn(true); setCamOn(true); setElapsed(0); setWaitingRoom([]); };

  if (profile && !isTeacher) return <div className="p-8"><Notice kind="warn">Cette page est réservée aux professeurs.</Notice></div>;

  /* ── LOBBY ─────────────────────────────────────────────────────── */
  if (phase !== 'live') {
    return (
      <div>
        <PageHeader title="Classe vidéo" icon="🎥" subtitle="Faites cours depuis l'ordinateur — vos élèves rejoignent depuis l'application" color="from-red-800 to-red-600" />
        <div className="max-w-xl mx-auto px-4 py-8 space-y-4">
          {error && <Notice kind="error">{error}</Notice>}
          {existing && <Notice kind="warn">Un cours est déjà ouvert (peut-être depuis votre téléphone). En démarrer un ici le remplacera : les élèves seront basculés sur celui-ci.</Notice>}
          <div className="bg-white rounded-2xl border shadow-sm p-6 space-y-4">
            <Field label="Nom du cours"><input className={inputCls} value={coursNom} onChange={e => setCoursNom(e.target.value)} /></Field>
            <ul className="text-sm text-gray-600 space-y-1">
              <li>🎓 Vos élèves cliquent sur <b>« Cours vidéo »</b> dans l'application.</li>
              <li>🖥️ Vous pourrez <b>partager votre écran</b> (une fenêtre, un onglet ou tout l'écran).</li>
              <li>🔇 Vous pouvez couper les micros / caméras de tous les élèves.</li>
            </ul>

            {/* Sélection des élèves à inviter */}
            {groupeEleves.length > 0 && (
              <div className="border-t pt-4 space-y-2">
                <p className="text-sm font-bold text-gray-700">🎯 Inviter des élèves spécifiques</p>
                <p className="text-xs text-gray-400">Si vous ne sélectionnez personne, tous les élèves de la halaqa peuvent rejoindre librement.</p>
                <div className="space-y-1 max-h-44 overflow-y-auto rounded-xl border p-2 bg-gray-50">
                  {groupeEleves.map(e => (
                    <label key={e.id} className="flex items-center gap-2.5 cursor-pointer hover:bg-white p-1.5 rounded-lg transition-colors">
                      <input
                        type="checkbox"
                        checked={selectedEleves.has(e.id)}
                        onChange={() => toggleSelectEleve(e.id)}
                        className="w-4 h-4 accent-orange-500"
                      />
                      <span className="w-7 h-7 rounded-full bg-orange-100 text-orange-700 text-xs font-black flex items-center justify-center shrink-0">
                        {String(e.name || e.email || '?')[0].toUpperCase()}
                      </span>
                      <span className="text-sm text-gray-700">{e.name || e.email}</span>
                    </label>
                  ))}
                </div>
                {selectedEleves.size > 0 ? (
                  <p className="text-xs text-orange-600 font-semibold">✓ {selectedEleves.size} élève{selectedEleves.size > 1 ? 's' : ''} sélectionné{selectedEleves.size > 1 ? 's' : ''} — les autres devront demander à entrer</p>
                ) : (
                  <p className="text-xs text-gray-400">Aucune sélection → cours ouvert à toute la halaqa</p>
                )}
              </div>
            )}

            <Btn onClick={start} disabled={phase === 'joining' || !uid}>{phase === 'joining' ? 'Connexion…' : '▶ Démarrer le cours'}</Btn>
          </div>
          <p className="text-xs text-gray-400 text-center">Conseil : Chrome ou Edge. Autorisez la caméra et le micro quand le navigateur le demande.</p>
        </div>
      </div>
    );
  }

  /* ── LIVE ───────────────────────────────────────────────────────── */
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');

  return (
    <div className="min-h-screen bg-gray-900 text-white flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6 pt-16 md:pt-4 pb-3 border-b border-white/10">
        <div>
          <p className="font-black text-lg">🔴 {coursNom || 'Cours'}</p>
          <p className="text-xs text-white/50">{mm}:{ss} · {remotes.length} élève{remotes.length > 1 ? 's' : ''} connecté{remotes.length > 1 ? 's' : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button onClick={() => setControl('muteAllAudio', !controls.muteAllAudio)} className={`rounded-lg px-3 py-2 font-bold ${controls.muteAllAudio ? 'bg-amber-500' : 'bg-white/10'}`}>
            {controls.muteAllAudio ? '🔇 Micros élèves coupés' : '🎙️ Couper micros élèves'}
          </button>
          <button onClick={() => setControl('muteAllVideo', !controls.muteAllVideo)} className={`rounded-lg px-3 py-2 font-bold ${controls.muteAllVideo ? 'bg-amber-500' : 'bg-white/10'}`}>
            {controls.muteAllVideo ? '🚫 Caméras élèves coupées' : '📷 Couper caméras élèves'}
          </button>
        </div>
      </div>
      {error && <div className="px-4 pt-3"><Notice kind="warn">{error}</Notice></div>}

      <div className="flex-1 p-4 md:p-6 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {sharing ? (
            <div className="relative bg-black rounded-2xl overflow-hidden aspect-video">
              <div ref={screenPreviewRef} className="absolute inset-0" />
              <span className="absolute top-2 left-2 text-xs bg-red-600 rounded px-2 py-0.5 font-bold">🖥️ Votre écran est partagé</span>
            </div>
          ) : (
            <div className="relative bg-gray-800 rounded-2xl overflow-hidden aspect-video">
              <div ref={localRef} className="absolute inset-0" />
              {(!camOn || !camRef.current) && <div className="absolute inset-0 flex items-center justify-center text-6xl">👨‍🏫</div>}
              <span className="absolute bottom-2 left-2 text-xs bg-black/50 rounded px-2 py-0.5">Vous {micOn ? '' : '🔇'}</span>
            </div>
          )}
          {sharing && camRef.current && (
            <div className="relative bg-gray-800 rounded-xl overflow-hidden w-48 aspect-video">
              <div ref={localRef} className="absolute inset-0" />
              <span className="absolute bottom-1 left-1 text-[10px] bg-black/50 rounded px-1">Vous</span>
            </div>
          )}
        </div>

        {/* Panneau droite : élèves + salle d'attente */}
        <div className="space-y-4">
          <div>
            <p className="text-xs uppercase font-bold text-white/40 mb-2">Élèves</p>
            {remotes.length === 0
              ? (
                <div>
                  <p className="text-sm text-white/40 mb-3">En attente des élèves…</p>
                  {groupeEleves.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-white/30 mb-1">Halaqa :</p>
                      {groupeEleves.map(e => (
                        <div key={e.id} className="flex items-center gap-2 opacity-40">
                          <span className="w-5 h-5 rounded-full bg-white/10 text-white/60 text-[9px] font-black flex items-center justify-center">{String(e.name||e.email||'?')[0]}</span>
                          <span className="text-xs">{e.name || e.email}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
              : (
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
                  {remotes.map((u, i) => (
                    <RemoteTile
                      key={String(u.uid)}
                      videoTrack={remoteVideoTracks.get(u.uid as number)}
                      hasAudio={remoteHasAudio.has(u.uid as number)}
                      label={`Élève ${i + 1}`}
                    />
                  ))}
                </div>
              )}
          </div>

          {/* Salle d'attente */}
          {waitingRoom.length > 0 && (
            <div className="border border-amber-500/50 rounded-xl p-3 bg-amber-500/10">
              <p className="text-xs font-bold text-amber-400 mb-2 flex items-center gap-1.5">
                <span className="inline-flex w-4 h-4 rounded-full bg-amber-500 text-black text-[9px] font-black items-center justify-center">{waitingRoom.length}</span>
                🚪 Salle d'attente
              </p>
              <div className="space-y-2">
                {waitingRoom.map(e => (
                  <div key={e.uid} className="flex items-center justify-between gap-2 bg-white/5 rounded-lg p-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-amber-500/30 text-amber-300 text-[9px] font-black flex items-center justify-center shrink-0">
                        {String(e.name || '?')[0].toUpperCase()}
                      </span>
                      <span className="text-xs text-white/80 truncate">{e.name || e.uid.slice(0,8)}</span>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        onClick={() => acceptEleve(e.uid, e.name)}
                        className="text-xs bg-green-600 hover:bg-green-500 rounded-lg px-2.5 py-1.5 font-bold transition-colors"
                        title="Accepter"
                      >✓ Accepter</button>
                      <button
                        onClick={() => refuseEleve(e.uid)}
                        className="text-xs bg-red-700 hover:bg-red-600 rounded-lg px-2.5 py-1.5 font-bold transition-colors"
                        title="Refuser"
                      >✗</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="sticky bottom-0 bg-gray-900/95 border-t border-white/10 px-4 py-3 flex flex-wrap justify-center gap-3 pb-20 md:pb-3">
        <button onClick={toggleMic} disabled={!micRef.current} className={`rounded-full px-5 py-3 font-bold ${micOn ? 'bg-white/10' : 'bg-red-600'} disabled:opacity-40`}>{micOn ? '🎙️ Micro' : '🔇 Micro coupé'}</button>
        <button onClick={toggleCam} disabled={!camRef.current} className={`rounded-full px-5 py-3 font-bold ${camOn ? 'bg-white/10' : 'bg-red-600'} disabled:opacity-40`}>{camOn ? '📷 Caméra' : '🚫 Caméra coupée'}</button>
        <button onClick={sharing ? stopShare : startShare} className={`rounded-full px-5 py-3 font-bold ${sharing ? 'bg-amber-500' : 'bg-blue-600'}`}>{sharing ? "⏹ Arrêter le partage" : "🖥️ Partager l’écran"}</button>
        <button onClick={end} className="rounded-full px-5 py-3 font-bold bg-red-700">📞 Terminer le cours</button>
      </div>
    </div>
  );
}
