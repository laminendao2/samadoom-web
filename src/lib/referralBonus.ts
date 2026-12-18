import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
  ReferralBonusSettings, normalizeBonusSettings, bonusActive, computeBonus, monthKey, addDays,
  samePhone, BonusPlan,
} from '@/lib/referralBonusCore';

type Tx = FirebaseFirestore.Transaction;
type Snap = FirebaseFirestore.DocumentSnapshot;

export const bonusSettingsRef = () => adminDb.collection('config').doc('referralBonus');
export const bonusRef = (referredId: string) => adminDb.collection('referralBonuses').doc(referredId);

export async function getBonusSettings(): Promise<ReferralBonusSettings> {
  return normalizeBonusSettings((await bonusSettingsRef().get()).data());
}

const toDate = (v: unknown): Date | null => {
  if (!v) return null;
  if (typeof (v as { toDate?: () => Date }).toDate === 'function') return (v as { toDate: () => Date }).toDate();
  const d = new Date(v as string); return isNaN(d.getTime()) ? null : d;
};

// ─────────────────────────────────────────────────────────────────────────────
// Appelé DANS la transaction de finalizePaidPayment (phase 1 = lectures seulement)
// ─────────────────────────────────────────────────────────────────────────────

export type BonusDecision =
  | { kind: 'none' }
  | { kind: 'second_half'; firstPaymentToken: string; ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }
  | {
      kind: 'first';
      ref: FirebaseFirestore.DocumentReference;
      plan: BonusPlan | null;      // null => bloqué (pas de bonus, pas de commission)
      blockedReason?: string;
      referrerId: string;
      referralCode: string;
      referrerSnap: Snap;
      grantFreeWeek: boolean;
      replaceStandardCommission: boolean;
    };

export async function prepareBonusReads(tx: Tx, p: {
  payment: FirebaseFirestore.DocumentData;
  paymentId: string;
  chain: Array<{ code: string; referrerId: string }>;
  userSnap: Snap;
  referrerLevelEnabled: boolean;      // niveau 1 actif + (Pro si requis)
  payerPhone: string | null;
  now: Date;
}): Promise<{ settings: ReferralBonusSettings; decision: BonusDecision }> {
  const settings = normalizeBonusSettings((await tx.get(bonusSettingsRef())).data());
  const none = { settings, decision: { kind: 'none' } as BonusDecision };
  const { payment, paymentId, chain, now } = p;
  if (payment.provider && payment.provider !== 'paydunya') return none;
  const ref = bonusRef(payment.userId);
  const existing = await tx.get(ref);

  // Un bonus existe déjà pour ce filleul : ce paiement peut débloquer la 2e moitié
  if (existing.exists) {
    const d = existing.data()!;
    if (d.half2Status === 'pending' && d.half2Type === 'second_payment'
        && d.firstPaymentToken !== paymentId
        && d.half2Deadline && now <= new Date(d.half2Deadline)) {
      return { settings, decision: { kind: 'second_half', firstPaymentToken: d.firstPaymentToken, ref, data: d } };
    }
    return none;
  }

  if (!bonusActive(settings, now) || !chain.length || !p.referrerLevelEnabled) return none;

  // Premier abonnement payé ? (aucun paiement terminé avant celui-ci)
  const prior = await tx.get(adminDb.collection('payments')
    .where('userId', '==', payment.userId).where('status', '==', 'completed').limit(1));
  if (!prior.empty) return none;

  const { code, referrerId } = chain[0];
  const referrerSnap = await tx.get(adminDb.collection('users').doc(referrerId));
  const monthSnap = await tx.get(adminDb.collection('referralBonuses')
    .where('referrerId', '==', referrerId).where('monthKey', '==', monthKey(now)));
  const already = monthSnap.docs.reduce((n, x) => n + Number(x.data().total ?? 0), 0);
  const freeWeeksThisMonth = monthSnap.docs.filter(x => x.data().freeProWeek === true).length;

  // Même numéro de téléphone (parrain / filleul / payeur) => pas de bonus
  const refPhone = referrerSnap.data()?.phone;
  const kidPhone = p.userSnap.data()?.phone;
  if (samePhone(refPhone, kidPhone) || (p.payerPhone && (samePhone(refPhone, p.payerPhone)))) {
    return { settings, decision: { kind: 'first', ref, plan: null, blockedReason: 'same_phone',
      referrerId, referralCode: code, referrerSnap, grantFreeWeek: false, replaceStandardCommission: true } };
  }

  const plan = computeBonus(settings, payment.plan, now, already);
  if (!plan) return none; // plafond atteint / plan sans bonus : commission standard
  const grantFreeWeek = settings.freeProWeek.enabled && freeWeeksThisMonth < settings.freeProWeek.maxPerMonth;
  return { settings, decision: { kind: 'first', ref, plan, referrerId, referralCode: code,
    referrerSnap, grantFreeWeek, replaceStandardCommission: true } };
}

export interface BonusWriteResult { creditNow: number }

