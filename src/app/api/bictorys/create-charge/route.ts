import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { PAYDUNYA_PLANS, isPlanId } from '@/lib/plans';
import { verifyRequestUser } from '@/lib/server-auth';

export const preferredRegion = 'cdg1';

const BICTORYS_BASE_URL =
  process.env.BICTORYS_MODE === 'live'
    ? 'https://api.bictorys.com'
    : 'https://api.test.bictorys.com';

const EUR_TO_XOF = 655.957;
const REFERRAL_DISCOUNT = 0.05;

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestUser(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { userId, userEmail } = user;

    const body = await req.json();
    const { plan, referralCode } = body as { plan: string; referralCode?: string };

    if (!isPlanId(plan)) {
      return NextResponse.json({ error: 'Invalid plan' }, { status: 400 });
    }

    const planData = PAYDUNYA_PLANS[plan];
    const baseAmountXOF = Math.round(planData.priceEUR * EUR_TO_XOF);

    // Validate referral code if provided
    let validatedReferralCode: string | null = null;
    let discountApplied = false;
    if (referralCode) {
      const referralDoc = await adminDb
        .collection('referralCodes')
        .doc(referralCode.toUpperCase())
        .get();
      if (referralDoc.exists) {
        validatedReferralCode = referralCode.toUpperCase();
        discountApplied = true;
      }
    }

    const finalAmount = discountApplied
      ? Math.round(baseAmountXOF * (1 - REFERRAL_DISCOUNT))
      : baseAmountXOF;

    const paymentReference = `${userId}-${plan}-${Date.now()}`;
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://samadoom.com';

    const chargeBody = {
      amount: finalAmount,
      currency: 'XOF',
      country: 'SN',
      paymentReference,
      successRedirectUrl: `${siteUrl}/abonnement/success?plan=${plan}`,
      ErrorRedirectUrl: `${siteUrl}/abonnement?status=cancel`,
      merchantReference: validatedReferralCode
        ? `${plan}-ref:${validatedReferralCode}`
        : plan,
      customerObject: userEmail ? { email: userEmail } : undefined,
    };

    const apiKey = process.env.BICTORYS_PRIVATE_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Bictorys not configured' }, { status: 500 });
    }

    const bictorysRes = await fetch(`${BICTORYS_BASE_URL}/pay/v1/charges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': apiKey,
      },
      body: JSON.stringify(chargeBody),
    });

    if (!bictorysRes.ok) {
      const errText = await bictorysRes.text();
      console.error('Bictorys create-charge error:', bictorysRes.status, errText);
      return NextResponse.json(
        { error: 'Payment provider error', detail: errText },
        { status: 502 },
      );
    }

    const data = await bictorysRes.json();

    // Save pending payment to Firestore
    await adminDb
      .collection('payments')
      .doc(paymentReference)
      .set({
        userId,
        userEmail: userEmail ?? null,
        plan,
        amount: finalAmount,
        currency: 'XOF',
        provider: 'bictorys',
        status: 'pending',
        referralCode: validatedReferralCode,
        createdAt: new Date(),
      });

    return NextResponse.json({
      success: true,
      paymentReference,
      checkoutUrl: data.redirectUrl ?? data.link,
      discountApplied,
      finalAmount,
    });
  } catch (err) {
    console.error('create-charge error:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
