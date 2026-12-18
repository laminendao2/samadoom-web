// Bonus de parrainage direct — logique PURE (aucun accès Firestore) pour pouvoir la tester.
// Montants "bonus total" : ils REMPLACENT les 10 % du niveau 1 sur le premier paiement du filleul.

export type BonusPlanId = 'semaine' | 'mensuel' | 'premium_mensuel' | 'annuel' | 'premium_annuel';

export interface ReferralBonusSettings {
  enabled: boolean;                       // interrupteur général (OFF par défaut)
  endDate: string | null;                 // fin de la promotion (ISO) ; null = pas de fin
  amounts: Record<BonusPlanId, number>;   // bonus TOTAL par plan (FCFA)
  monthlyCapPerReferrer: number;          // plafond de bonus par parrain et par mois (0 = illimité)
  holdDays: number;                       // la 1re moitié devient retirable après ce délai
  secondHalfWindowDays: { weekly: number; monthly: number }; // délai pour que le filleul repaie
  annualStayDays: number;                 // plans annuels : la 2e moitié après N jours
  freeProWeek: { enabled: boolean; maxPerMonth: number };    // 1 semaine Pro offerte au parrain
  withdraw: {
    minAmount: number;                    // FCFA
    scheduleDays: number[];               // jours du mois de paiement gratuit (ex. 1 et 15)
    earlyFeePercent: number;              // frais si retrait hors date / trop rapproché
    earlyWindowDays: number;              // "moins de N jours après la demande précédente"
    manualApproval: boolean;              // true = le retrait attend la validation du SuperAdmin
  };
}

export const DEFAULT_BONUS_SETTINGS: ReferralBonusSettings = {
  enabled: false,
  endDate: null,
  amounts: { semaine: 100, mensuel: 400, premium_mensuel: 800, annuel: 3000, premium_annuel: 5000 },
  monthlyCapPerReferrer: 20000,
  holdDays: 14,
  secondHalfWindowDays: { weekly: 21, monthly: 45 },
  annualStayDays: 60,
  freeProWeek: { enabled: true, maxPerMonth: 4 },
  withdraw: { minAmount: 2000, scheduleDays: [1, 15], earlyFeePercent: 5, earlyWindowDays: 14, manualApproval: false },
};

const num = (v: unknown, d: number, min = 0, max = 10_000_000): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Fusionne un document Firestore (éventuellement partiel/invalide) avec les valeurs par défaut. */
export function normalizeBonusSettings(raw: unknown): ReferralBonusSettings {
  const d = DEFAULT_BONUS_SETTINGS;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const a = (r.amounts ?? {}) as Record<string, unknown>;
  const w = (r.withdraw ?? {}) as Record<string, unknown>;
  const s = (r.secondHalfWindowDays ?? {}) as Record<string, unknown>;
  const f = (r.freeProWeek ?? {}) as Record<string, unknown>;
  const days = Array.isArray(w.scheduleDays)
    ? (w.scheduleDays as unknown[]).map(x => num(x, 0, 1, 28)).filter(x => x >= 1)
    : d.withdraw.scheduleDays;
  const end = typeof r.endDate === 'string' && !isNaN(new Date(r.endDate).getTime()) ? r.endDate : null;
  return {
    enabled: r.enabled === true,
    endDate: end,
    amounts: {
      semaine: num(a.semaine, d.amounts.semaine),
      mensuel: num(a.mensuel, d.amounts.mensuel),
      premium_mensuel: num(a.premium_mensuel, d.amounts.premium_mensuel),
      annuel: num(a.annuel, d.amounts.annuel),
      premium_annuel: num(a.premium_annuel, d.amounts.premium_annuel),
    },
    monthlyCapPerReferrer: num(r.monthlyCapPerReferrer, d.monthlyCapPerReferrer),
    holdDays: num(r.holdDays, d.holdDays, 0, 90),
    secondHalfWindowDays: {
      weekly: num(s.weekly, d.secondHalfWindowDays.weekly, 1, 365),
      monthly: num(s.monthly, d.secondHalfWindowDays.monthly, 1, 365),
    },
    annualStayDays: num(r.annualStayDays, d.annualStayDays, 1, 365),
    freeProWeek: {
      enabled: f.enabled === undefined ? d.freeProWeek.enabled : f.enabled === true,
      maxPerMonth: num(f.maxPerMonth, d.freeProWeek.maxPerMonth, 0, 100),
    },
    withdraw: {
      minAmount: num(w.minAmount, d.withdraw.minAmount, 100),
      scheduleDays: days.length ? days : d.withdraw.scheduleDays,
      earlyFeePercent: num(w.earlyFeePercent, d.withdraw.earlyFeePercent, 0, 50),
      earlyWindowDays: num(w.earlyWindowDays, d.withdraw.earlyWindowDays, 0, 90),
      manualApproval: w.manualApproval === undefined ? d.withdraw.manualApproval : w.manualApproval === true,
    },
  };
}

