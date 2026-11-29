import { NextRequest, NextResponse } from 'next/server';
import { activateBictorysPayment } from '@/lib/subscription';

export const preferredRegion = 'cdg1';

// Bictorys GET verification probe
export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  try {
    const secret = req.headers.get('X-Secret-Key');
    const expectedSecret = process.env.BICTORYS_WEBHOOK_SECRET;

    if (!expectedSecret || secret !== expectedSecret) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { status, paymentReference, amount } = body as {
      status?: string;
      paymentReference?: string;
      amount?: number;
    };

    if (status !== 'SUCCEEDED') {
      // Not a success event — acknowledge without action
      return NextResponse.json({ received: true, skipped: true });
    }

    if (!paymentReference) {
      return NextResponse.json({ error: 'Missing paymentReference' }, { status: 400 });
    }

    const result = await activateBictorysPayment(paymentReference, amount);

    return NextResponse.json({ received: true, result: result.result });
  } catch (err) {
    console.error('bictorys/webhook error:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
