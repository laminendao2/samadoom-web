import { NextRequest, NextResponse } from 'next/server';
import { RtcTokenBuilder, RtcRole } from 'agora-token';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { verifyRequestUser } from '@/lib/server-auth';

// ⚠️ Route appelée par le mobile avec un header Authorization : sans cette région,
// le WAF Cloudflare supprime le header (voir CLAUDE.md).
export const preferredRegion = 'cdg1';

const APP_ID = process.env.AGORA_APP_ID ?? 'fa1b8525b15f4ab7a48ba7899898fc22';
const APP_CERTIFICATE = process.env.AGORA_APP_CERTIFICATE ?? '';

// Règles d'un cours vidéo (maîtrise des coûts Agora)
const MAX_COURSE_SECONDS = 3600; // 1 heure par cours
const MAX_STUDENTS = 2;          // 2 élèves + le professeur

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: message, code }, { status });
}

/** Abonnement actif : mêmes sources que l'app (SuperAdmin manuel, PayDunya web, RevenueCat via webhook). */
function hasActiveSubscription(d: FirebaseFirestore.DocumentData): boolean {
  const now = Date.now();
  const end = d.subscriptionEnd?.toDate ? d.subscriptionEnd.toDate().getTime() : (d.subscriptionEnd ? new Date(d.subscriptionEnd).getTime() : 0);
  if (end > now) return true;
  if (d.isPro === true && d.planExpiresAt && new Date(d.planExpiresAt).getTime() > now) return true;
  return false;
}
function hasRole(d: FirebaseFirestore.DocumentData, role: string): boolean {
  return d.role === role || (Array.isArray(d.roles) && d.roles.includes(role));
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const channelName = searchParams.get('channel');
  const uid = parseInt(searchParams.get('uid') ?? '', 10);
  const as = searchParams.get('as') === 'eleve' ? 'eleve' : 'prof'; // « prof » couvre aussi le partage d'écran
  const roomKey = searchParams.get('room') ?? '';                      // UID du prof (salle) — élèves

  if (!channelName || !Number.isFinite(uid) || uid <= 0) return fail(400, 'bad_request', 'Paramètres invalides.');
  if (!APP_CERTIFICATE) return fail(500, 'not_configured', 'Vidéo indisponible pour le moment.');

  // 1. Identité : Firebase ID token obligatoire
  const caller = await verifyRequestUser(req);
  if (!caller) {
    const sent = !!(req.headers.get('authorization') || req.headers.get('x-firebase-token'));
    return fail(401, 'unauthenticated', sent ? 'Connexion requise (jeton refusé par le serveur).' : 'Connexion requise (jeton non reçu par le serveur).');
  }

  const userSnap = await adminDb.collection('users').doc(caller.uid).get();
  if (!userSnap.exists) return fail(403, 'no_profile', 'Profil introuvable.');
  const user = userSnap.data()!;
  const superAdmin = hasRole(user, 'superadmin');

  // 2. Abonnement obligatoire (professeur ET élèves), sauf SuperAdmin
  if (!superAdmin && !hasActiveSubscription(user)) {
    return fail(403, 'subscription_required',
      as === 'prof'
        ? 'Un abonnement actif est nécessaire pour démarrer un cours vidéo.'
        : 'Un abonnement actif est nécessaire pour rejoindre un cours vidéo.');
  }

  let expireTs = Math.floor(Date.now() / 1000) + MAX_COURSE_SECONDS;

  if (as === 'prof') {
    // 3a. Professeur : seulement pour sa propre salle
    if (!superAdmin && !hasRole(user, 'professeur')) return fail(403, 'not_professor', 'Réservé aux professeurs.');
    const roomSnap = await adminDb.collection('videoRooms').doc(caller.uid).get();
    const room = roomSnap.exists ? roomSnap.data()! : null;
    if (room && room.channelName === channelName) {
      // Cours déjà démarré (ex. jeton du partage d'écran) : l'heure part du début du cours
      const startedMs = room.startedAt?.toDate ? room.startedAt.toDate().getTime() : 0;
      if (startedMs) expireTs = Math.floor(startedMs / 1000) + MAX_COURSE_SECONDS;
      if (expireTs - Math.floor(Date.now() / 1000) < 30) return fail(403, 'course_time_over', 'La durée maximale d’1 heure est atteinte.');
    }
  } else {
    // 3b. Élève : la salle doit exister, être active, correspondre au canal, et l'élève être invité
    if (!roomKey) return fail(400, 'bad_request', 'Salle manquante.');
    const roomRef = adminDb.collection('videoRooms').doc(roomKey);
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists) return { err: fail(404, 'room_closed', 'Ce cours n’est pas ouvert.') };
      const room = snap.data()!;
      if (!room.active || room.channelName !== channelName) return { err: fail(404, 'room_closed', 'Ce cours n’est pas ouvert.') };
      const invited: string[] = Array.isArray(room.invitedEleves) ? room.invitedEleves : [];
      if (invited.length > 0 && !invited.includes(caller.uid) && !superAdmin) {
        return { err: fail(403, 'not_invited', 'Vous n’êtes pas invité à ce cours.') };
      }
      const startedMs = room.startedAt?.toDate ? room.startedAt.toDate().getTime() : 0;
      const ts = startedMs ? Math.floor(startedMs / 1000) + MAX_COURSE_SECONDS : expireTs;
      if (ts - Math.floor(Date.now() / 1000) < 30) return { err: fail(403, 'course_time_over', 'La durée maximale d’1 heure est atteinte.') };
      const admitted: string[] = Array.isArray(room.admittedEleves) ? room.admittedEleves : [];
      if (!admitted.includes(caller.uid)) {
        if (admitted.length >= MAX_STUDENTS) return { err: fail(403, 'room_full', `Ce cours est complet (${MAX_STUDENTS} élèves maximum).`) };
        tx.update(roomRef, { admittedEleves: FieldValue.arrayUnion(caller.uid) });
      }
      return { ts };
    });
    if ('err' in result && result.err) return result.err;
    expireTs = (result as { ts: number }).ts;
  }

  // 4. Jeton : expire à la fin de l'heure du cours (Agora déconnecte alors l'utilisateur)
  const token = RtcTokenBuilder.buildTokenWithUid(
    APP_ID, APP_CERTIFICATE, channelName, uid, RtcRole.PUBLISHER, expireTs, expireTs,
  );
  return NextResponse.json({ token, appId: APP_ID, expiresAt: expireTs });
}
