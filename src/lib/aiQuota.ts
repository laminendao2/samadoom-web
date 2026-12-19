import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';

export type AiTier = 'free' | 'pro' | 'premium';
export interface AiQuotaSettings { enforce: boolean; free: number; pro: number; premium: number }

// Par défaut les limites sont appliquées (protège le coût Gemini). Les anciennes versions de l'appli mobile affichent seulement une erreur générique au-delà de la limite.
export const DEFAULT_AI_QUOTA: AiQuotaSettings = { enforce: true, free: 2, pro: 10, premium: 50 };

const int = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1000, Math.max(0, Math.round(v))) : d);

export function normalizeAiQuota(raw: unknown): AiQuotaSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enforce: r.enforce === undefined ? DEFAULT_AI_QUOTA.enforce : r.enforce === true,
    free: int(r.free, DEFAULT_AI_QUOTA.free),
    pro: int(r.pro, DEFAULT_AI_QUOTA.pro),
    premium: int(r.premium, DEFAULT_AI_QUOTA.premium),
  };
}
export const aiQuotaRef = () => adminDb.collection('config').doc('aiQuota');
export async function getAiQuota(): Promise<AiQuotaSettings> { return normalizeAiQuota((await aiQuotaRef().get()).data()); }

const toDate = (v: unknown): Date | null => {
  if (!v) return null;
  if (typeof (v as { toDate?: () => Date }).toDate === 'function') return (v as { toDate: () => Date }).toDate();
  const d = new Date(v as string); return isNaN(d.getTime()) ? null : d;
};

/** Niveau d'un utilisateur d'après Firestore (alimenté par PayDunya web, SuperAdmin ET webhook RevenueCat des stores). */
export function tierFromUser(u: FirebaseFirestore.DocumentData | undefined, now = new Date()): AiTier {
  if (!u) return 'free';
  const ends = [toDate(u.planExpiresAt), toDate(u.subscriptionEnd)].filter((d): d is Date => d !== null);
  const end = ends.length ? new Date(Math.max(...ends.map(d => d.getTime()))) : null;
  const active = end ? end > now : u.isPro === true;
  if (!active) return 'free';
  return u.tier === 'premium' ? 'premium' : 'pro';
}

/** Jour de Dakar (UTC+0 toute l'année) : AAAA-MM-JJ. */
export const dakarDay = (d = new Date()) => d.toISOString().slice(0, 10);

export function limitFor(s: AiQuotaSettings, tier: AiTier) { return s[tier]; }

export interface QuotaResult { allowed: boolean; used: number; limit: number; tier: AiTier; enforced: boolean }

/** Compte une question (transaction). Si enforce=true et la limite est atteinte : allowed=false, rien n'est compté. */
export async function consumeQuestion(uid: string, tier: AiTier, s: AiQuotaSettings, now = new Date()): Promise<QuotaResult> {
  const limit = limitFor(s, tier);
  const ref = adminDb.collection('aiQuota').doc(`${uid}_${dakarDay(now)}`);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = Number(snap.data()?.count ?? 0);
    if (s.enforce && used >= limit) return { allowed: false, used, limit, tier, enforced: true };
    if (snap.exists) tx.update(ref, { count: FieldValue.increment(1), tier, updatedAt: now.toISOString() });
    else tx.set(ref, { uid, day: dakarDay(now), count: 1, tier, updatedAt: now.toISOString() });
    return { allowed: true, used: used + 1, limit, tier, enforced: s.enforce };
  });
}

/** Rend une question comptée quand Gemini a échoué (best effort). */
export async function refundQuestion(uid: string, now = new Date()) {
  try { await adminDb.collection('aiQuota').doc(`${uid}_${dakarDay(now)}`).update({ count: FieldValue.increment(-1) }); } catch { /* ignoré */ }
}
