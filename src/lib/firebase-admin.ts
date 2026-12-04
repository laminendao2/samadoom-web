import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

function initAdmin() {
  if (getApps().length) return getApp();

  const rawKey = process.env.FIREBASE_PRIVATE_KEY ?? '';
  // Vercel stocke parfois la clé avec des guillemets ou des \n échappés — on nettoie les deux
  const privateKey = rawKey
    .replace(/^["']|["']$/g, '')   // supprime les guillemets englobants éventuels
    .replace(/\\n/g, '\n');        // convertit les \n littéraux en vrais sauts de ligne

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;

  // Diagnostic — ne logue JAMAIS la clé privée elle-même
  console.log('[firebase-admin] Init — projectId:', projectId, '| clientEmail:', clientEmail ? clientEmail.slice(0, 20) + '…' : 'MANQUANT', '| privateKey début:', privateKey.slice(0, 27), '| longueur:', privateKey.length);

  if (!projectId || !clientEmail || !privateKey) {
    console.error('[firebase-admin] Variables manquantes:', { projectId: !!projectId, clientEmail: !!clientEmail, privateKey: !!privateKey });
    throw new Error('[firebase-admin] Variables d\'environnement manquantes. Configurez FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY dans Vercel.');
  }

  try {
    const app = initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
    console.log('[firebase-admin] initializeApp OK');
    return app;
  } catch (initErr: unknown) {
    console.error('[firebase-admin] initializeApp ÉCHEC:', String(initErr));
    throw initErr;
  }
}

// Lazy getters — l'initialisation n'a lieu qu'au premier appel depuis une route API,
// jamais au moment du build statique
export function getAdminDb() {
  initAdmin();
  return getFirestore();
}

export function getAdminAuth() {
  initAdmin();
  return getAuth();
}

// Alias pour compatibilité avec les imports existants (adminDb, adminAuth)
// Ces propriétés sont évaluées au moment de l'accès, pas à l'import
export const adminDb = new Proxy({} as ReturnType<typeof getFirestore>, {
  get(_target, prop) {
    return (getAdminDb() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

export const adminAuth = new Proxy({} as ReturnType<typeof getAuth>, {
  get(_target, prop) {
    return (getAdminAuth() as unknown as Record<string | symbol, unknown>)[prop];
  },
});
