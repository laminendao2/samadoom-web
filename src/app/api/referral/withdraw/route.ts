import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { paydunyaHeaders } from '@/lib/subscription';
import { checkDisburseStatus, settleWithdrawal } from '@/lib/withdrawals';
import { getBonusSettings, releaseDueBonuses } from '@/lib/referralBonus';
import { evaluateWithdrawal } from '@/lib/referralBonusCore';

const PAYDUNYA_BASE = process.env.PAYDUNYA_MODE === 'live'
  ? 'https://app.paydunya.com/api/v2'
  : 'https://app.paydunya.com/sandbox-api/v2';

const WITHDRAW_MODE_MAP: Record<string, string> = {
  'orange-money': 'orange-money-senegal',
  'wave':         'wave-senegal',
  'free-money':   'free-money-senegal',
};

const MIN_WITHDRAW = 2000; // FCFA (valeur par défaut — le minimum réel vient des réglages)
const MAX_WITHDRAW = 500000; // FCFA par retrait

export async function POST(req: NextRequest) {
  try {
    // 1. Auth
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Non authentifie' }, { status: 401 });
    }
    let uid: string;
    try {
      const decoded = await getAuth().verifyIdToken(authHeader.slice(7));
      uid = decoded.uid;
    } catch {
      return NextResponse.json({ error: 'Token invalide' }, { status: 401 });
    }

    const { amount, operator, expectedNet } = await req.json();

    // 2. Validation montant et opérateur
    if (!amount || !operator) {
      return NextResponse.json({ error: 'Champs manquants (amount, operator)' }, { status: 400 });
    }
    // Le montant doit être un entier : une chaîne ou un décimal fausserait le solde
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount > MAX_WITHDRAW) {
      return NextResponse.json({ error: 'Montant invalide' }, { status: 400 });
    }
    if (typeof operator !== 'string') {
      return NextResponse.json({ error: 'Champs invalides' }, { status: 400 });
    }
    // Règles de retrait (réglages SuperAdmin) + libération des moitiés de bonus échues
    const settings = await getBonusSettings();
    const minWithdraw = settings.withdraw.minAmount; // réglable (plancher 100 dans les réglages)
    if (amount < minWithdraw) {
      return NextResponse.json({ error: `Montant minimum : ${minWithdraw} FCFA` }, { status: 400 });
    }
    await releaseDueBonuses(uid);
    const withdrawMode = Object.prototype.hasOwnProperty.call(WITHDRAW_MODE_MAP, operator)
      ? WITHDRAW_MODE_MAP[operator]
      : undefined;
    if (!withdrawMode) {
      return NextResponse.json({ error: 'Operateur non supporte' }, { status: 400 });
    }

    // 3a. Lire le numéro depuis le profil Firestore (sécurité : ne pas accepter le numéro du body)
    const userDoc = await adminDb.collection('users').doc(uid).get();
    const userData = userDoc.data();
    const rawPhone: string = userData?.phone || '';
    if (!rawPhone) {
      return NextResponse.json({
        error: 'Aucun numéro Mobile Money enregistré. Veuillez l\'ajouter dans votre profil avant de retirer.',
        missingPhone: true,
      }, { status: 400 });
    }
    const cleanPhone = rawPhone.replace(/\s+/g, '').replace(/^(\+\d{1,3}|00\d{1,3})/, '');
    if (!/^\d{7,10}$/.test(cleanPhone)) {
      return NextResponse.json({ error: 'Numéro enregistré invalide. Mettez à jour votre profil.' }, { status: 400 });
    }

    // 3b. Code de parrainage
    const codesSnap = await adminDb.collection('referralCodes')
      .where('userId', '==', uid).limit(1).get();
    if (codesSnap.empty) {
      return NextResponse.json({ error: 'Aucun code de parrainage trouve' }, { status: 404 });
    }
    const codeDoc = codesSnap.docs[0];
    const balance: number = codeDoc.data().balance ?? 0;

    if (balance < amount) {
      return NextResponse.json({ error: `Solde insuffisant (${balance} FCFA disponibles)` }, { status: 400 });
    }

    // Un seul retrait en cours a la fois
    const requestedSnap = await adminDb.collection('withdrawals')
      .where('userId', '==', uid).where('status', '==', 'requested').limit(1).get();
    if (!requestedSnap.empty) {
      return NextResponse.json({ error: 'Une demande de retrait est déjà en attente de validation' }, { status: 409 });
    }
    const pendingSnap = await adminDb.collection('withdrawals')
      .where('userId', '==', uid).where('status', '==', 'pending').limit(1).get();
    if (!pendingSnap.empty) {
      // On tente d'abord de le cloturer avec le statut reel chez PayDunya
      const pendingDoc = pendingSnap.docs[0];
      const pendingToken = pendingDoc.data().disburseToken;
      const real = pendingToken ? await checkDisburseStatus(pendingToken) : 'unknown';
      const ageMs = Date.now() - new Date(String(pendingDoc.data().createdAt ?? 0)).getTime();
      if (!pendingToken && ageMs > 90_000) {
        // Retrait reste sans jeton PayDunya (plantage serveur) : on le ferme et on rembourse
        await settleWithdrawal(pendingDoc.id, 'failed', { failReason: 'Interrompu avant envoi a PayDunya' });
      } else
      if (real === 'success') {
        await settleWithdrawal(pendingDoc.id, 'paid');
      } else if (real === 'failed') {
        await settleWithdrawal(pendingDoc.id, 'failed', { failReason: 'Echec PayDunya' });
      } else {
        return NextResponse.json({ error: 'Un retrait est deja en cours de traitement' }, { status: 409 });
      }
    }

    // Frais éventuels (retrait hors dates fixes ou trop rapproché de la demande précédente)
    const prev = await adminDb.collection('withdrawals').where('userId', '==', uid).get();
    const prevTimes = prev.docs.map(d => String(d.data().createdAt ?? '')).filter(Boolean).sort();
    const lastRequestAt = prevTimes.length ? new Date(prevTimes[prevTimes.length - 1]) : null;
    const evalW = evaluateWithdrawal(settings, amount, new Date(), lastRequestAt);
    if (evalW.fee > 0 && expectedNet !== evalW.net) {
      // L'utilisateur doit confirmer le montant net avant que des frais soient prélevés
      return NextResponse.json({
        error: `Des frais de ${evalW.fee} FCFA (${settings.withdraw.earlyFeePercent} %) s'appliquent : vous recevrez ${evalW.net} FCFA. Confirmez pour continuer.`,
        needsConfirm: true, fee: evalW.fee, net: evalW.net, nextScheduledDate: evalW.nextScheduledDate,
      }, { status: 409 });
    }

    // 4. Transaction atomique : deduire solde + creer retrait
    const withdrawalRef = adminDb.collection('withdrawals').doc();
    await adminDb.runTransaction(async (tx) => {
      const freshCode = await tx.get(codeDoc.ref);
      const freshBalance = freshCode.data()?.balance ?? 0;
      if (freshBalance < amount) throw new Error('Solde insuffisant');
      tx.update(codeDoc.ref, { balance: FieldValue.increment(-amount) });
      tx.set(withdrawalRef, {
        id: withdrawalRef.id,
        userId: uid,
        referralCode: codeDoc.id,
        amount,
        fee: evalW.fee,
        net: evalW.net,
        phone: cleanPhone,
        operator,
        withdrawMode,
        status: settings.withdraw.manualApproval ? 'requested' : 'pending',
        createdAt: new Date().toISOString(),
      });
    });

    // Validation manuelle : on s'arrête ici, le SuperAdmin traite la demande
    if (settings.withdraw.manualApproval) {
      return NextResponse.json({
        success: true,
        withdrawalId: withdrawalRef.id,
        message: `Demande de retrait de ${amount} FCFA enregistrée${evalW.fee ? ` (vous recevrez ${evalW.net} FCFA après frais)` : ''} — elle sera validée prochainement`,
      });
    }

    // 5. PayDunya get-invoice
    try {
    const getInvoiceRes = await fetch(`${PAYDUNYA_BASE}/disburse/get-invoice`, {
      method: 'POST',
      headers: paydunyaHeaders(),
      body: JSON.stringify({
        account_alias: cleanPhone,
        amount: evalW.net,
        withdraw_mode: withdrawMode,
        callback_url: `${process.env.NEXT_PUBLIC_SITE_URL}/api/paydunya/disburse-callback`,
      }),
    });
    const getInvoiceText = await getInvoiceRes.text();
    let getInvoiceData: any = {};
    try { getInvoiceData = JSON.parse(getInvoiceText); } catch {
      throw new Error(`PayDunya get-invoice HTTP ${getInvoiceRes.status} reponse non JSON: ${getInvoiceText.slice(0, 120) || '(vide)'} [mode=${process.env.PAYDUNYA_MODE ?? 'non defini'}]`);
    }
    console.log('PayDunya get-invoice:', getInvoiceData?.response_code);

    if (!getInvoiceData?.disburse_token) {
      const failReason = String(getInvoiceData?.response_text ?? getInvoiceData?.message ?? 'PayDunya error');
      console.error('PayDunya get-invoice FULL response:', JSON.stringify(getInvoiceData));
      await settleWithdrawal(withdrawalRef.id, 'failed', { failReason });
      return NextResponse.json({ error: `PayDunya: ${failReason}` }, { status: 502 });
    }

    const disburseToken: string = getInvoiceData.disburse_token;

    // 6. PayDunya submit-invoice
    const submitRes = await fetch(`${PAYDUNYA_BASE}/disburse/submit-invoice`, {
      method: 'POST',
      headers: paydunyaHeaders(),
      body: JSON.stringify({ disburse_invoice: disburseToken }),
    });
    const submitText = await submitRes.text();
    let submitData: any = {};
    try { submitData = JSON.parse(submitText); } catch {
      throw new Error(`PayDunya submit-invoice HTTP ${submitRes.status} reponse non JSON: ${submitText.slice(0, 120) || '(vide)'}`);
    }
    console.log('PayDunya submit-invoice:', submitData?.response_code, submitData?.status);

    await withdrawalRef.update({
      disburseToken,
      paydunyaSubmitResponse: submitData,
      updatedAt: new Date().toISOString(),
    });

    // 7. Issue du virement : on ne laisse pas un retrait "pending" si PayDunya a deja tranche
    const submitStatus = String(submitData?.status ?? '').toLowerCase();
    if (submitData?.response_code === '00' && submitStatus !== 'pending' && submitStatus !== 'failed') {
      await settleWithdrawal(withdrawalRef.id, 'paid');
    } else if (submitData?.response_code !== '00' || submitStatus === 'failed') {
      // Reponse d'erreur : on demande le statut reel avant de rembourser
      const real = await checkDisburseStatus(disburseToken);
      if (real === 'success') {
        await settleWithdrawal(withdrawalRef.id, 'paid');
      } else if (real === 'failed' || real === 'created') {
        await settleWithdrawal(withdrawalRef.id, 'failed', {
          failReason: String(submitData?.response_text ?? 'Echec PayDunya'),
        });
        return NextResponse.json({ error: 'Le virement a echoue. Votre solde a ete recredite.' }, { status: 502 });
      }
      // pending / unknown : reste en attente, le webhook tranchera
    }

    return NextResponse.json({
      success: true,
      withdrawalId: withdrawalRef.id,
      message: `Retrait de ${amount} FCFA en cours`,
    });
    } catch (payErr) {
      // Exception pendant l'appel PayDunya : on ne laisse pas le solde debite sans virement
      const failReason = `Exception: ${payErr instanceof Error ? payErr.message : String(payErr)}`.slice(0, 300);
      console.error('Withdraw PayDunya exception:', payErr);
      const cur = await withdrawalRef.get();
      if (cur.data()?.status === 'pending' && !cur.data()?.disburseToken) {
        await settleWithdrawal(withdrawalRef.id, 'failed', { failReason });
        return NextResponse.json({ error: `Virement impossible (${failReason}). Votre solde a ete recredite.` }, { status: 502 });
      }
      throw payErr;
    }

  } catch (err) {
    console.error('Withdraw error:', err);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
