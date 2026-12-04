import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

if (!getApps().length) {
  const rawKey = process.env.FIREBASE_PRIVATE_KEY ?? '';
  // Vercel stocke parfois la clé avec des guillemets ou des \n échappés — on nettoie les deux
  const privateKey = rawKey
    .replace(/^["']|["']$/g, '')   // supprime les guillemets englobants éventuels
    .replace(/\\n/g, '\n');        // convertit les \n littéraux en vrais sauts de ligne

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;

  // Diagnostic — ne logue JAMAIS la clé privée elle-même
  console.log('[firebase-admin] Init — projectId:', projectId, '| clientEmail:', clientEmail ? clientEmail.slice(0,20)+'…' : 'MANQUANT', '| privateKey début:', privateKey.slice(0, 27), '| longueur:', privateKey.length);

  if (!projectId || !clientEmail || !privateKey) {
    console.error('[firebase-admin] Variables manquantes:', { projectId: !!projectId, clientEmail: !!clientEmail, privateKey: !!privateKey });
  }

  try {
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
    console.log('[firebase-admin] initializeApp OK');
  } catch (initErr: unknown) {
    console.error('[firebase-admin] initializeApp ÉCHEC:', String(initErr));
  }
}

// Guard: si initializeApp a échoué (env vars absentes en Preview), getApps() est vide
// → on ne throw pas à l'import, les routes lanceront une erreur claire à l'exécution
const isInitialized = getApps().length > 0;

if (!isInitialized) {
  console.error('[firebase-admin] App non initialisée — adminDb/adminAuth indisponibles (env vars manquantes ?)');
}

export const adminDb = isInitialized ? getFirestore() : (null as unknown as ReturnType<typeof getFirestore>);
export const adminAuth = isInitialized ? getAuth() : (null as unknown as ReturnType<typeof getAuth>);
