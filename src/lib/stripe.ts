import Stripe from 'stripe';

let _stripe: Stripe | null = null;

export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('[stripe] STRIPE_SECRET_KEY manquant');
    _stripe = new Stripe(key, { apiVersion: '2026-10-28.endive' });
  }
  return _stripe;
}
