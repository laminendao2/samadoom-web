'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';

type Plan = 'semaine' | 'mensuel' | 'premium_mensuel' | 'annuel' | 'premium_annuel';
interface Settings {
  enabled: boolean; endDate: string | null;
  amounts: Record<Plan, number>;
  monthlyCapPerReferrer: number; holdDays: number;
  secondHalfWindowDays: { weekly: number; monthly: number };
  annualStayDays: number;
  freeProWeek: { enabled: boolean; maxPerMonth: number };
  withdraw: { minAmount: number; scheduleDays: number[]; earlyFeePercent: number; earlyWindowDays: number; manualApproval: boolean };
}
interface Wd { id: string; userId: string; amount: number; fee?: number; net?: number; phone: string; operator: string; createdAt: string }

const PLAN_LABELS: Record<Plan, string> = {
  semaine: 'Hebdomadaire (500)', mensuel: 'Pro mensuel (1 500)', premium_mensuel: 'Premium mensuel (3 000)',
  annuel: 'Pro annuel (15 000)', premium_annuel: 'Premium annuel (24 000)',
};
const box: React.CSSProperties = { background: 'white', border: '1px solid #e5e7eb', borderRadius: 14, padding: 18, marginBottom: 16 };
const inp: React.CSSProperties = { padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 8, width: 130 };

