'use client';
import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { getAuth } from 'firebase/auth';

interface Plan {
  id: string;
  name: string;
  price: number; // prix facturé via Mobile Money (FCFA)
  regularPrice?: number; // prix normal, affiché barré
  launch?: boolean; // prix de lancement
  stripeEnabled?: boolean; // true = afficher le bouton Stripe pour ce plan
  currency: string;
  period: string;
  badge?: string;
  features: string[];
  highlight: boolean;
  premium?: boolean; // niveau Premium (cours privés vidéo)
}

// Les montants FCFA doivent rester alignés avec src/lib/plans.ts (facturation serveur)
// ⚠️ Passer à false dès que PayDunya est rétabli
const PAYDUNYA_DOWN = false; // ✅ Bictorys actif
// Fournisseur Mobile Money : 'paydunya' (nouveau compte Sénégal, 17/12/2026) ou 'bictorys' (ancien)
const MOBILE_MONEY_PROVIDER: 'paydunya' | 'bictorys' = 'paydunya';
// Taux fixe CFA (1 EUR = 655.957 XOF)
const EUR_RATE = 655.957;
/** Convertit un montant FCFA en centimes EUR (arrondi) puis affiche €X.XX */
function fcfaToEurLabel(fcfa: number): string {
  const cents = Math.round(fcfa / EUR_RATE * 100);
  return `€${(cents / 100).toFixed(2)}`;
}
const BASE_PLANS: Plan[] = [
  {
    id: 'semaine',
    name: 'Hebdomadaire',
    price: 500,
    stripeEnabled: true, // équivalent FCFA → EUR calculé dynamiquement
    currency: 'FCFA',
    period: '/semaine',
    features: ['Accès à tout le Coran', 'Cours illimités', 'Suivi des progrès', 'Sans engagement'],
    highlight: false,
  },
  {
    id: 'mensuel',
    name: 'Mensuel',
    price: 1500,
    stripeEnabled: true,
    currency: 'FCFA',
    period: '/mois',
    features: ['Accès à tout le Coran', 'Cours illimités', 'Suivi des progrès', 'Support prioritaire'],
    highlight: true,
  },
  {
    id: 'annuel',
    name: 'Annuel',
    price: 15000,
    stripeEnabled: true,
    currency: 'FCFA',
    period: '/an',
    features: ['Tout du plan Mensuel', 'Accès famille (2 enfants)', 'Contenu exclusif'],
    highlight: false,
  },
];

// Premium (Pro + cours privés vidéo). Montants alignés avec src/lib/plans.ts (premium_*).
const PREMIUM_PLANS: Plan[] = [
  {
    id: 'premium_mensuel',
    name: 'Premium Mensuel',
    price: 3000,
    stripeEnabled: true,
    currency: 'FCFA',
    period: '/mois',
    features: ['Tout le plan Pro', 'Cours privés en vidéo avec un professeur', 'Suivi personnalisé de votre progression'],
    highlight: false,
    premium: true,
  },
  {
    id: 'premium_annuel',
    name: 'Premium Annuel',
    price: 24000,
    stripeEnabled: true,
    currency: 'FCFA',
    period: '/an',
    features: ['Tout le plan Pro', 'Cours privés en vidéo avec un professeur', 'Accès famille (2 enfants)'],
    highlight: false,
    premium: true,
  },
];
// Interrupteur : tant que l'app mobile ne réserve pas les cours privés au Premium, on ne vend pas le Premium.
const PREMIUM_ENABLED = process.env.NEXT_PUBLIC_PREMIUM_ENABLED === 'true';

const PLAN_LABELS: Record<string, string> = {
  semaine: 'Hebdomadaire', mensuel: 'Mensuel', annuel: 'Annuel',
  premium_mensuel: 'Premium Mensuel', premium_annuel: 'Premium Annuel',
};

interface ReferralInfo {
  valid: boolean;
  discountPercent: number;
  referrerName: string;
  code: string;
}

interface PaymentConfig {
  paydunya: { enabled: boolean; visibleTo?: string[] };
  cinetpay: { enabled: boolean };
}

