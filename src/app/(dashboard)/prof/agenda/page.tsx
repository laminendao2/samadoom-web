'use client';
import { useEffect, useState } from 'react';
import {
  collection, query, where, orderBy, onSnapshot, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { PageHeader, Btn, Field, inputCls, Modal, Notice, Loading } from '@/components/admin/ui';

type Row = { id: string; [k: string]: any };

const COLORS = [
  { hex: '#ea580c', label: 'Orange' },
  { hex: '#2563eb', label: 'Bleu' },
  { hex: '#16a34a', label: 'Vert' },
  { hex: '#7c3aed', label: 'Violet' },
  { hex: '#dc2626', label: 'Rouge' },
  { hex: '#0891b2', label: 'Cyan' },
];

function todayStr() { return new Date().toISOString().slice(0, 10); }

const MONTH_NAMES = ['', 'jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'aoû', 'sep', 'oct', 'nov', 'déc'];
function fmtDate(d: string) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  return `${parseInt(day)} ${MONTH_NAMES[parseInt(m)]} ${y}`;
}
function fmtDuree(min: number) {
  if (!min) return '';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), r = min % 60;
  return r ? `${h}h${r}` : `${h}h`;
}
function getDayName(dateStr: string) {
  if (!dateStr) return '';
  const days = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  return days[new Date(dateStr + 'T00:00:00').getDay()];
}
function getWeekDays(anchor: string): string[] {
  const days: string[] = [];
  const base = new Date(anchor + 'T00:00:00');
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

export default function AgendaPage() {
  const { user, profile } = useAuth();
  const uid = user?.uid || '';
  const roles = [...(profile?.roles ?? []), profile?.role ?? ''];
  const isTeacher = roles.some(r => ['professeur', 'admin', 'superadmin'].includes(r));

  const [events, setEvents] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [anchorDate, setAnchorDate] = useState(todayStr());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [titre, setTitre] = useState('');
  const [date, setDate] = useState(todayStr());
  const [heure, setHeure] = useState('09:00');
  const [duree, setDuree] = useState(60);
  const [description, setDescription] = useState('');
  const [couleur, setCouleur] = useState('#ea580c');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, 'agendaProf'), where('profUid', '==', uid), orderBy('date'), orderBy('heure'));
    return onSnapshot(q, s => {
      setEvents(s.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    }, () => setLoading(false));
  }, [uid]);

  const openNew = (d?: string) => {
    setEditing(null); setTitre(''); setDate(d || todayStr()); setHeure('09:00'); setDuree(60);
    setDescription(''); setCouleur('#ea580c'); setError(''); setModalOpen(true);
  };
  const openEdit = (e: Row) => {
    setEditing(e); setTitre(e.titre || ''); setDate(e.date || todayStr()); setHeure(e.heure || '09:00');
    setDuree(e.duree || 60); setDescription(e.description || ''); setCouleur(e.couleur || '#ea580c');
    setError(''); setModalOpen(true);
  };
  const save = async () => {
    if (!titre.trim()) { setError('Le titre est obligatoire.'); return; }
    if (!date) { setError('La date est obligatoire.'); return; }
    setSaving(true); setError('');
    try {
      const payload = { profUid: uid, titre: titre.trim(), date, heure, duree, description: description.trim(), couleur };
      if (editing) { await updateDoc(doc(db, 'agendaProf', editing.id), payload); }
      else { await addDoc(collection(db, 'agendaProf'), { ...payload, createdAt: serverTimestamp() }); }
      setModalOpen(false);
    } catch (e) { setError((e as Error).message); }
    setSaving(false);
  };
  const remove = async (e: Row) => {
    if (!confirm(`Supprimer « ${e.titre} » ?`)) return;
    await deleteDoc(doc(db, 'agendaProf', e.id));
    setModalOpen(false);
  };

  const weekDays = getWeekDays(anchorDate);
  const prevWeek = () => { const d = new Date(anchorDate + 'T00:00:00'); d.setDate(d.getDate() - 7); setAnchorDate(d.toISOString().slice(0, 10)); };
  const nextWeek = () => { const d = new Date(anchorDate + 'T00:00:00'); d.setDate(d.getDate() + 7); setAnchorDate(d.toISOString().slice(0, 10)); };
  const today = todayStr();

  if (!isTeacher) return <div className="p-8"><Notice kind="warn">Cette page est réservée aux professeurs.</Notice></div>;

  return (
    <div>
      <PageHeader title="Agenda" icon="📅" color="from-orange-700 to-orange-500">
        <Btn onClick={() => openNew()}>+ Nouvel événement</Btn>
      </PageHeader>
      <div className="max-w-5xl mx-auto px-4 md:px-8 py-6">
        <div className="flex items-center gap-3 mb-5">
          <button onClick={prevWeek} className="p-2 rounded-xl border bg-white hover:bg-gray-50 font-bold text-lg">‹</button>
          <button onClick={() => setAnchorDate(today)} className="text-sm font-semibold px-3 py-2 rounded-xl border bg-white hover:bg-gray-50">Aujourd&apos;hui</button>
          <button onClick={nextWeek} className="p-2 rounded-xl border bg-white hover:bg-gray-50 font-bold text-lg">›</button>
          <span className="text-sm text-gray-500 ml-1">{fmtDate(weekDays[0])} — {fmtDate(weekDays[6])}</span>
        </div>
        {loading ? <Loading /> : (
          <div className="grid grid-cols-7 gap-2 mb-6">
            {weekDays.map(d => {
              const dayEvents = events.filter(e => e.date === d).sort((a, b) => (a.heure||'').localeCompare(b.heure||''));
              const isToday = d === today;
              return (
                <div key={d} className={`min-h-[130px] rounded-xl border ${isToday ? 'border-orange-400 bg-orange-50' : 'bg-white'}`}>
                  <div className={`text-center py-2 border-b text-xs font-bold rounded-t-xl ${isToday ? 'bg-orange-600 text-white' : 'text-gray-500'}`}>
                    <div>{getDayName(d)}</div>
                    <div className="text-base">{parseInt(d.split('-')[2])}</div>
                  </div>
                  <div className="p-1 space-y-1">
                    {dayEvents.map(ev => (
                      <button key={ev.id} onClick={() => openEdit(ev)}
                        className="w-full text-left rounded-lg p-1.5 text-xs font-semibold text-white leading-tight"
                        style={{ backgroundColor: ev.couleur || '#ea580c' }}>
                        <div>{ev.heure}</div>
                        <div className="truncate">{ev.titre}</div>
                        {ev.duree ? <div className="opacity-80">{fmtDuree(ev.duree)}</div> : null}
                      </button>
                    ))}
                    <button onClick={() => openNew(d)} className="w-full text-center text-gray-300 hover:text-orange-500 text-xl leading-none mt-0.5">+</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="bg-white rounded-2xl border shadow-sm">
          <div className="p-4 border-b font-black text-gray-800">📋 Prochains événements</div>
          {events.filter(e => e.date >= today).length === 0
            ? <div className="p-6 text-center text-gray-400 text-sm">Aucun événement à venir. Cliquez sur + dans le calendrier ou sur « Nouvel événement ».</div>
            : (
              <ul className="divide-y">
                {events.filter(e => e.date >= today).slice(0, 20).map(ev => (
                  <li key={ev.id} className="flex items-center gap-3 p-4">
                    <div className="w-1 h-12 rounded-full flex-shrink-0" style={{ backgroundColor: ev.couleur || '#ea580c' }} />
                    <div className="w-14 text-center flex-shrink-0">
                      <div className="text-xs text-gray-400">{getDayName(ev.date)}</div>
                      <div className="font-black text-sm">{parseInt(ev.date?.split('-')[2]||'0')}</div>
                      <div className="text-xs text-gray-400">{MONTH_NAMES[parseInt(ev.date?.slice(5,7)||'0')]}</div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold truncate">{ev.titre}</p>
                      <p className="text-xs text-gray-500">{ev.heure}{ev.duree ? ` · ${fmtDuree(ev.duree)}` : ''}</p>
                      {ev.description && <p className="text-xs text-gray-400 truncate">{ev.description}</p>}
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                      <button onClick={() => openEdit(ev)} className="text-blue-600 text-xs font-bold">Modifier</button>
                      <button onClick={() => remove(ev)} className="text-red-500 text-xs font-bold">Supprimer</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
      <Modal open={modalOpen} title={editing ? "Modifier l'événement" : 'Nouvel événement'} onClose={() => setModalOpen(false)}
        footer={
          <>
            {editing && <Btn variant="ghost" onClick={() => editing && remove(editing)}>Supprimer</Btn>}
            <div className="flex-1" />
            <Btn variant="secondary" onClick={() => setModalOpen(false)}>Annuler</Btn>
            <Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
          </>
        }>
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Titre *">
          <input className={inputCls} autoFocus value={titre} onChange={e => setTitre(e.target.value)} placeholder="Ex : Cours de Tajwid" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date *"><input className={inputCls} type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Field label="Heure"><input className={inputCls} type="time" value={heure} onChange={e => setHeure(e.target.value)} /></Field>
        </div>
        <Field label={`Durée : ${fmtDuree(duree)}`}>
          <input type="range" min={15} max={240} step={15} value={duree} onChange={e => setDuree(Number(e.target.value))} className="w-full accent-orange-600" />
          <div className="flex justify-between text-xs text-gray-400 mt-1"><span>15 min</span><span>4h</span></div>
        </Field>
        <Field label="Description (optionnel)">
          <textarea className={`${inputCls} min-h-[70px]`} value={description} onChange={e => setDescription(e.target.value)} placeholder="Notes, lieu…" />
        </Field>
        <Field label="Couleur">
          <div className="flex gap-2">
            {COLORS.map(c => (
              <button key={c.hex} type="button" onClick={() => setCouleur(c.hex)}
                className={`w-8 h-8 rounded-full border-2 transition-transform ${couleur === c.hex ? 'border-gray-800 scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c.hex }} title={c.label} />
            ))}
          </div>
        </Field>
      </Modal>
    </div>
  );
}
