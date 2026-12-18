import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyRequestUser, isSuperAdminUid } from '@/lib/server-auth';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
// Envoi à tous DÉSACTIVÉ (18/12/2026) : Apple (règle 4.5.4) exige un consentement marketing + désabonnement dans l'appli.
// Ne passer à true qu'après avoir ajouté ce consentement dans l'appli mobile.
const BROADCAST_ENABLED = false;
const TOKEN_RE = /^Expo(nent)?PushToken\[[^\]]+\]$/;

async function guard(req: NextRequest) {
  const decoded = await verifyRequestUser(req);
  if (!decoded) return { error: NextResponse.json({ error: 'Non authentifié' }, { status: 401 }) };
  if (!(await isSuperAdminUid(decoded.uid))) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { uid: decoded.uid };
}

async function allTokens(): Promise<string[]> {
  const snap = await adminDb.collection('users').where('expoPushToken', '>', '').get();
  const set = new Set<string>();
  snap.forEach(d => { const t = d.data().expoPushToken; if (typeof t === 'string' && TOKEN_RE.test(t)) set.add(t); });
  return [...set];
}

/** Nombre d'appareils joignables + dernier envoi. Aucun message n'est envoyé. */
export async function GET(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  const [tokens, last] = await Promise.all([allTokens(), adminDb.collection('config').doc('lastBonusAnnouncement').get()]);
  return NextResponse.json({ recipients: tokens.length, last: last.data() ?? null, broadcastEnabled: BROADCAST_ENABLED });
}

/**
 * POST { title, body, testOnly? }
 *  - testOnly : envoyé uniquement aux appareils du SuperAdmin qui clique ;
 *  - sinon : à tous les appareils, une seule fois par heure maximum (anti double-clic).
 */
export async function POST(req: NextRequest) {
  const g = await guard(req); if (g.error) return g.error;
  const { title, body, testOnly } = await req.json().catch(() => ({}));
  if (typeof title !== 'string' || typeof body !== 'string' || !title.trim() || !body.trim()
      || title.length > 80 || body.length > 240) {
    return NextResponse.json({ error: 'Titre (≤ 80) et message (≤ 240) requis' }, { status: 400 });
  }

  let tokens: string[];
  if (testOnly === true) {
    const me = (await adminDb.collection('users').doc(g.uid).get()).data()?.expoPushToken;
    tokens = typeof me === 'string' && TOKEN_RE.test(me) ? [me] : [];
    if (!tokens.length) return NextResponse.json({ error: 'Aucun appareil enregistré sur votre compte (ouvrez l’appli mobile connecté en SuperAdmin)' }, { status: 400 });
  } else {
    if (!BROADCAST_ENABLED) {
      return NextResponse.json({ error: 'Envoi à tous désactivé (règle Apple 4.5.4 : consentement marketing requis dans l’appli). Le test à vous seul reste possible.' }, { status: 403 });
    }
    const lastRef = adminDb.collection('config').doc('lastBonusAnnouncement');
    const last = (await lastRef.get()).data();
    if (last?.sentAt && Date.now() - new Date(last.sentAt).getTime() < 3_600_000) {
      return NextResponse.json({ error: 'Une annonce a déjà été envoyée il y a moins d’une heure' }, { status: 429 });
    }
    tokens = await allTokens();
    await lastRef.set({ sentAt: new Date().toISOString(), by: g.uid, title, body, recipients: tokens.length });
  }

  let ok = 0, failed = 0;
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100).map(to => ({
      to, title, body, sound: 'default', priority: 'high', channelId: 'cours', data: { type: 'referral_bonus' },
    }));
    try {
      const r = await fetch(EXPO_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(batch) });
      const j = await r.json().catch(() => ({}));
      const res: Array<{ status?: string }> = Array.isArray(j?.data) ? j.data : [];
      res.forEach(x => (x.status === 'ok' ? ok++ : failed++));
      if (!res.length) failed += batch.length;
    } catch { failed += batch.length; }
  }
  return NextResponse.json({ ok: true, sent: ok, failed, testOnly: testOnly === true });
}
