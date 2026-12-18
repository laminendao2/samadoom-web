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

  const settings = await getBonusSettings();
  // ?light=1 : bandeau d'annonce seulement (aucune libération ni lecture de retraits)
  if (req.nextUrl.searchParams.get('light') === '1') {
    return NextResponse.json({
      bonus: {
        enabled: settings.enabled && (!settings.endDate || new Date() <= new Date(settings.endDate)),
        endDate: settings.endDate,
        maxAmount: Math.max(...Object.values(settings.amounts)),
      },
    });
  }
  const { released, pending } = await releaseDueBonuses(user.uid);

  const last = await adminDb.collection('withdrawals').where('userId', '==', user.uid).get();
  const times = last.docs.map(d => String(d.data().createdAt ?? '')).filter(Boolean).sort();
  const lastRequestAt = times.length ? times[times.length - 1] : null;

  return NextResponse.json({
    bonusEnabled: settings.enabled,
    bonus: {
      enabled: settings.enabled && (!settings.endDate || new Date() <= new Date(settings.endDate)),
      endDate: settings.endDate,
      amounts: settings.amounts,
      holdDays: settings.holdDays,
      annualStayDays: settings.annualStayDays,
      secondHalfWindowDays: settings.secondHalfWindowDays,
      freeProWeek: settings.freeProWeek.enabled,
    },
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