function AbonnementContent() {
  const { user, profile } = useAuth();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState<string | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [error, setError] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [referralInfo, setReferralInfo] = useState<ReferralInfo | null>(null);
  // Code parrain verrouillé : si l'utilisateur a déjà un savedReferralCode, il ne peut plus le changer
  const lockedReferralCode = (profile as { savedReferralCode?: string } | null)?.savedReferralCode?.toUpperCase() ?? null;
  const [referralError, setReferralError] = useState('');
  const [referralLoading, setReferralLoading] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelSuccess, setCancelSuccess] = useState(false);
  const [showRenew, setShowRenew] = useState(false);

  // Chargement config paiements (ON/OFF par provider)
  useEffect(() => {
    fetch('/api/admin/payment-config')
      .then(r => r.json())
      .then(setPaymentConfig)
      .catch(() => {
        // Défaut : Stripe activé, PayDunya visible seulement pour amourcool
        setPaymentConfig({ paydunya: { enabled: false, visibleTo: ['amourcool@gmail.com'] }, cinetpay: { enabled: true } });
      });
  }, []);

  // Pré-remplir avec le code sauvegardé sur le profil, ou depuis l'URL
  useEffect(() => {
    const refParam = searchParams.get('ref');
    const savedCode = (profile as { savedReferralCode?: string } | null)?.savedReferralCode;
    const code = refParam ? refParam.toUpperCase() : savedCode ? savedCode.toUpperCase() : null;
    if (code) {
      setReferralCode(code);
      validateCode(code);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, profile?.isPro]);

  // Si l'utilisateur revient depuis PayDunya après avoir annulé,
  // on marque le paiement comme annulé dans Firestore (via le token stocké).
  useEffect(() => {
    const isCancelled = searchParams.get('status') === 'cancel';
    if (!isCancelled) return;
    const token = sessionStorage.getItem('paydunya_pending_token');
    if (!token || !user) return;
    sessionStorage.removeItem('paydunya_pending_token');
    user.getIdToken().then(idToken => {
      fetch('/api/paydunya/cancel-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ token }),
      }).catch(() => { /* silencieux */ });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user]);

  /** Valide un code parrain. Retourne ses infos s'il est valide, sinon null (et affiche l'erreur). */
  const validateCode = async (code: string): Promise<ReferralInfo | null> => {
    if (!code.trim()) {
      setReferralInfo(null);
      setReferralError('');
      return null;
    }
    setReferralLoading(true);
    setReferralError('');
    try {
      const userId = user?.uid ? `&userId=${user.uid}` : '';
      const res = await fetch(`/api/referral/validate?code=${code.trim()}${userId}`);
      const data = await res.json();
      if (data.valid) {
        // Double-check côté client : bloquer l'auto-parrainage même si userId manquait au moment de la requête
        if (user?.uid && data.ownerId && data.ownerId === user.uid) {
          setReferralInfo(null);
          setReferralError('Vous ne pouvez pas utiliser votre propre code de parrainage');
          return null;
        }
        const info = { ...data, code: data.code ?? code.trim().toUpperCase() } as ReferralInfo;
        setReferralInfo(info);
        setReferralError('');
        return info;
      }
      setReferralInfo(null);
      setReferralError(data.error || 'Code invalide');
      return null;
    } catch {
      setReferralInfo(null);
      setReferralError('Impossible de valider le code');
      return null;
    } finally {
      setReferralLoading(false);
    }
  };

  // Visibilité des providers selon la config Firestore
  const userEmail = user?.email ?? '';
  const showPaydunya =
    paymentConfig === null // pendant le chargement : on cache (sera affiché une fois reçu)
      ? false
      : (paymentConfig.paydunya.enabled ||
         (Array.isArray(paymentConfig.paydunya.visibleTo) && paymentConfig.paydunya.visibleTo.includes(userEmail)));
  const showCinetpay = paymentConfig?.cinetpay?.enabled ?? false;

  const getDiscountedPrice = (basePrice: number) => {
    if (!referralInfo?.valid) return basePrice;
    return Math.round(basePrice * (1 - referralInfo.discountPercent / 100));
  };

  const handleCancelSubscription = async () => {
    if (!user) return;
    setCancelLoading(true);
    setError('');
    try {
      const auth = getAuth();
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/cancel-subscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        setCancelSuccess(true);
        setCancelConfirm(false);
      } else {
        setError(data.error || 'Erreur lors de l\'annulation');
      }
    } catch {
      setError('Erreur réseau. Réessayez.');
    } finally {
      setCancelLoading(false);
    }
  };

  /**
   * Code parrain à envoyer avec le paiement. Un code tapé mais jamais « appliqué »
   * (ou modifié après validation) est validé ici : il n'est plus ignoré en silence.
   * Retourne undefined si le code saisi est refusé → le paiement est suspendu.
   */
  const referralForPayment = async (): Promise<string | null | undefined> => {
    const typed = referralCode.trim().toUpperCase();
    if (!typed) return null;
    if (referralInfo?.valid && referralInfo.code?.toUpperCase() === typed) return referralInfo.code;
    const info = await validateCode(typed);
    if (info) return info.code;
    setError(`Le code parrain « ${typed} » n'a pas pu être appliqué. Corrigez-le, ou effacez-le pour payer sans la réduction parrainage.`);
    return undefined;
  };

  const handleBictorys = async (planId: string) => {
    if (!user) return;
    setError('');
    setLoading(planId);
    try {
      const codeToSend = await referralForPayment();
      if (codeToSend === undefined) return;
      const idToken = await user.getIdToken();
      const res = await fetch('/api/bictorys/create-charge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          plan: planId,
          referralCode: codeToSend,
        }),
      });
      const data = await res.json();
      if (data.checkoutUrl) {


        window.location.href = data.checkoutUrl;
      } else {
        setError(data.error || 'Erreur lors de la création du paiement');
      }
    } catch {
      setError('Erreur réseau. Réessayez.');
    } finally {
      setLoading(null);
    }
  };

  const handlePaydunya = async (planId: string) => {
    if (!user) return;
    setError('');
    setLoading(planId);
    try {
      const codeToSend = await referralForPayment();
      if (codeToSend === undefined) return;
      const idToken = await user.getIdToken();
      const res = await fetch('/api/paydunya/create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          plan: planId,
          referralCode: codeToSend,
        }),
      });
      const data = await res.json();
      if (data.checkoutUrl) {


        window.location.href = data.checkoutUrl;
      } else {
        setError(data.error || 'Erreur lors de la création du paiement');
      }
    } catch {
      setError('Erreur réseau. Réessayez.');
    } finally {
      setLoading(null);
    }
  };

  const handleStripe = async (planId: string) => {
    if (!user) return;
    setError('');
    setLoading(`stripe-${planId}`);
    try {
      const codeToSend = await referralForPayment();
      if (codeToSend === undefined) return;
      const idToken = await user.getIdToken();
      const res = await fetch('/api/stripe/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          plan: planId,
          referralCode: codeToSend,
        }),
      });
      const data = await res.json();
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
      } else {
        setError(data.error || 'Erreur Stripe. Réessayez.');
      }
    } catch {
      setError('Erreur réseau. Réessayez.');
    } finally {
      setLoading(null);
    }
  };

  const renderPlanGrid = (plans: Plan[]) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 20, marginBottom: 32 }}>
        {plans.map(plan => {
          const discountedPrice = getDiscountedPrice(plan.price);
          const hasDiscount = referralInfo?.valid && discountedPrice < plan.price;
          const struckPrice = plan.regularPrice && plan.regularPrice > discountedPrice
            ? plan.regularPrice
            : hasDiscount ? plan.price : null;
          const topBadge = hasDiscount
            ? `🎁 -${referralInfo!.discountPercent}% parrainage`
            : plan.premium ? '👑 Premium' : plan.badge;
          const GOLD = '#b8860b';
          const canBuy = !plan.premium || PREMIUM_ENABLED;
          const accent = hasDiscount;

          return (
            <div key={plan.id} style={{
              position: 'relative',
              borderRadius: 20,
              padding: 24,
              border: plan.premium ? `2px solid ${GOLD}` : plan.highlight ? '2px solid #166534' : '2px solid #e5e7eb',
              boxShadow: plan.premium ? '0 8px 24px rgba(184,134,11,0.18)' : plan.highlight ? '0 8px 24px rgba(22,101,52,0.12)' : '0 2px 8px rgba(0,0,0,0.05)',
              background: plan.premium ? 'linear-gradient(180deg,#fffdf5,#fff8e1)' : 'white',
            }}>
              {topBadge && (
                <div style={{
                  position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)',
                  background: accent ? '#dc2626' : plan.premium ? GOLD : '#166534', color: 'white', fontSize: 11, fontWeight: 700,
                  padding: '4px 16px', borderRadius: 999, whiteSpace: 'nowrap',
                }}>
                  {topBadge}
                </div>
              )}

              <h3 style={{ fontSize: 20, fontWeight: 900, color: '#111827', marginBottom: 12 }}>{plan.name}</h3>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, marginBottom: 4 }}>
                {struckPrice && (
                  <span style={{ fontSize: 20, color: '#9ca3af', textDecoration: 'line-through' }}>
                    {struckPrice.toLocaleString('fr-FR')}
                  </span>
                )}
                <span style={{ fontSize: 36, fontWeight: 900, color: accent ? '#dc2626' : '#111827' }}>
                  {discountedPrice.toLocaleString('fr-FR')}
                </span>
                <span style={{ color: '#6b7280', fontSize: 14, whiteSpace: 'nowrap' }}>{plan.currency}{plan.period}</span>
              </div>

              <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {plan.features.map(f => (
                  <li key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#374151' }}>
                    <span style={{ color: plan.premium ? GOLD : '#16a34a', fontWeight: 700 }}>✓</span> {f}
                  </li>
                ))}
              </ul>


              {!canBuy && (
                <div style={{ width: '100%', padding: '12px 0', borderRadius: 12, background: '#f3e8c8', color: GOLD, fontWeight: 700, fontSize: 14, textAlign: 'center' }}>
                  ⏳ Bientôt disponible
                </div>
              )}

              {/* Bouton Mobile Money — affiché selon config Firestore */}
              {canBuy && showPaydunya && (
              <button
                disabled={PAYDUNYA_DOWN || loading === plan.id}
                onClick={() => !PAYDUNYA_DOWN && (MOBILE_MONEY_PROVIDER === 'paydunya' ? handlePaydunya(plan.id) : handleBictorys(plan.id))}
                title={PAYDUNYA_DOWN ? 'Service temporairement indisponible' : undefined}
                style={{
                  width: '100%',
                  padding: '12px 0',
                  borderRadius: 12,
                  background: PAYDUNYA_DOWN ? '#9ca3af' : plan.premium ? GOLD : '#166534',
                  color: 'white',
                  fontWeight: 700,
                  fontSize: 14,
                  border: 'none',
                  cursor: PAYDUNYA_DOWN || loading === plan.id ? 'not-allowed' : 'pointer',
                  opacity: loading === plan.id ? 0.7 : 1,
                  marginBottom: 8,
                  position: 'relative' as const,
                }}>
                {loading === plan.id ? 'Redirection…'
                  : PAYDUNYA_DOWN ? '🚧 Mobile Money — indisponible temporairement'
                  : '🌍 Mobile Money (Orange, Wave…)'}
              </button>
              )}

              {/* Bouton Stripe — prix = équivalent FCFA converti en EUR, réduction parrainage incluse */}
              {canBuy && plan.stripeEnabled && (
                <button
                  disabled={loading === `stripe-${plan.id}`}
                  onClick={() => handleStripe(plan.id)}
                  style={{
                    width: '100%',
                    padding: '12px 0',
                    borderRadius: 12,
                    background: '#1a1a2e',
                    color: 'white',
                    fontWeight: 700,
                    fontSize: 14,
                    border: 'none',
                    cursor: loading === `stripe-${plan.id}` ? 'not-allowed' : 'pointer',
                    opacity: loading === `stripe-${plan.id}` ? 0.7 : 1,
                  }}>
                  {loading === `stripe-${plan.id}`
                    ? 'Redirection…'
                    : `💳 Carte bancaire internationale (${fcfaToEurLabel(getDiscountedPrice(plan.price))})`}
                </button>
              )}
            </div>
          );
        })}
      </div>
  );

  return (
    <div style={{ padding: '32px 24px', maxWidth: 860, margin: '0 auto' }}>
      <h1 style={{ fontSize: 26, fontWeight: 900, color: '#111827', marginBottom: 8 }}>Abonnement Pro</h1>
      <p style={{ color: '#6b7280', marginBottom: 32 }}>Débloquez tout le contenu islamique pour vous et votre famille.</p>

      {(cancelSuccess || (profile?.isPro && profile?.cancelAtPeriodEnd)) && (
        <div style={{ marginBottom: 24, padding: 16, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 16 }}>
          <p style={{ fontWeight: 700, color: '#92400e', margin: 0 }}>✅ Annulation programmée</p>
          <p style={{ fontSize: 13, color: '#92400e', margin: '4px 0 0' }}>
            Votre abonnement ne sera pas renouvelé. Vous gardez votre accès Pro
            {profile?.planExpiresAt
              ? <> jusqu'au <strong>{new Date(profile.planExpiresAt).toLocaleDateString('fr-FR')}</strong>, date de fin de la période déjà payée.</>
              : <> jusqu'à la fin de la période déjà payée.</>}
          </p>
        </div>
      )}

      {profile?.isPro && !cancelSuccess && (
        <div style={{ marginBottom: 32, padding: 16, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <span style={{ fontSize: 28 }}>⭐</span>
            <div>
              <p style={{ fontWeight: 700, color: '#166534', margin: 0 }}>{profile.tier === 'premium' ? '👑 Vous avez le Plan Premium !' : 'Vous avez le Plan Pro !'}</p>
              <p style={{ fontSize: 13, color: '#15803d', margin: '2px 0 0' }}>
                Plan : <strong>{(profile.plan && PLAN_LABELS[profile.plan]) || profile.plan}</strong>
                {profile.planExpiresAt && (
                  <> · Expire le <strong>{new Date(profile.planExpiresAt).toLocaleDateString('fr-FR')}</strong></>
                )}
              </p>
            </div>
          </div>

          {/* Bouton annulation */}
          {!showRenew && (
            <button
              onClick={() => setShowRenew(true)}
              style={{
                padding: '8px 16px',
                background: '#166534',
                color: 'white',
                border: 'none',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                marginRight: 10,
              }}>
              🔄 Prolonger mon abonnement
            </button>
          )}
          {profile?.cancelAtPeriodEnd ? null : !cancelConfirm ? (
            <button
              onClick={() => setCancelConfirm(true)}
              style={{
                padding: '8px 16px',
                background: 'transparent',
                color: '#dc2626',
                border: '1.5px solid #fca5a5',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}>
              Annuler mon abonnement
            </button>
          ) : (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: 14 }}>
              <p style={{ fontSize: 14, color: '#7f1d1d', fontWeight: 600, margin: '0 0 12px' }}>
                Êtes-vous sûr ? L'abonnement ne sera pas renouvelé. Vous gardez votre accès Pro jusqu'à la fin de la période déjà payée.
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={handleCancelSubscription}
                  disabled={cancelLoading}
                  style={{
                    padding: '8px 18px',
                    background: '#dc2626',
                    color: 'white',
                    border: 'none',
                    borderRadius: 10,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: cancelLoading ? 'not-allowed' : 'pointer',
                    opacity: cancelLoading ? 0.7 : 1,
                  }}>
                  {cancelLoading ? 'Annulation…' : 'Oui, annuler'}
                </button>
                <button
                  onClick={() => setCancelConfirm(false)}
                  disabled={cancelLoading}
                  style={{
                    padding: '8px 18px',
                    background: 'white',
                    color: '#374151',
                    border: '1.5px solid #d1d5db',
                    borderRadius: 10,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}>
                  Garder mon abonnement
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {(!profile?.isPro || showRenew) && (
      <div style={{ marginBottom: 0 }}>
      {/* Zone code de parrainage */}
      <div style={{
        background: referralInfo?.valid ? '#f0fdf4' : '#f9fafb',
        border: `1px solid ${referralInfo?.valid ? '#bbf7d0' : '#e5e7eb'}`,
        borderRadius: 16,
        padding: 20,
        marginBottom: 24,
      }}>
        <p style={{ fontSize: 14, fontWeight: 700, color: '#374151', marginBottom: 10 }}>
          🎁 Code de parrainage (optionnel)
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <input
            type="text"
            placeholder="ex: CHEIKH4821"
            value={referralCode}
            onChange={e => !lockedReferralCode && setReferralCode(e.target.value.toUpperCase())}
            readOnly={!!lockedReferralCode}
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: 10,
              border: `1.5px solid ${referralInfo?.valid ? '#16a34a' : referralError ? '#f59e0b' : '#d1d5db'}`,
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: 1,
              outline: 'none',
              fontFamily: 'monospace',
              textTransform: 'uppercase',
              background: lockedReferralCode ? '#f3f4f6' : undefined,
              cursor: lockedReferralCode ? 'not-allowed' : undefined,
            }}
          />
          <button
            onClick={() => !lockedReferralCode && validateCode(referralCode)}
            disabled={referralLoading || !referralCode.trim() || !!lockedReferralCode}
            style={{
              padding: '10px 20px',
              background: '#166534',
              color: 'white',
              border: 'none',
              borderRadius: 10,
              fontWeight: 700,
              fontSize: 14,
              cursor: referralLoading || !referralCode.trim() || !!lockedReferralCode ? 'not-allowed' : 'pointer',
              opacity: referralLoading || !referralCode.trim() || !!lockedReferralCode ? 0.6 : 1,
            }}>
            {referralLoading ? '…' : 'Appliquer'}
          </button>
        </div>

        {referralInfo?.valid && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>✅</span>
            <p style={{ fontSize: 13, color: '#166534', fontWeight: 600, margin: 0 }}>
              Code de <strong>{referralInfo.referrerName}</strong> — {referralInfo.discountPercent}% de réduction appliquée !
              {lockedReferralCode && <span style={{ fontWeight: 400, color: '#6b7280' }}> (parrain enregistré, non modifiable)</span>}
            </p>
          </div>
        )}
        {referralError && (
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
            <span style={{ flexShrink: 0 }}>⚠️</span>
            <p style={{ fontSize: 13, color: '#b45309', margin: 0 }}>
              {referralError}
            </p>
          </div>
        )}
      </div>

      {error && (
        <div style={{ marginBottom: 16, padding: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, color: '#dc2626', fontSize: 14 }}>
          {error}
        </div>
      )}

      {/* Bannière PayDunya indisponible */}
      {showPaydunya && PAYDUNYA_DOWN && (
        <div style={{ marginBottom: 20, padding: '14px 18px', background: '#fff7ed', border: '1.5px solid #fb923c', borderRadius: 14, display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <span style={{ fontSize: 20, flexShrink: 0 }}>🚧</span>
          <div>
            <p style={{ margin: 0, fontWeight: 700, color: '#9a3412', fontSize: 14 }}>
              Mobile Money (PayDunya) temporairement indisponible
            </p>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#c2410c' }}>
              Nous travaillons à rétablir le service. En attendant, utilisez le paiement par <strong>carte bancaire internationale</strong> (Visa, Mastercard, Apple Pay…).
            </p>
          </div>
        </div>
      )}

      {/* Plans Pro */}
      <h2 style={{ fontSize: 18, fontWeight: 800, color: '#166534', margin: '0 0 6px' }}>⭐ Pro</h2>
      <p style={{ fontSize: 13, color: '#6b7280', margin: '0 0 20px' }}>Tout le contenu islamique, cours et suivi des progrès.</p>
      {renderPlanGrid(BASE_PLANS)}

      {/* Plans Premium */}
      <h2 style={{ fontSize: 18, fontWeight: 800, color: '#b8860b', margin: '8px 0 6px' }}>👑 Premium</h2>
      <p style={{ fontSize: 13, color: '#6b7280', margin: '0 0 20px' }}>Tout le Pro, plus des cours privés en vidéo avec un professeur.</p>
      {renderPlanGrid(PREMIUM_PLANS)}
      </div>
      )}

      {/* Section PayDunya */}
      {showPaydunya && <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 20, padding: 24, marginBottom: 16 }}>
        <h3 style={{ fontWeight: 700, color: '#9a3412', marginBottom: 8, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
          🌍 Mobile Money — Afrique de l&apos;Ouest (Wave, Orange…)
        </h3>
        <p style={{ fontSize: 13, color: '#c2410c', marginBottom: 16 }}>
          Payez directement avec votre mobile money en FCFA — sans carte bancaire.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {[
            { name: 'Orange Money', emoji: '🟠', color: '#ff6600' },
            { name: 'Wave', emoji: '🔵', color: '#0052ff' },
            { name: 'Free Money', emoji: '🟢', color: '#00a651' },
            { name: 'Expresso', emoji: '🔴', color: '#e30613' },
          ].map(m => (
            <div key={m.name} style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 14px', background: 'white',
              border: `1.5px solid ${m.color}30`,
              borderRadius: 999, fontSize: 13, fontWeight: 600,
              color: m.color,
            }}>
              {m.emoji} {m.name}
            </div>
          ))}
        </div>
      </div>}

      {/* Section Stripe */}
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 20, padding: 24, marginBottom: 16 }}>
        <h3 style={{ fontWeight: 700, color: '#1e293b', marginBottom: 8, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
          💳 Carte bancaire internationale (Stripe)
        </h3>
        <p style={{ fontSize: 13, color: '#475569', marginBottom: 16 }}>
          Visa, Mastercard, Apple Pay, Google Pay — pour les utilisateurs hors Afrique. Paiement en EUR (taux fixe avec le FCFA).
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {[
            { name: 'Visa', emoji: '💙' },
            { name: 'Mastercard', emoji: '🔴' },
            { name: 'Apple Pay', emoji: '🍎' },
            { name: 'Google Pay', emoji: '🌐' },
          ].map(m => (
            <div key={m.name} style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 14px', background: 'white',
              border: '1.5px solid #e2e8f0',
              borderRadius: 999, fontSize: 13, fontWeight: 600,
              color: '#374151',
            }}>
              {m.emoji} {m.name}
            </div>
          ))}
        </div>
        <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 12 }}>
          Pro — Hebdomadaire : €0.76 · Mensuel : €2.29 · Annuel : €22.87 · Premium — Mensuel : €4.57 · Annuel : €36.59 — équivalent FCFA au taux fixe CFA. Réduction parrainage applicable. Paiement 100% sécurisé via Stripe.
        </p>
      </div>

      {/* Contact & aide */}
      <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 20, padding: 20 }}>
        <p style={{ fontWeight: 700, color: '#166534', marginBottom: 12, fontSize: 14 }}>
          🙋 Une question sur l&apos;abonnement ?
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <a
            href="https://wa.me/221776503767"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '10px 18px',
              background: '#25D366', color: 'white',
              borderRadius: 12, fontWeight: 700, fontSize: 13,
              textDecoration: 'none',
            }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
            </svg>
            WhatsApp : +221 77 650 37 67
          </a>
          <a
            href="mailto:info@freejobla.com"
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '10px 18px',
              background: 'white', color: '#166534',
              border: '1.5px solid #bbf7d0',
              borderRadius: 12, fontWeight: 700, fontSize: 13,
              textDecoration: 'none',
            }}>
            ✉️ info@freejobla.com
          </a>
        </div>
      </div>
    </div>
  );
}

export default function AbonnementPage() {
  return (
    <Suspense fallback={<div style={{ padding: 32, color: '#6b7280' }}>Chargement…</div>}>
      <AbonnementContent />
    </Suspense>
  );
}
