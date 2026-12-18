import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { verifyRequestUser, isSuperAdminUid } from '@/lib/server-auth';

async function guard(req: NextRequest) {
  const decoded = await verifyRequestUser(req);
  if (!decoded) return { error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }) };
  if (!(await isSuperAdminUid(decoded.uid))) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { uid: decoded.uid };
}

/** Retraits en attente de validation manuelle. */
export async function GET(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  const snap = await adminDb.collection('withdrawals').where('status', '==', 'requested').get();
  const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String((a as any).createdAt).localeCompare(String((b as any).createdAt)));
  return NextResponse.json({ items });
}

/** POST { id, action: 'paid' | 'reject', note? } — 'paid' = vous avez envoyé l'argent vous-même ; 'reject' rembourse le solde. */
export async function POST(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  const { id, action, note } = await req.json().catch(() => ({}));
  if (typeof id !== 'string' || (action !== 'paid' && action !== 'reject')) {
    return NextResponse.json({ error: 'Paramètres invalides' }, { status: 400 });
  }
  const ref = adminDb.collection('withdrawals').doc(id);
  const ok = await adminDb.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const w = s.data();
    if (!w || w.status !== 'requested') return false;           // une seule décision possible
    const nowIso = new Date().toISOString();
    if (action === 'paid') {
      tx.update(ref, { status: 'paid', paidAt: nowIso, updatedAt: nowIso, approvedBy: g.uid, manual: true, note: note ?? null });
    } else {
      tx.update(adminDb.collection('referralCodes').doc(w.referralCode), { balance: FieldValue.increment(Number(w.amount)) });
      tx.update(ref, { status: 'failed', failReason: note || 'Refusé', updatedAt: nowIso, approvedBy: g.uid });
    }
    return true;
  });
  if (!ok) return NextResponse.json({ error: 'Retrait déjà traité ou introuvable' }, { status: 409 });
  return NextResponse.json({ ok: true });
}
