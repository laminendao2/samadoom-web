import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestUser, isSuperAdminUid } from '@/lib/server-auth';
import { bonusSettingsRef, getBonusSettings } from '@/lib/referralBonus';
import { normalizeBonusSettings } from '@/lib/referralBonusCore';

async function guard(req: NextRequest) {
  const decoded = await verifyRequestUser(req);
  if (!decoded) return { error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }) };
  if (!(await isSuperAdminUid(decoded.uid))) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { uid: decoded.uid };
}

export async function GET(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  return NextResponse.json(await getBonusSettings());
}

export async function POST(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Corps invalide' }, { status: 400 });
  const settings = normalizeBonusSettings(body); // valide + borne toutes les valeurs
  await bonusSettingsRef().set({ ...settings, updatedAt: new Date().toISOString(), updatedBy: g.uid });
  return NextResponse.json({ ok: true, settings });
}