/** Écritures du bonus (phase 3). Ne fait AUCUNE lecture. */
export function applyBonusWrites(tx: Tx, d: BonusDecision, p: {
  paymentId: string; payment: FirebaseFirestore.DocumentData; amountInXof: number;
  now: Date; settings: ReferralBonusSettings; payerPhone: string | null;
  currentEnd: (u: FirebaseFirestore.DocumentData | undefined) => Date | null;
}): void {
  const nowIso = p.now.toISOString();
  if (d.kind === 'second_half') {
    const code = d.data.referralCode as string;
    const amt = Number(d.data.half2 ?? 0);
    tx.update(d.ref, { half2Status: 'released', half2ReleasedAt: nowIso, secondPaymentToken: p.paymentId });
    if (amt > 0) {
      tx.update(adminDb.collection('referralCodes').doc(code), {
        balance: FieldValue.increment(amt), totalEarned: FieldValue.increment(amt),
      });
    }
    return;
  }
  if (d.kind !== 'first') return;

  if (!d.plan) { // bloqué : on garde une trace, aucun gain
    tx.set(d.ref, {
      referredId: p.payment.userId, referrerId: d.referrerId, referralCode: d.referralCode,
      plan: p.payment.plan, firstPaymentToken: p.paymentId, total: 0, half1: 0, half2: 0,
      half1Status: 'lost', half2Status: 'lost', blocked: true, blockedReason: d.blockedReason ?? 'blocked',
      monthKey: monthKey(p.now), createdAt: nowIso,
    });
    return;
  }
  const pl = d.plan;
  tx.set(d.ref, {
    referredId: p.payment.userId, referredEmail: p.payment.userEmail ?? '',
    referrerId: d.referrerId, referralCode: d.referralCode,
    plan: p.payment.plan, firstPaymentToken: p.paymentId, amountPaid: p.amountInXof,
    total: pl.total, half1: pl.half1, half2: pl.half2, capped: pl.capped,
    half1Status: 'pending', half1ReleaseAt: pl.half1ReleaseAt,
    half2Status: 'pending', half2Type: pl.half2Type,
    half2NotBefore: pl.half2NotBefore, half2Deadline: pl.half2Deadline,
    freeProWeek: d.grantFreeWeek, monthKey: monthKey(p.now), createdAt: nowIso,
    settingsSnapshot: { amounts: p.settings.amounts, holdDays: p.settings.holdDays },
  });
  // Gain visible dans les listes (le solde retirable n'est crédité qu'à l'échéance de chaque moitié)
  tx.set(adminDb.collection('referralEarnings').doc(`pay_${p.paymentId}_l1`), {
    level: 1, referrerId: d.referrerId, referredId: p.payment.userId,
    referredEmail: p.payment.userEmail ?? '', referralCode: d.referralCode,
    plan: p.payment.plan, amountPaid: p.amountInXof, amountPaidOriginal: p.payment.amount,
    commission: pl.total, rate: p.amountInXof ? pl.total / p.amountInXof : 0,
    currency: 'XOF', provider: p.payment.provider ?? 'paydunya', paymentToken: p.paymentId,
    status: 'confirmed', isBonus: true, bonusHalf1: pl.half1, bonusHalf2: pl.half2, createdAt: nowIso,
  });
  tx.update(adminDb.collection('referralCodes').doc(d.referralCode), { usageCount: FieldValue.increment(1) });

  if (d.grantFreeWeek) { // 1 semaine Pro offerte au parrain
    const end = p.currentEnd(d.referrerSnap.data());
    const base = end && end > p.now ? end : p.now;
    const newEnd = addDays(base, 7);
    tx.set(adminDb.collection('users').doc(d.referrerId), {
      isPro: true, planExpiresAt: newEnd.toISOString(), subscriptionEnd: Timestamp.fromDate(newEnd),
      ...(d.referrerSnap.data()?.plan ? {} : { plan: 'semaine' }),
    }, { merge: true });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Libération paresseuse (appelée à l'ouverture de l'écran Parrainage et avant un retrait)
// ─────────────────────────────────────────────────────────────────────────────
export async function releaseDueBonuses(referrerId: string, now = new Date()): Promise<{ released: number; pending: number }> {
  const snap = await adminDb.collection('referralBonuses').where('referrerId', '==', referrerId).limit(200).get();
  let released = 0;
  for (const doc of snap.docs) {
    await adminDb.runTransaction(async (tx) => {
      const s = await tx.get(doc.ref);
      const d = s.data(); if (!d || d.blocked) return;
      let credit = 0; const upd: Record<string, unknown> = {};
      if (d.half1Status === 'pending' && d.half1ReleaseAt && now >= new Date(d.half1ReleaseAt) && !d.refunded) {
        credit += Number(d.half1 ?? 0); upd.half1Status = 'released'; upd.half1ReleasedAt = now.toISOString();
      }
      if (d.half2Status === 'pending') {
        if (d.half2Type === 'stay_days' && d.half2NotBefore && now >= new Date(d.half2NotBefore) && !d.refunded) {
          credit += Number(d.half2 ?? 0); upd.half2Status = 'released'; upd.half2ReleasedAt = now.toISOString();
        } else if (d.half2Type === 'second_payment' && d.half2Deadline && now > new Date(d.half2Deadline)) {
          upd.half2Status = 'lost'; upd.half2LostAt = now.toISOString();
        }
      }
      if (!Object.keys(upd).length) return;
      tx.update(doc.ref, upd);
      if (credit > 0) {
        tx.update(adminDb.collection('referralCodes').doc(d.referralCode), {
          balance: FieldValue.increment(credit), totalEarned: FieldValue.increment(credit),
        });
      }
      released += credit;
    });
  }
  const after = await adminDb.collection('referralBonuses').where('referrerId', '==', referrerId).limit(200).get();
  let pending = 0;
  after.forEach(x => {
    const d = x.data(); if (d.blocked) return;
    if (d.half1Status === 'pending') pending += Number(d.half1 ?? 0);
    if (d.half2Status === 'pending') pending += Number(d.half2 ?? 0);
  });
  return { released, pending };
}
export { toDate };
