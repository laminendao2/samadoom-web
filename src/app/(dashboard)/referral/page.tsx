'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';

interface ReferralData {
  code: string | null;
  balance: number;
  totalEarned: number;
  usageCount: number;
  referralUrl: string;
}

interface ReferredUser {
  userId: string;
  userEmail: string;
  userName: string;
  plan: string;
  completedAt: string;
  commission: number;
  commissionPaid: boolean;
}

type WithdrawStatus = 'idle' | 'loading' | 'success' | 'error';

export default function ReferralPage() {
  const { user, profile } = useAuth();
  const [referral, setReferral] = useState<ReferralData | null>(null);
  const [referredUsers, setReferredUsers] = useState<ReferredUser[]>([]);
  const [loadingReferred, setLoadingReferred] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState('');
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawOperator, setWithdrawOperator] = useState('orange-money');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawStatus, setWithdrawStatus] = useState<WithdrawStatus>('idle');
  const [withdrawMsg, setWithdrawMsg] = useState('');
  const [pendingNet, setPendingNet] = useState<number | null>(null); // net à confirmer quand des frais s'appliquent
  const [bonusInfo, setBonusInfo] = useState<{
    bonus?: {
      enabled: boolean; endDate: string | null;
      amounts: Record<'semaine' | 'mensuel' | 'premium_mensuel' | 'annuel' | 'premium_annuel', number>;
      holdDays: number; annualStayDays: number;
      secondHalfWindowDays: { weekly: number; monthly: number }; freeProWeek: boolean;
    };
    pendingBonus: number;
    lastRequestAt: string | null;
    withdraw: { minAmount: number; scheduleDays: number[]; earlyFeePercent: number; earlyWindowDays: number; nextScheduledDate: string };
  } | null>(null);

  // Un changement de montant annule la confirmation de frais en cours
  useEffect(() => { setPendingNet(null); }, [withdrawAmount]);

  const fetchReferral = useCallback(async () => {
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      // Libère d'abord les moitiés de bonus échues (avant de lire le solde)
      try {
        const rs = await fetch('/api/referral/bonus-summary', { headers: { Authorization: `Bearer ${idToken}` } });
        if (rs.ok) setBonusInfo(await rs.json());
      } catch { /* non-bloquant */ }
      const res = await fetch('/api/referral/generate', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      setReferral(data.code ? data : null);

      // Charger la liste des parrainés si un code existe
      if (data.code) {
        setLoadingReferred(true);
        try {
          const res2 = await fetch('/api/referral/referred', {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          const data2 = await res2.json();
          setReferredUsers(data2.referred ?? []);
        } catch {
          // non-bloquant
        } finally {
          setLoadingReferred(false);
        }
      }
    } catch {
      setError('Erreur de chargement');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchReferral();
  }, [fetchReferral]);

  const generateCode = async () => {
    if (!user || !profile) return;
    setGenerating(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/referral/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          userName: profile.name || user.email || 'Utilisateur',
          userEmail: user.email,
        }),
      });
      const data = await res.json();
      if (data.code) {
        setReferral(data);
      } else {
        setError(data.error || 'Erreur lors de la génération');
      }
    } catch {
      setError('Erreur réseau. Réessayez.');
    } finally {
      setGenerating(false);
    }
  };

  const copyLink = async () => {
    if (!referral?.referralUrl) return;
    try {
      await navigator.clipboard.writeText(referral.referralUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // fallback
    }
  };

  const shareWhatsApp = () => {
    if (!referral?.referralUrl || !referral?.code) return;
    const message = `🎓 Rejoins Sama Doom — l'app d'éducation islamique !\n\nUtilise mon code *${referral.code}* pour obtenir *-5%* sur ton abonnement 🎁\n\n👉 ${referral.referralUrl}`;
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank');
  };

  const copyCode = async () => {
    if (!referral?.code) return;
    try {
      await navigator.clipboard.writeText(referral.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback
    }
  };

  const handleWithdraw = async () => {
    if (!user) return;
    const amount = parseInt(withdrawAmount, 10);
    const minW = bonusInfo?.withdraw.minAmount ?? 2000;
    if (!amount || amount < minW) {
      setWithdrawMsg(`Montant minimum : ${minW.toLocaleString('fr-FR')} FCFA`);
      setWithdrawStatus('error');
      return;
    }
    setWithdrawStatus('loading');
    setWithdrawMsg('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/referral/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ amount, operator: withdrawOperator, ...(pendingNet !== null ? { expectedNet: pendingNet } : {}) }),
      });
      const data = await res.json();
      if (data.success) {
        setWithdrawStatus('success');
        setPendingNet(null);
        setWithdrawMsg(`✅ ${data.message}`);
        setWithdrawAmount('');
        // Actualiser le solde
        await fetchReferral();
      } else if (data.needsConfirm) {
        // Frais : l'utilisateur voit le net et confirme en recliquant
        setPendingNet(data.net);
        setWithdrawStatus('error');
        setWithdrawMsg(`${data.error} (Prochaine date sans frais : ${new Date(data.nextScheduledDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.)`);
      } else {
        setWithdrawStatus('error');
        setWithdrawMsg(data.error ?? 'Erreur lors du retrait');
      }
    } catch {
      setWithdrawStatus('error');
      setWithdrawMsg('Erreur réseau. Réessayez.');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: '#6b7280' }}>
        Chargement…
      </div>
    );
  }

  return (
    <div style={{ padding: '32px 24px', maxWidth: 680, margin: '0 auto' }}>
      {/* En-tête */}
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontSize: 26, fontWeight: 900, color: '#111827', marginBottom: 8 }}>
          🤝 Programme de parrainage
        </h1>
        <p style={{ color: '#6b7280', fontSize: 15 }}>
          Partagez votre code — vos filleuls payent <strong style={{ color: '#166534' }}>-5%</strong>,
          vous recevez <strong style={{ color: '#166534' }}>10% de commission</strong> à chaque paiement.
        </p>
      </div>

      {error && (
        <div style={{ marginBottom: 16, padding: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, color: '#dc2626', fontSize: 14 }}>
          {error}
        </div>
      )}

      {/* Pas encore de code */}
      {!referral?.code && (
        <div style={{
          background: 'white',
          borderRadius: 20,
          padding: 32,
          border: '2px dashed #d1d5db',
          textAlign: 'center',
        }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🎁</div>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: '#111827', marginBottom: 8 }}>
            Générez votre code de parrainage
          </h2>
          <p style={{ color: '#6b7280', fontSize: 14, marginBottom: 24 }}>
            Un code personnalisé avec votre prénom, facile à partager.
          </p>
          <button
            onClick={generateCode}
            disabled={generating}
            style={{
              padding: '14px 32px',
              background: '#166534',
              color: 'white',
              border: 'none',
              borderRadius: 12,
              fontWeight: 700,
              fontSize: 15,
              cursor: generating ? 'not-allowed' : 'pointer',
              opacity: generating ? 0.7 : 1,
            }}>
            {generating ? 'Génération…' : 'Générer mon code'}
          </button>
        </div>
      )}

      {/* Code actif */}
      {referral?.code && (
        <>
          {/* Carte code */}
          <div style={{
            background: 'linear-gradient(135deg, #166534 0%, #15803d 100%)',
            borderRadius: 20,
            padding: 28,
            marginBottom: 20,
            color: 'white',
          }}>
            <p style={{ fontSize: 13, opacity: 0.8, marginBottom: 8 }}>Votre code de parrainage</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 20 }}>
              <span style={{
                fontSize: 36,
                fontWeight: 900,
                letterSpacing: 4,
                background: 'rgba(255,255,255,0.15)',
                padding: '8px 20px',
                borderRadius: 12,
                fontFamily: 'monospace',
              }}>
                {referral.code}
              </span>
              <button
                onClick={copyCode}
                style={{
                  padding: '8px 18px',
                  background: 'rgba(255,255,255,0.2)',
                  color: 'white',
                  border: '1px solid rgba(255,255,255,0.3)',
                  borderRadius: 10,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                }}>
                {copied ? '✓ Copié' : 'Copier'}
              </button>
            </div>

            <p style={{ fontSize: 12, opacity: 0.7, marginBottom: 8 }}>Lien de parrainage</p>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
              <span style={{
                fontSize: 12,
                background: 'rgba(0,0,0,0.2)',
                padding: '6px 12px',
                borderRadius: 8,
                fontFamily: 'monospace',
                wordBreak: 'break-all',
                flex: 1,
                minWidth: 0,
              }}>
                {referral.referralUrl}
              </span>
              <button
                onClick={copyLink}
                style={{
                  padding: '6px 16px',
                  background: 'rgba(255,255,255,0.2)',
                  color: 'white',
                  border: '1px solid rgba(255,255,255,0.3)',
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}>
                {copiedLink ? '✓' : 'Copier lien'}
              </button>
            </div>

            {/* Bouton WhatsApp */}
            <button
              onClick={shareWhatsApp}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                padding: '12px 0',
                background: '#25D366',
                color: 'white',
                border: 'none',
                borderRadius: 12,
                fontWeight: 700,
                fontSize: 15,
                cursor: 'pointer',
              }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
              </svg>
              Partager sur WhatsApp
            </button>
          </div>

          {/* Stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14, marginBottom: 24 }}>
            {[
              { label: 'Solde disponible', value: `${referral.balance?.toLocaleString('fr-FR') ?? 0} FCFA`, color: '#166534', bg: '#f0fdf4', border: '#bbf7d0' },
              { label: 'Total gagné', value: `${referral.totalEarned?.toLocaleString('fr-FR') ?? 0} FCFA`, color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
              { label: 'Filleuls', value: loadingReferred ? '…' : referredUsers.length, color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' },
            ].map(stat => (
              <div key={stat.label} style={{
                background: stat.bg,
                border: `1px solid ${stat.border}`,
                borderRadius: 16,
                padding: '18px 16px',
                textAlign: 'center',
              }}>
                <p style={{ fontSize: 20, fontWeight: 900, color: stat.color, margin: '0 0 4px' }}>
                  {stat.value}
                </p>
                <p style={{ fontSize: 11, color: '#6b7280', margin: 0 }}>{stat.label}</p>
              </div>
            ))}
          </div>

          {bonusInfo?.bonus?.enabled && (
            <div style={{ marginBottom: 16, padding: '16px 18px', background: 'linear-gradient(135deg,#fff7ed 0%,#fef3c7 100%)', border: '1px solid #fcd34d', borderRadius: 14 }}>
              <p style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 800, color: '#92400e' }}>🎁 Bonus de parrainage — offre en cours</p>
              <p style={{ margin: '0 0 10px', fontSize: 13, color: '#78350f' }}>
                {bonusInfo.bonus.endDate
                  ? <>Valable jusqu’au <strong>{new Date(bonusInfo.bonus.endDate).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong>.</>
                  : <>Offre limitée dans le temps — profitez-en dès maintenant.</>}
                {' '}Bonus versé une seule fois pour chaque nouveau filleul qui s’abonne (paiement en ligne), <strong>à la place</strong> des 10 % du premier paiement.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 10 }}>
                {([
                  ['semaine', 'Hebdomadaire'], ['mensuel', 'Pro mensuel'], ['premium_mensuel', 'Premium mensuel'],
                  ['annuel', 'Pro annuel'], ['premium_annuel', 'Premium annuel'],
                ] as const).map(([k, label]) => (
                  <div key={k} style={{ background: 'white', borderRadius: 10, padding: '8px 10px', border: '1px solid #fde68a' }}>
                    <p style={{ margin: 0, fontSize: 11, color: '#6b7280' }}>{label}</p>
                    <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#166534' }}>{bonusInfo.bonus!.amounts[k].toLocaleString('fr-FR')} FCFA</p>
                  </div>
                ))}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: '#78350f', lineHeight: 1.6 }}>
                <li>Versé en 2 moitiés : la 1re après {bonusInfo.bonus.holdDays} jours, la 2e quand le filleul paie son 2e abonnement (sous {bonusInfo.bonus.secondHalfWindowDays.monthly} jours en mensuel, {bonusInfo.bonus.secondHalfWindowDays.weekly} jours en hebdomadaire) ou reste abonné {bonusInfo.bonus.annualStayDays} jours (annuel).</li>
                {bonusInfo.bonus.freeProWeek && <li>En plus : <strong>1 semaine Pro offerte</strong> pour vous à chaque nouveau filleul qui paie.</li>}
                <li>Les renouvellements continuent de vous rapporter 10 %. Pas de bonus si le filleul utilise le même numéro de téléphone que vous.</li>
              </ul>
            </div>
          )}

          {bonusInfo && (bonusInfo.pendingBonus > 0 || bonusInfo.withdraw) && (
            <div style={{ marginBottom: 16, padding: '12px 16px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 12, fontSize: 13, color: '#1e3a8a', lineHeight: 1.5 }}>
              {bonusInfo.pendingBonus > 0 && (
                <p style={{ margin: '0 0 6px' }}>🎁 Bonus en attente : <strong>{bonusInfo.pendingBonus.toLocaleString('fr-FR')} FCFA</strong> — libéré par moitiés (voir les règles ci-dessous).</p>
              )}
              <p style={{ margin: 0 }}>
                Retraits gratuits les {bonusInfo.withdraw.scheduleDays.join(' et ')} de chaque mois (minimum {bonusInfo.withdraw.minAmount.toLocaleString('fr-FR')} FCFA).
                Un retrait hors de ces dates, ou à moins de {bonusInfo.withdraw.earlyWindowDays} jours du précédent, coûte {bonusInfo.withdraw.earlyFeePercent} % ; le premier retrait est toujours gratuit.
              </p>
            </div>
          )}

          {/* Retrait — juste après les stats */}
          {referral.balance >= (bonusInfo?.withdraw.minAmount ?? 2000) && (
            <div style={{ marginBottom: 20 }}>
              {!showWithdraw ? (
                <button
                  onClick={() => { setShowWithdraw(true); setWithdrawStatus('idle'); setWithdrawMsg(''); }}
                  style={{
                    width: '100%', padding: '14px 0',
                    background: 'linear-gradient(135deg, #166534 0%, #15803d 100%)',
                    color: 'white', border: 'none', borderRadius: 14,
                    fontWeight: 700, fontSize: 16, cursor: 'pointer',
                  }}>
                  💸 Retirer {referral.balance.toLocaleString('fr-FR')} FCFA
                </button>
              ) : (
                <div style={{ background: 'white', border: '1px solid #e5e7eb', borderRadius: 20, padding: 24 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                    <h3 style={{ fontWeight: 800, fontSize: 16, color: '#111827', margin: 0 }}>💸 Retrait</h3>
                    <button onClick={() => setShowWithdraw(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', fontSize: 20 }}>✕</button>
                  </div>

                  {/* Opérateur */}
                  <div style={{ marginBottom: 16 }}>
                    <p style={{ fontSize: 13, color: '#374151', fontWeight: 600, marginBottom: 8 }}>Opérateur</p>
                    <div style={{ display: 'flex', gap: 10 }}>
                      {[
                        { id: 'orange-money', label: '🟠 Orange Money' },
                        { id: 'wave',         label: '🔵 Wave' },
                        { id: 'free-money',   label: '🟢 Free Money' },
                      ].map(op => (
                        <button key={op.id} onClick={() => setWithdrawOperator(op.id)}
                          style={{
                            flex: 1, padding: '10px 4px', borderRadius: 10,
                            border: withdrawOperator === op.id ? '2px solid #166534' : '1px solid #d1d5db',
                            background: withdrawOperator === op.id ? '#f0fdf4' : 'white',
                            fontWeight: withdrawOperator === op.id ? 700 : 500,
                            fontSize: 12, cursor: 'pointer', color: '#111827',
                          }}>
                          {op.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Numéro — verrouillé depuis le profil */}
                  <div style={{ marginBottom: 16 }}>
                    <p style={{ fontSize: 13, color: '#374151', fontWeight: 600, marginBottom: 8 }}>
                      📱 Numéro de réception
                    </p>
                    {profile?.phone ? (
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '12px 14px', borderRadius: 10,
                        border: '1px solid #bbf7d0', background: '#f0fdf4',
                      }}>
                        <span style={{ fontSize: 15, fontWeight: 700, color: '#166534', fontFamily: 'monospace', letterSpacing: 1 }}>
                          {profile.phoneCountry || '+221'} {profile.phone}
                        </span>
                        <span style={{ fontSize: 11, color: '#16a34a', marginLeft: 'auto' }}>🔒 Vérifié</span>
                      </div>
                    ) : (
                      <div style={{
                        padding: '12px 14px', borderRadius: 10,
                        border: '1px solid #fde68a', background: '#fffbeb',
                      }}>
                        <p style={{ fontSize: 13, color: '#92400e', margin: '0 0 8px' }}>
                          ⚠️ Aucun numéro enregistré dans votre profil.
                        </p>
                        <Link href="/profile" style={{
                          display: 'inline-block', padding: '8px 16px',
                          background: '#166534', color: 'white',
                          borderRadius: 8, fontWeight: 700, fontSize: 13,
                          textDecoration: 'none',
                        }}>
                          → Ajouter dans mon profil
                        </Link>
                      </div>
                    )}
                    <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
                      Le virement sera envoyé sur ce numéro. Pour le modifier : <Link href="/profile" style={{ color: '#166534' }}>Mon profil</Link>
                    </p>
                  </div>

                  {/* Montant */}
                  <div style={{ marginBottom: 20 }}>
                    <p style={{ fontSize: 13, color: '#374151', fontWeight: 600, marginBottom: 8 }}>
                      Montant (min {(bonusInfo?.withdraw.minAmount ?? 2000).toLocaleString('fr-FR')} FCFA, max {referral.balance.toLocaleString('fr-FR')} FCFA)
                    </p>
                    <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                      {[2000, 5000, 10000].filter(v => v <= referral.balance).map(v => (
                        <button key={v} onClick={() => setWithdrawAmount(String(v))}
                          style={{
                            flex: 1, padding: '8px 0', borderRadius: 8,
                            border: withdrawAmount === String(v) ? '2px solid #166534' : '1px solid #d1d5db',
                            background: withdrawAmount === String(v) ? '#f0fdf4' : 'white',
                            fontWeight: 600, fontSize: 13, cursor: 'pointer',
                          }}>
                          {v.toLocaleString('fr-FR')}
                        </button>
                      ))}
                      <button onClick={() => setWithdrawAmount(String(referral.balance))}
                        style={{
                          flex: 1, padding: '8px 0', borderRadius: 8,
                          border: withdrawAmount === String(referral.balance) ? '2px solid #166534' : '1px solid #d1d5db',
                          background: withdrawAmount === String(referral.balance) ? '#f0fdf4' : 'white',
                          fontWeight: 600, fontSize: 12, cursor: 'pointer',
                        }}>
                        Tout
                      </button>
                    </div>
                    <input
                      type="number"
                      placeholder="Montant en FCFA"
                      value={withdrawAmount}
                      onChange={e => setWithdrawAmount(e.target.value)}
                      min={bonusInfo?.withdraw.minAmount ?? 2000}
                      max={referral.balance}
                      style={{
                        width: '100%', padding: '12px 14px', borderRadius: 10,
                        border: '1px solid #d1d5db', fontSize: 15, outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  {/* Message statut */}
                  {withdrawMsg && (
                    <div style={{
                      padding: '10px 14px', borderRadius: 10, marginBottom: 16,
                      background: withdrawStatus === 'success' ? '#f0fdf4' : '#fef2f2',
                      border: `1px solid ${withdrawStatus === 'success' ? '#bbf7d0' : '#fecaca'}`,
                      color: withdrawStatus === 'success' ? '#166534' : '#dc2626',
                      fontSize: 13,
                    }}>
                      {withdrawMsg}
                    </div>
                  )}

                  <button
                    onClick={handleWithdraw}
                    disabled={withdrawStatus === 'loading' || withdrawStatus === 'success' || !profile?.phone}
                    style={{
                      width: '100%', padding: '14px 0',
                      background: withdrawStatus === 'success' ? '#15803d' : 'linear-gradient(135deg, #166534 0%, #15803d 100%)',
                      color: 'white', border: 'none', borderRadius: 12,
                      fontWeight: 700, fontSize: 15,
                      cursor: (withdrawStatus === 'loading' || withdrawStatus === 'success' || !profile?.phone) ? 'not-allowed' : 'pointer',
                      opacity: (withdrawStatus === 'loading' || !profile?.phone) ? 0.5 : 1,
                    }}>
                    {withdrawStatus === 'loading' ? 'Traitement en cours…' :
                     withdrawStatus === 'success' ? '✅ Retrait envoyé' :
                     !profile?.phone ? '📱 Ajoutez votre numéro dans le profil' :
                     (pendingNet !== null ? `Confirmer — je recevrai ${pendingNet.toLocaleString('fr-FR')} FCFA` : 'Confirmer le retrait')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Comment ça marche */}
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 20, padding: 24 }}>
            <h3 style={{ fontWeight: 800, color: '#92400e', marginBottom: 16, fontSize: 15 }}>
              💡 Comment ça marche
            </h3>
            {[
              { step: '1', text: 'Partagez votre code ou lien à vos élèves, parents ou amis' },
              { step: '2', text: 'Ils arrivent sur la page abonnement avec -5% appliqué automatiquement' },
              { step: '3', text: bonusInfo?.bonus?.enabled ? 'Dès que votre filleul paie son premier abonnement, vous gagnez le bonus (en 2 moitiés) + 1 semaine Pro offerte' : 'Dès qu\'ils paient, vous recevez 10% du montant payé sur votre solde' },
              { step: '4', text: 'Ensuite, 10 % de commission à chaque renouvellement' },
            ].map(item => (
              <div key={item.step} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 10 }}>
                <span style={{
                  width: 24, height: 24, borderRadius: '50%',
                  background: '#166534', color: 'white',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 12, fontWeight: 700, flexShrink: 0,
                }}>
                  {item.step}
                </span>
                <p style={{ fontSize: 13, color: '#78350f', margin: 0, lineHeight: 1.5 }}>{item.text}</p>
              </div>
            ))}
          </div>

          {referral.balance > 0 && referral.balance < (bonusInfo?.withdraw.minAmount ?? 2000) && (
            <div style={{ marginTop: 16, padding: '12px 16px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12 }}>
              <p style={{ fontSize: 13, color: '#92400e', margin: 0 }}>
                💰 Solde : <strong>{referral.balance.toLocaleString('fr-FR')} FCFA</strong> —
                minimum {(bonusInfo?.withdraw.minAmount ?? 2000).toLocaleString('fr-FR')} FCFA requis pour retirer.
              </p>
            </div>
          )}

          {/* Section parrainés */}
          <div style={{ marginTop: 32 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: '#111827', marginBottom: 16 }}>
              👥 Mes parrainés ({referredUsers.length})
            </h2>

            {loadingReferred ? (
              <div style={{ textAlign: 'center', color: '#6b7280', padding: '24px 0', fontSize: 14 }}>
                Chargement…
              </div>
            ) : referredUsers.length === 0 ? (
              <div style={{
                background: '#f9fafb', border: '1px dashed #d1d5db', borderRadius: 16,
                padding: '32px 24px', textAlign: 'center',
              }}>
                <div style={{ fontSize: 36, marginBottom: 10 }}>🎯</div>
                <p style={{ color: '#6b7280', fontSize: 14, margin: 0 }}>
                  Personne n&apos;a encore utilisé votre code.<br />
                  Partagez-le pour commencer à gagner des commissions !
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {referredUsers.map((u) => {
                  const date = u.completedAt
                    ? new Date(u.completedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
                    : '—';
                  const planLabel = u.plan === 'annuel' ? '📅 Annuel' : u.plan === 'mensuel' ? '📆 Mensuel' : u.plan === 'semaine' ? '📆 Semaine' : u.plan || '—';
                  const displayName = u.userName || 'Filleul';

                  return (
                    <div key={u.userId} style={{
                      background: 'white',
                      border: '1px solid #e5e7eb',
                      borderRadius: 14,
                      padding: '16px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 14,
                      flexWrap: 'wrap',
                    }}>
                      {/* Avatar */}
                      <div style={{
                        width: 40, height: 40, borderRadius: '50%',
                        background: 'linear-gradient(135deg, #166534, #15803d)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: 'white', fontWeight: 700, fontSize: 15, flexShrink: 0,
                      }}>
                        {displayName[0].toUpperCase()}
                      </div>

                      {/* Infos */}
                      <div style={{ flex: 1, minWidth: 120 }}>
                        <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: 14, color: '#111827' }}>
                          {displayName}
                        </p>
                        <p style={{ margin: 0, fontSize: 12, color: '#6b7280' }}>
                          {planLabel} · {date}
                        </p>
                      </div>

                      {/* Commission */}
                      <div style={{ textAlign: 'right' }}>
                        {u.commissionPaid && u.commission > 0 ? (
                          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#16a34a' }}>
                            +{u.commission.toLocaleString('fr-FR')} FCFA
                          </p>
                        ) : (
                          <p style={{ margin: 0, fontSize: 11, color: '#9ca3af' }}>
                            Abonné
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}

                <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
                  ¹ La commission n&apos;est créditée que si vous êtes abonné Pro au moment où votre filleul paie.
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
