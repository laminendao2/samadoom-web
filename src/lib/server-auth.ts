import { NextRequest } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

/** Vérifie le Firebase ID token du header Authorization. Retourne null si absent ou invalide. */
export async function verifyRequestUser(req: NextRequest): Promise<DecodedIdToken | null> {
  const header = req.headers.get('authorization');
  // Fallback : X-Firebase-Token (si un WAF supprime Authorization)
  const idToken = header?.startsWith('Bearer ')
    ? header.slice(7).trim()
    : (req.headers.get('x-firebase-token') || '').trim();
  if (!idToken) return null;
  try {
    return await adminAuth.verifyIdToken(idToken);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? 'unknown';
    const message = (err as { message?: string })?.message ?? String(err);
    console.error(`[server-auth] verifyIdToken failed — code: ${code} | ${message}`);
    return null;
  }
}

export async function isSuperAdminUid(uid: string): Promise<boolean> {
  const snap = await adminDb.collection('users').doc(uid).get();
  if (!snap.exists) return false;
  const data = snap.data()!;
  return data.role === 'superadmin' ||
    (Array.isArray(data.roles) && data.roles.includes('superadmin'));
}
