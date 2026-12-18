import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyRequestUser } from '@/lib/server-auth';
import { getBonusSettings, releaseDueBonuses } from '@/lib/referralBonus';
import { nextScheduledDate } from '@/lib/referralBonusCore';

export const preferredRegion = 'cdg1';

/** Résumé parrainage de l'utilisateur : libère les moitiés de bonus échues, renvoie l'en-cours et les règles de retrait. */
export async function GET(req: NextRequest) {
  const user = await verifyRequestUser(req);
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const { released, pending } = await releaseDueBonuses(user.uid);
  const settings = await getBonusSettings();

  const last = await adminDb.collection('withdrawals').where('userId', '==', user.uid).get();
  const times = last.docs.map(d => String(d.data().createdAt ?? '')).filter(Boolean).sort();
  const lastRequestAt = times.length ? times[times.length - 1] : null;

  return NextResponse.json({
    bonusEnabled: settings.enabled,
    pendingBonus: pending,
    releasedNow: released,
    lastRequestAt,
    withdraw: {
      minAmount: settings.withdraw.minAmount,
      scheduleDays: settings.withdraw.scheduleDays,
      earlyFeePercent: settings.withdraw.earlyFeePercent,
      earlyWindowDays: settings.withdraw.earlyWindowDays,
      nextScheduledDate: nextScheduledDate(new Date(), settings.withdraw.scheduleDays).toISOString(),
      manualApproval: settings.withdraw.manualApproval,
    },
  });
}
