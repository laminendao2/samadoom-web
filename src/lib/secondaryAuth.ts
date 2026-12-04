/**
 * Création de comptes (élèves, professeurs, parents) par un admin SANS le déconnecter :
 * on utilise une 2e instance Firebase Auth, comme l'app mobile (secondaryAuth).
 */
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import app from '@/lib/firebase';

function secondaryAuth() {
  const name = 'admin-secondary';
  const existing = getApps().find(a => a.name === name);
  const secApp = existing || initializeApp(app.options, name);
  return getAuth(secApp ?? getApp(name));
}

export function tempPassword(prefix: string) {
  return prefix + Math.random().toString(36).slice(2, 8) + '!';
}

/** Crée le compte de connexion et renvoie son uid (l'admin reste connecté). */
export async function createAccount(email: string, password: string): Promise<string> {
  const a = secondaryAuth();
  const cred = await createUserWithEmailAndPassword(a, email, password);
  await signOut(a).catch(() => {});
  return cred.user.uid;
}