export default function ReferralBonusAdminPage() {
  const { user } = useAuth();
  const [s, setS] = useState<Settings | null>(null);
  const [wds, setWds] = useState<Wd[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [recipients, setRecipients] = useState<number | null>(null);
  const [annTitle, setAnnTitle] = useState('🎁 Bonus de parrainage');
  const [annBody, setAnnBody] = useState('');
  const [annMsg, setAnnMsg] = useState('');
  const [ai, setAi] = useState<{ enforce: boolean; free: number; pro: number; premium: number } | null>(null);
  const [aiMsg, setAiMsg] = useState('');

  const call = useCallback(async (url: string, init?: RequestInit) => {
    const token = await user!.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) } });
  }, [user]);

  const load = useCallback(async () => {
    if (!user) return;
    const [a, b] = await Promise.all([call('/api/superadmin/referral-bonus-settings'), call('/api/superadmin/withdrawals')]);
    if (a.ok) setS(await a.json()); else setMsg('Accès refusé ou erreur de chargement');
    if (b.ok) setWds((await b.json()).items ?? []);
    const q = await call('/api/superadmin/ai-quota');
    if (q.ok) setAi(await q.json());
    const c = await call('/api/superadmin/announce-bonus');
    if (c.ok) setRecipients((await c.json()).recipients ?? null);
  }, [user, call]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!s) return; setBusy(true); setMsg('');
    const r = await call('/api/superadmin/referral-bonus-settings', { method: 'POST', body: JSON.stringify(s) });
    const d = await r.json(); setBusy(false);
    if (r.ok) { setS(d.settings); setMsg('✅ Réglages enregistrés (effet sur les prochains paiements uniquement)'); } else setMsg(d.error ?? 'Erreur');
  };
  const decide = async (id: string, action: 'paid' | 'reject') => {
    if (!confirm(action === 'paid' ? 'Confirmer : vous avez envoyé l’argent à cette personne ?' : 'Refuser et rembourser le solde ?')) return;
    const r = await call('/api/superadmin/withdrawals', { method: 'POST', body: JSON.stringify({ id, action }) });
    if (r.ok) load(); else setMsg((await r.json()).error ?? 'Erreur');
  };

  const defaultBody = (st: Settings) => {
    const max = Math.max(...Object.values(st.amounts)).toLocaleString('fr-FR');
    const end = st.endDate ? new Date(st.endDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : null;
    return `Parrainez vos proches et gagnez jusqu'à ${max} FCFA par filleul${end ? ` — offre jusqu'au ${end}` : ''}. Détails dans Parrainage sur samadoom.com`;
  };
  const saveAi = async () => {
    if (!ai) return; setAiMsg('Enregistrement…');
    const r = await call('/api/superadmin/ai-quota', { method: 'POST', body: JSON.stringify(ai) });
    const d = await r.json();
    if (r.ok) { setAi(d.settings); setAiMsg('✅ Enregistré'); } else setAiMsg(d.error ?? 'Erreur');
  };
  const announce = async (testOnly: boolean) => {
    const body = annBody || (s ? defaultBody(s) : '');
    if (!testOnly && !confirm(`Envoyer cette notification à ${recipients ?? '?'} appareils ? Cette action est irréversible.`)) return;
    setAnnMsg('Envoi…');
    const r = await call('/api/superadmin/announce-bonus', { method: 'POST', body: JSON.stringify({ title: annTitle, body, testOnly }) });
    const d = await r.json();
    setAnnMsg(r.ok ? `✅ ${testOnly ? 'Test envoyé' : 'Annonce envoyée'} : ${d.sent} réussi(s), ${d.failed} échec(s)` : (d.error ?? 'Erreur'));
  };

  if (!s) return <div style={{ padding: 32 }}>{msg || 'Chargement…'}</div>;
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch });
  const n = (v: string) => Math.max(0, Math.round(Number(v) || 0));

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', padding: 20 }}>
      <Link href="/superadmin/referrals" style={{ color: '#2563eb', fontSize: 14 }}>← Parrainage</Link>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '10px 0 16px' }}>🎁 Bonus de parrainage direct</h1>

      <div style={box}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>
          <input type="checkbox" checked={s.enabled} onChange={e => set({ enabled: e.target.checked })} />
          Bonus {s.enabled ? 'ACTIVÉ' : 'désactivé'} (paiements web PayDunya uniquement, 1 seul bonus par filleul)
        </label>
        <p style={{ margin: '10px 0 0', fontSize: 13 }}>Fin de la promotion :{' '}
          <input type="date" style={inp} value={s.endDate ? s.endDate.slice(0, 10) : ''}
            onChange={e => set({ endDate: e.target.value ? new Date(e.target.value + 'T23:59:59Z').toISOString() : null })} /> (vide = sans fin)
        </p>
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 16, margin: '0 0 10px' }}>Bonus total par plan (FCFA, remplace les 10 % du premier paiement)</h2>
        {(Object.keys(PLAN_LABELS) as Plan[]).map(p => (
          <p key={p} style={{ margin: '6px 0', fontSize: 14 }}>
            <span style={{ display: 'inline-block', width: 210 }}>{PLAN_LABELS[p]}</span>
            <input style={inp} type="number" min={0} value={s.amounts[p]} onChange={e => set({ amounts: { ...s.amounts, [p]: n(e.target.value) } })} />
          </p>
        ))}
        <p style={{ margin: '12px 0 4px', fontSize: 14 }}>
          Plafond mensuel par parrain : <input style={inp} type="number" min={0} value={s.monthlyCapPerReferrer} onChange={e => set({ monthlyCapPerReferrer: n(e.target.value) })} /> FCFA (0 = illimité)
        </p>
        <p style={{ margin: '4px 0', fontSize: 14 }}>
          1re moitié retirable après <input style={{ ...inp, width: 70 }} type="number" min={0} value={s.holdDays} onChange={e => set({ holdDays: n(e.target.value) })} /> jours
        </p>
        <p style={{ margin: '4px 0', fontSize: 14 }}>
          2e moitié (mensuel) : le filleul doit repayer sous <input style={{ ...inp, width: 70 }} type="number" min={1} value={s.secondHalfWindowDays.monthly} onChange={e => set({ secondHalfWindowDays: { ...s.secondHalfWindowDays, monthly: n(e.target.value) } })} /> jours ; hebdomadaire :{' '}
          <input style={{ ...inp, width: 70 }} type="number" min={1} value={s.secondHalfWindowDays.weekly} onChange={e => set({ secondHalfWindowDays: { ...s.secondHalfWindowDays, weekly: n(e.target.value) } })} /> jours ; annuel : après{' '}
          <input style={{ ...inp, width: 70 }} type="number" min={1} value={s.annualStayDays} onChange={e => set({ annualStayDays: n(e.target.value) })} /> jours
        </p>
        <p style={{ margin: '10px 0 0', fontSize: 14 }}>
          <label><input type="checkbox" checked={s.freeProWeek.enabled} onChange={e => set({ freeProWeek: { ...s.freeProWeek, enabled: e.target.checked } })} /> 1 semaine Pro offerte au parrain (premier paiement du filleul), max{' '}</label>
          <input style={{ ...inp, width: 70 }} type="number" min={0} value={s.freeProWeek.maxPerMonth} onChange={e => set({ freeProWeek: { ...s.freeProWeek, maxPerMonth: n(e.target.value) } })} /> par mois et par parrain
        </p>
      </div>

      <div style={box}>
        <h2 style={{ fontSize: 16, margin: '0 0 10px' }}>Retraits</h2>
        <p style={{ margin: '4px 0', fontSize: 14 }}>Minimum : <input style={inp} type="number" min={100} value={s.withdraw.minAmount} onChange={e => set({ withdraw: { ...s.withdraw, minAmount: n(e.target.value) } })} /> FCFA</p>
        <p style={{ margin: '4px 0', fontSize: 14 }}>Jours de paiement gratuits (du mois) : <input style={inp} value={s.withdraw.scheduleDays.join(',')} onChange={e => set({ withdraw: { ...s.withdraw, scheduleDays: e.target.value.split(',').map(x => n(x)).filter(x => x >= 1 && x <= 28) } })} /></p>
        <p style={{ margin: '4px 0', fontSize: 14 }}>Frais anticipé : <input style={{ ...inp, width: 70 }} type="number" min={0} max={50} value={s.withdraw.earlyFeePercent} onChange={e => set({ withdraw: { ...s.withdraw, earlyFeePercent: n(e.target.value) } })} /> % si hors date ou moins de{' '}
          <input style={{ ...inp, width: 70 }} type="number" min={0} value={s.withdraw.earlyWindowDays} onChange={e => set({ withdraw: { ...s.withdraw, earlyWindowDays: n(e.target.value) } })} /> jours après la demande précédente</p>
        <label style={{ fontSize: 14 }}><input type="checkbox" checked={s.withdraw.manualApproval} onChange={e => set({ withdraw: { ...s.withdraw, manualApproval: e.target.checked } })} /> Validation manuelle par vous (à cocher seulement si le Payout PayDunya est indisponible ; sinon les retraits partent automatiquement)</label>
      </div>

      <button onClick={save} disabled={busy} style={{ padding: '12px 22px', background: '#166534', color: 'white', border: 'none', borderRadius: 10, fontWeight: 700, cursor: 'pointer' }}>
        {busy ? 'Enregistrement…' : 'Enregistrer les réglages'}
      </button>
      {msg && <p style={{ marginTop: 10, fontSize: 14 }}>{msg}</p>}

      {ai && (
        <div style={box}>
          <h2 style={{ fontSize: 16, margin: '0 0 8px' }}>🤖 Sama IA — questions par jour</h2>
          <p style={{ margin: '0 0 8px', fontSize: 13 }}>Gratuit <input style={{ ...inp, width: 70 }} type="number" min={0} value={ai.free} onChange={e => setAi({ ...ai, free: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /> · Pro <input style={{ ...inp, width: 70 }} type="number" min={0} value={ai.pro} onChange={e => setAi({ ...ai, pro: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /> · Premium <input style={{ ...inp, width: 70 }} type="number" min={0} value={ai.premium} onChange={e => setAi({ ...ai, premium: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></p>
          <label style={{ fontSize: 14 }}><input type="checkbox" checked={ai.enforce} onChange={e => setAi({ ...ai, enforce: e.target.checked })} /> <strong>Appliquer les limites</strong> (à cocher seulement quand la mise à jour mobile est diffusée à tous — sinon les anciennes versions de l’appli afficheraient une erreur)</label>
          <p style={{ margin: '8px 0' }}><button onClick={saveAi} style={{ padding: '8px 14px', background: '#166534', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Enregistrer</button> <span style={{ fontSize: 13 }}>{aiMsg}</span></p>
        </div>
      )}

      <div style={box}>
        <h2 style={{ fontSize: 16, margin: '0 0 8px' }}>📣 Annoncer le bonus par notification</h2>
        <p style={{ margin: '0 0 8px', fontSize: 13, color: '#6b7280' }}>Notification push sur l’appli mobile ({recipients ?? '…'} appareils joignables). Enregistrez d’abord les réglages. Un bandeau s’affiche aussi sur le site pour tous les utilisateurs tant que le bonus est actif. Une seule annonce par heure.</p>
        <input style={{ ...inp, width: '100%', marginBottom: 8 }} maxLength={80} value={annTitle} onChange={e => setAnnTitle(e.target.value)} />
        <textarea style={{ ...inp, width: '100%', height: 80 }} maxLength={240} placeholder={defaultBody(s)} value={annBody} onChange={e => setAnnBody(e.target.value)} />
        <p style={{ margin: '4px 0 10px', fontSize: 12, color: '#6b7280' }}>Laissé vide : le message ci-dessus (grisé) est utilisé, avec le montant max et la date de fin actuels.</p>
        <button onClick={() => announce(true)} style={{ marginRight: 8, padding: '8px 14px', background: '#e0f2fe', color: '#075985', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Envoyer un test à moi</button>
        <button disabled title="Désactivé : Apple exige un consentement marketing dans l’appli" style={{ padding: '8px 14px', background: '#d1d5db', color: '#6b7280', border: 'none', borderRadius: 8, cursor: 'not-allowed' }}>Envoyer à tous (désactivé)</button>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: '#b45309' }}>Désactivé pour l’instant : la règle Apple 4.5.4 impose un consentement marketing et un désabonnement dans l’appli avant d’envoyer des promotions par notification.</p>
        {annMsg && <p style={{ marginTop: 8, fontSize: 13 }}>{annMsg}</p>}
      </div>

      <h2 style={{ fontSize: 18, margin: '28px 0 10px' }}>Retraits à valider ({wds.length})</h2>
      {wds.length === 0 && <p style={{ color: '#6b7280', fontSize: 14 }}>Aucune demande en attente.</p>}
      {wds.map(w => (
        <div key={w.id} style={box}>
          <p style={{ margin: 0, fontWeight: 700 }}>{(w.net ?? w.amount).toLocaleString('fr-FR')} FCFA à envoyer
            {w.fee ? <span style={{ color: '#b45309', fontWeight: 500 }}> (demandé {w.amount.toLocaleString('fr-FR')}, frais {w.fee})</span> : null}</p>
          <p style={{ margin: '4px 0', fontSize: 13, color: '#374151' }}>{w.operator} · {w.phone} · demandé le {new Date(w.createdAt).toLocaleString('fr-FR')}</p>
          <button onClick={() => decide(w.id, 'paid')} style={{ marginRight: 8, padding: '8px 14px', background: '#166534', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer' }}>✅ J’ai envoyé l’argent</button>
          <button onClick={() => decide(w.id, 'reject')} style={{ padding: '8px 14px', background: '#fee2e2', color: '#991b1b', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Refuser (rembourser)</button>
        </div>
      ))}
    </div>
  );
}
