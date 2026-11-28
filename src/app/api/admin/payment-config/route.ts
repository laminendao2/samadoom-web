import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { verifyRequestUser } from '@/lib/server-auth';

export const preferredRegion = 'cdg1';

const CONFIG_DOC = 'config/payments';

export interface ProviderConfig {
  enabled: boolean;
  visibleTo?: string[]; // si présent : visible uniquement à ces emails même si enabled=false
}

export interface PaymentConfig {
  paydunya: ProviderConfig;
  cinetpay: ProviderConfig;
}

const DEFAULT_CONFIG: PaymentConfig = {
  paydunya: { enabled: false, visibleTo: ['amourcool@gmail.com'] },
  cinetpay: { enabled: true },
};

/** GET — lecture publique (pas besoin d'auth, la page abonnement l'appelle) */
export async function GET() {
  try {
    const snap = await adminDb.doc(CONFIG_DOC).get();
    const data = snap.exists ? (snap.data() as PaymentConfig) : DEFAULT_CONFIG;
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(DEFAULT_CONFIG);
  }
}

/** POST — écriture réservée superadmin */
export async function POST(req: NextRequest) {
  const authUser = await verifyRequestUser(req);
  if (!authUser) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

  const callerSnap = await adminDb.collection('users').doc(authUser.uid).get();
  const caller = callerSnap.data();
  const isSuperAdmin =
    caller?.role === 'superadmin' ||
    (Array.isArray(caller?.roles) && caller.roles.includes('superadmin'));
  if (!isSuperAdmin) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  // On merge pour ne pas écraser les champs non envoyés
  const current = await adminDb.doc(CONFIG_DOC).get();
  const existing: PaymentConfig = current.exists
    ? (current.data() as PaymentConfig)
    : DEFAULT_CONFIG;

  const updated: PaymentConfig = {
    paydunya: { ...existing.paydunya, ...(body.paydunya ?? {}) },
    cinetpay: { ...existing.cinetpay, ...(body.cinetpay ?? {}) },
  };

  await adminDb.doc(CONFIG_DOC).set(updated);
  return NextResponse.json({ ok: true, config: updated });
}
