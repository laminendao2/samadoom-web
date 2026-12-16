// Plans PayDunya (web) — source unique pour les montants et les durées.
// `amount` = prix réellement facturé (prix de lancement le cas échéant).
// `regularAmount` = prix de référence affiché barré.

// Les plans `premium_*` donnent le même accès que le Pro + `tier: 'premium'` (cours privés vidéo).
export type PlanId = 'semaine' | 'mensuel' | 'annuel' | 'premium_mensuel' | 'premium_annuel';

export interface PlanConfig {
  name: string;
  amount: number; // FCFA facturés
  regularAmount: number; // FCFA, prix normal (barré si > amount)
  description: string;
  tier?: 'premium'; // absent = Pro
}

export const PAYDUNYA_PLANS: Record<PlanId, PlanConfig> = {
  semaine: {
    name: 'Abonnement Hebdomadaire',
    amount: 500, // prix de lancement (pas de prix barré défini)
    regularAmount: 500,
    description: 'Accès complet Sama Doom — 1 semaine (prix de lancement)',
  },
  mensuel: {
    name: 'Abonnement Mensuel',
    amount: 1500, // prix de lancement
    regularAmount: 3000,
    description: 'Accès complet Sama Doom — 1 mois (prix de lancement)',
  },
  annuel: {
    name: 'Abonnement Annuel',
    amount: 15000, // prix de lancement
    regularAmount: 24000,
    description: 'Accès complet Sama Doom — 12 mois (prix de lancement)',
  },
  premium_mensuel: {
    name: 'Abonnement Premium Mensuel',
    amount: 3000,
    regularAmount: 3000,
    description: 'Sama Doom Premium (cours privés vidéo inclus) — 1 mois',
    tier: 'premium',
  },
  premium_annuel: {
    name: 'Abonnement Premium Annuel',
    amount: 24000,
    regularAmount: 24000,
    description: 'Sama Doom Premium (cours privés vidéo inclus) — 12 mois',
    tier: 'premium',
  },
};

/** Niveau donné par un plan : 'premium' pour les plans premium_*, sinon null (Pro). */
export function planTier(plan: string): 'premium' | null {
  return plan === 'premium_mensuel' || plan === 'premium_annuel' ? 'premium' : null;
}

export function isPlanId(plan: unknown): plan is PlanId {
  return typeof plan === 'string' && plan in PAYDUNYA_PLANS;
}

/** Date de fin d'abonnement pour un plan, à partir de `from` (défaut : maintenant). */
export function computePlanExpiry(plan: string, from: Date = new Date()): Date {
  const expiresAt = new Date(from);
  if (plan === 'semaine') {
    expiresAt.setDate(expiresAt.getDate() + 7);
  } else if (plan === 'annuel' || plan === 'premium_annuel') {
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
  } else {
    expiresAt.setMonth(expiresAt.getMonth() + 1);
  }
  return expiresAt;
}

export const PLAN_LABELS: Record<string, string> = {
  semaine: 'Hebdomadaire',
  mensuel: 'Mensuel',
  annuel: 'Annuel',
  premium_mensuel: 'Premium Mensuel',
  premium_annuel: 'Premium Annuel',
};
