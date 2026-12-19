export const PLAN_IDS = ['lite', 'plus', 'premium'] as const;

export type PlanId = (typeof PLAN_IDS)[number];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  priceFormatted: string;
  durationMonths: number;
  maxPhotos: number | null;
  maxVideoMinutes: number;
  guestbookPrompts: boolean;
  popular?: boolean;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  lite: {
    id: 'lite',
    name: 'Lite',
    priceFormatted: '14,90 €',
    durationMonths: 6,
    maxPhotos: 1500,
    maxVideoMinutes: 30,
    guestbookPrompts: false,
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    priceFormatted: '29,90 €',
    durationMonths: 12,
    maxPhotos: 5000,
    maxVideoMinutes: 300,
    guestbookPrompts: true,
    popular: true,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    priceFormatted: '49,90 €',
    durationMonths: 24,
    maxPhotos: null,
    maxVideoMinutes: 720,
    guestbookPrompts: true,
  },
};

const PLAN_RANK: Record<PlanId, number> = {
  lite: 0,
  plus: 1,
  premium: 2,
};

export function higherPlan(a: PlanId, b: PlanId): PlanId {
  return PLAN_RANK[a] >= PLAN_RANK[b] ? a : b;
}

export function planSupportsGuestbookPrompts(planId?: PlanId): boolean {
  return planId ? PLANS[planId].guestbookPrompts : false;
}

export function isValidPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && (PLAN_IDS as readonly string[]).includes(value);
}

export function addMonths(base: Date, months: number): Date {
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth() + months;
  const day = base.getUTCDate();
  const target = new Date(
    Date.UTC(
      year,
      month,
      1,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds()
    )
  );
  const daysInTargetMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(day, daysInTargetMonth));
  return target;
}