export const isAnnualPlan = (plan: string) => plan === 'annuel' || plan === 'premium_annuel';
export const isBonusPlan = (plan: string): plan is BonusPlanId =>
  plan === 'semaine' || plan === 'mensuel' || plan === 'premium_mensuel' || plan === 'annuel' || plan === 'premium_annuel';

/** La promotion est-elle active à cet instant ? */
export function bonusActive(s: ReferralBonusSettings, now: Date): boolean {
  if (!s.enabled) return false;
  if (s.endDate && now > new Date(s.endDate)) return false;
  return true;
}

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
export const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export interface BonusPlan {
  total: number;          // bonus total après plafond
  half1: number;          // retirable après holdDays
  half2: number;          // retirable sous condition
  half1ReleaseAt: string;
  half2Type: 'second_payment' | 'stay_days';
  half2NotBefore: string | null;   // stay_days : date à partir de laquelle on libère
  half2Deadline: string | null;    // second_payment : date limite pour repayer
  capped: boolean;
}

/**
 * Calcule le bonus d'un premier paiement.
 * `alreadyThisMonth` = bonus déjà accordés ce mois-ci à ce parrain (pour le plafond).
 * Retourne null si aucun bonus n'est dû (désactivé, plan inconnu, plafond atteint, montant 0).
 */
export function computeBonus(
  s: ReferralBonusSettings, plan: string, now: Date, alreadyThisMonth: number,
): BonusPlan | null {
  if (!bonusActive(s, now) || !isBonusPlan(plan)) return null;
  let total = s.amounts[plan];
  if (total <= 0) return null;
  let capped = false;
  if (s.monthlyCapPerReferrer > 0) {
    const room = Math.max(0, s.monthlyCapPerReferrer - alreadyThisMonth);
    if (room < total) { total = room; capped = true; }
  }
  if (total <= 0) return null;
  const half1 = Math.floor(total / 2);
  const half2 = total - half1;
  const annual = isAnnualPlan(plan);
  const windowDays = plan === 'semaine' ? s.secondHalfWindowDays.weekly : s.secondHalfWindowDays.monthly;
  return {
    total, half1, half2, capped,
    half1ReleaseAt: addDays(now, s.holdDays).toISOString(),
    half2Type: annual ? 'stay_days' : 'second_payment',
    half2NotBefore: annual ? addDays(now, s.annualStayDays).toISOString() : null,
    half2Deadline: annual ? null : addDays(now, windowDays).toISOString(),
  };
}

export type HalfStatus = 'pending' | 'released' | 'lost';

/** Même numéro de téléphone (comparaison sur les 9 derniers chiffres). */
export function samePhone(a: unknown, b: unknown): boolean {
  const n = (x: unknown) => String(x ?? '').replace(/\D/g, '').slice(-9);
  const x = n(a), y = n(b);
  return x.length >= 8 && x === y;
}

export interface WithdrawEvaluation {
  fee: number;
  net: number;
  early: boolean;             // frais appliqués
  reason: 'free_first' | 'free_scheduled' | 'early_fee';
  nextScheduledDate: string;  // prochaine date gratuite (ISO, jour UTC)
}

/** Prochaine date de paiement gratuit (jour du mois ∈ scheduleDays) à partir de `from` (inclus). */
export function nextScheduledDate(from: Date, scheduleDays: number[]): Date {
  const days = [...scheduleDays].sort((x, y) => x - y);
  for (let m = 0; m < 3; m++) {
    for (const day of days) {
      const c = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + m, day));
      if (c >= new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))) return c;
    }
  }
  return from;
}

/**
 * Frais d'un retrait demandé à `now`.
 *  - premier retrait : gratuit ;
 *  - jour de paiement (1er/15) : gratuit ;
 *  - sinon (hors date), ou moins de `earlyWindowDays` jours après la demande précédente : frais.
 */
export function evaluateWithdrawal(
  s: ReferralBonusSettings, amount: number, now: Date, lastRequestAt: Date | null,
): WithdrawEvaluation {
  const w = s.withdraw;
  const next = nextScheduledDate(now, w.scheduleDays).toISOString();
  const isoDay = now.getUTCDate();
  const sinceLast = lastRequestAt ? (now.getTime() - lastRequestAt.getTime()) / 86_400_000 : Infinity;
  let early: boolean; let reason: WithdrawEvaluation['reason'];
  if (!lastRequestAt) { early = false; reason = 'free_first'; }
  else if (sinceLast < w.earlyWindowDays) { early = true; reason = 'early_fee'; }
  else if (w.scheduleDays.includes(isoDay)) { early = false; reason = 'free_scheduled'; }
  else { early = true; reason = 'early_fee'; }
  const fee = early ? Math.ceil(amount * w.earlyFeePercent / 100) : 0;
  return { fee, net: amount - fee, early, reason, nextScheduledDate: next };
}
