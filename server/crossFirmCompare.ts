import type {
  CrossFirmCompareFilters,
  CrossFirmCompareResponse,
  CrossFirmFirmStat,
  CrossFirmPlanItem,
  CrossFirmPriceBasis,
  CrossFirmSortKey,
  PlanFormat,
  PropPlan,
  TraderProfile,
} from '../src/types';
import { computeApprovalBusinessDays, evaluatePlan, sanitizeTraderProfile } from './calc';

export const DEFAULT_CROSS_FIRM_FILTERS: CrossFirmCompareFilters = {
  minTarget: null,
  maxTarget: null,
  minPrice: null,
  maxPrice: null,
  minLeverage: null,
  priceBasis: 'current',
  onlyPromo: false,
  firms: [],
  format: 'all',
  sortBy: 'score',
  search: '',
};

const VALID_SORT_KEYS: ReadonlySet<CrossFirmSortKey> = new Set([
  'score',
  'price_asc',
  'leverage_desc',
  'target_asc',
  'target_desc',
  'target_dd_asc',
  'payout_desc',
  'folego_desc',
]);

const VALID_FORMATS: ReadonlySet<'all' | PlanFormat> = new Set([
  'all',
  'sem_prazo',
  'direto_remunerado',
  'prazo_fixo',
  'avaliacao',
]);

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function optionalPositiveNumber(value: unknown, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(max, n);
}

export function sanitizeCrossFirmFilters(raw: unknown): CrossFirmCompareFilters {
  const src = raw && typeof raw === 'object' ? (raw as Partial<CrossFirmCompareFilters>) : {};

  let minTarget = optionalPositiveNumber(src.minTarget, 10_000_000);
  let maxTarget = optionalPositiveNumber(src.maxTarget, 10_000_000);
  if (minTarget !== null && maxTarget !== null && minTarget > maxTarget) {
    [minTarget, maxTarget] = [maxTarget, minTarget];
  }

  let minPrice = optionalPositiveNumber(src.minPrice, 1_000_000);
  let maxPrice = optionalPositiveNumber(src.maxPrice, 1_000_000);
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }

  const minLeverage = optionalPositiveNumber(src.minLeverage, 1_000);
  const priceBasis: CrossFirmPriceBasis = src.priceBasis === 'full' ? 'full' : 'current';
  const format = VALID_FORMATS.has(src.format as 'all' | PlanFormat)
    ? (src.format as 'all' | PlanFormat)
    : 'all';
  const sortBy = VALID_SORT_KEYS.has(src.sortBy as CrossFirmSortKey)
    ? (src.sortBy as CrossFirmSortKey)
    : 'score';

  const firms = Array.isArray(src.firms)
    ? Array.from(
        new Set(
          src.firms
            .filter((f): f is string => typeof f === 'string')
            .map((f) => f.trim())
            .filter(Boolean)
            .slice(0, 50),
        ),
      )
    : [];

  const search = typeof src.search === 'string' ? src.search.trim().slice(0, 120) : '';

  return {
    minTarget,
    maxTarget,
    minPrice,
    maxPrice,
    minLeverage,
    priceBasis,
    onlyPromo: Boolean(src.onlyPromo),
    firms,
    format,
    sortBy,
    search,
  };
}

function buildCrossFirmItem(
  metrics: ReturnType<typeof evaluatePlan>,
  priceBasis: CrossFirmPriceBasis,
): CrossFirmPlanItem {
  const { plan, isPromoExpired } = metrics;
  const activationFee =
    typeof plan.activationFee === 'number' &&
    Number.isFinite(plan.activationFee) &&
    plan.activationFee > 0
      ? plan.activationFee
      : 0;
  const currentFee =
    plan.fee !== null && plan.fee !== undefined && Number.isFinite(plan.fee) ? plan.fee : null;
  const baseFullPrice =
    plan.feeFull !== null && plan.feeFull !== undefined && Number.isFinite(plan.feeFull)
      ? plan.feeFull
      : currentFee;

  const activeCurrentBase =
    isPromoExpired && baseFullPrice !== null ? baseFullPrice : (currentFee ?? baseFullPrice);
  const selectedBase = priceBasis === 'full' ? baseFullPrice : activeCurrentBase;
  const effectivePrice = selectedBase !== null ? selectedBase + activationFee : null;
  const fullPrice = baseFullPrice !== null ? baseFullPrice + activationFee : null;

  const hasNumericDiscount =
    !isPromoExpired &&
    currentFee !== null &&
    baseFullPrice !== null &&
    baseFullPrice > currentFee + 0.01;
  const hasPromo =
    !isPromoExpired &&
    (hasNumericDiscount || Boolean(plan.coupon?.trim()) || Boolean(plan.discountLabel?.trim()));

  const savingsAmount = hasNumericDiscount
    ? (baseFullPrice as number) - (currentFee as number)
    : null;
  const savingsPct =
    hasNumericDiscount && fullPrice !== null && fullPrice > 0
      ? ((savingsAmount as number) / fullPrice) * 100
      : null;

  const effectiveLeverage =
    effectivePrice !== null && effectivePrice > 0 && plan.drawdown > 0
      ? plan.drawdown / effectivePrice
      : null;

  return {
    metrics,
    effectivePrice,
    fullPrice,
    activationFee,
    hasPromo,
    savingsAmount,
    savingsPct,
    effectiveLeverage,
  };
}

function compareItems(a: CrossFirmPlanItem, b: CrossFirmPlanItem, sortBy: CrossFirmSortKey): number {
  switch (sortBy) {
    case 'price_asc': {
      const pa = a.effectivePrice ?? Infinity;
      const pb = b.effectivePrice ?? Infinity;
      if (Math.abs(pa - pb) > 0.01) return pa - pb;
      return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
    }
    case 'leverage_desc': {
      const la = a.effectiveLeverage ?? -1;
      const lb = b.effectiveLeverage ?? -1;
      if (Math.abs(la - lb) > 0.01) return lb - la;
      return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
    }
    case 'target_asc':
      if (a.metrics.plan.target !== b.metrics.plan.target) {
        return a.metrics.plan.target - b.metrics.plan.target;
      }
      return (a.effectivePrice ?? Infinity) - (b.effectivePrice ?? Infinity);
    case 'target_desc':
      if (a.metrics.plan.target !== b.metrics.plan.target) {
        return b.metrics.plan.target - a.metrics.plan.target;
      }
      return (a.effectivePrice ?? Infinity) - (b.effectivePrice ?? Infinity);
    case 'target_dd_asc':
      if (Math.abs(a.metrics.targetToDdRatio - b.metrics.targetToDdRatio) > 0.001) {
        return a.metrics.targetToDdRatio - b.metrics.targetToDdRatio;
      }
      return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
    case 'payout_desc':
      if (a.metrics.plan.payoutPct !== b.metrics.plan.payoutPct) {
        return b.metrics.plan.payoutPct - a.metrics.plan.payoutPct;
      }
      return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
    case 'folego_desc':
      if (Math.abs(a.metrics.setup.folegoDays - b.metrics.setup.folegoDays) > 0.05) {
        return b.metrics.setup.folegoDays - a.metrics.setup.folegoDays;
      }
      return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
    case 'score':
    default:
      if (b.metrics.mesaLabScore !== a.metrics.mesaLabScore) {
        return b.metrics.mesaLabScore - a.metrics.mesaLabScore;
      }
      return (b.effectiveLeverage ?? -1) - (a.effectiveLeverage ?? -1);
  }
}

export function computeCrossFirmComparison(
  plans: PropPlan[],
  rawProfile: Partial<TraderProfile>,
  rawFilters: Partial<CrossFirmCompareFilters>,
  referenceDateIso = new Date().toISOString().slice(0, 10),
): CrossFirmCompareResponse {
  const profile = sanitizeTraderProfile(rawProfile);
  const filters = sanitizeCrossFirmFilters(rawFilters);
  const effectiveStartDate = profile.startDate || referenceDateIso;
  const calendarForEval = profile.startDate
    ? computeApprovalBusinessDays(effectiveStartDate, profile.approvalDays)
    : null;

  const validPlans = plans.filter(
    (p) =>
      p &&
      typeof p.id === 'string' &&
      typeof p.firm === 'string' &&
      p.firm.trim().length > 0 &&
      Number.isFinite(p.target) &&
      p.target > 0 &&
      Number.isFinite(p.drawdown) &&
      p.drawdown > 0,
  );

  const allItems = validPlans.map((plan) =>
    buildCrossFirmItem(
      evaluatePlan(plan, profile, referenceDateIso, calendarForEval),
      filters.priceBasis,
    ),
  );

  const selectedFirmKeys = new Set(filters.firms.map((f) => normalizeText(f)));
  const searchQuery = normalizeText(filters.search);

  const matchesNonFirmFilters = (item: CrossFirmPlanItem): boolean => {
    const { plan, planFormat } = item.metrics;

    if (filters.minTarget !== null && plan.target < filters.minTarget) return false;
    if (filters.maxTarget !== null && plan.target > filters.maxTarget) return false;

    if (filters.minPrice !== null) {
      if (item.effectivePrice === null || item.effectivePrice < filters.minPrice) return false;
    }
    if (filters.maxPrice !== null) {
      if (item.effectivePrice === null || item.effectivePrice > filters.maxPrice) return false;
    }

    if (filters.minLeverage !== null) {
      if (
        item.effectiveLeverage === null ||
        item.effectiveLeverage < filters.minLeverage - 0.001
      ) {
        return false;
      }
    }

    if (filters.onlyPromo && !item.hasPromo) return false;
    if (filters.format !== 'all' && planFormat !== filters.format) return false;

    if (searchQuery) {
      const hay = normalizeText(
        `${plan.firm} ${plan.name} ${plan.category ?? ''} ${plan.coupon ?? ''} ${plan.discountLabel ?? ''} ${plan.notes ?? ''}`,
      );
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  };

  // Compute per-firm totals & matches (before applying firm toggle) so firm filter buttons stay informative
  const firmStatsMap = new Map<string, CrossFirmFirmStat>();
  for (const item of allItems) {
    const firm = item.metrics.plan.firm.trim();
    const existing = firmStatsMap.get(firm) ?? {
      firm,
      totalCount: 0,
      matchedCount: 0,
      promoCount: 0,
    };
    existing.totalCount += 1;
    if (item.hasPromo) existing.promoCount += 1;
    if (matchesNonFirmFilters(item)) {
      existing.matchedCount += 1;
    }
    firmStatsMap.set(firm, existing);
  }

  const availableFirms = Array.from(firmStatsMap.values()).sort((a, b) =>
    a.firm.localeCompare(b.firm, 'pt-BR'),
  );

  const matchedPlans = allItems
    .filter((item) => {
      if (selectedFirmKeys.size > 0 && !selectedFirmKeys.has(normalizeText(item.metrics.plan.firm))) {
        return false;
      }
      return matchesNonFirmFilters(item);
    })
    .sort((a, b) => compareItems(a, b, filters.sortBy));

  // Pick 1 best champion per distinct firm from matchedPlans
  const championByFirm = new Map<string, CrossFirmPlanItem>();
  for (const item of matchedPlans) {
    const firmKey = item.metrics.plan.firm.trim();
    if (!championByFirm.has(firmKey)) {
      championByFirm.set(firmKey, item);
    }
  }
  const bestByFirm = Array.from(championByFirm.values());

  const pricedMatches = matchedPlans.filter((i) => i.effectivePrice !== null);
  const leverageMatches = matchedPlans.filter((i) => i.effectiveLeverage !== null);

  const lowestPriceItem =
    pricedMatches.length > 0
      ? [...pricedMatches].sort((a, b) => (a.effectivePrice as number) - (b.effectivePrice as number))[0]
      : null;
  const highestLeverageItem =
    leverageMatches.length > 0
      ? [...leverageMatches].sort(
          (a, b) => (b.effectiveLeverage as number) - (a.effectiveLeverage as number),
        )[0]
      : null;
  const bestValueItem =
    matchedPlans.length > 0
      ? [...matchedPlans].sort((a, b) => compareItems(a, b, 'score'))[0]
      : null;

  const prices = pricedMatches.map((i) => i.effectivePrice as number);
  const targets = matchedPlans.map((i) => i.metrics.plan.target);

  return {
    filters,
    availableFirms,
    matchedPlans,
    bestByFirm,
    summary: {
      firmsRepresented: bestByFirm.length,
      totalFirms: availableFirms.length,
      matchedCount: matchedPlans.length,
      totalCatalogPlans: allItems.length,
      promoCount: matchedPlans.filter((i) => i.hasPromo).length,
      minEffectivePrice: prices.length > 0 ? Math.min(...prices) : null,
      maxEffectivePrice: prices.length > 0 ? Math.max(...prices) : null,
      minTarget: targets.length > 0 ? Math.min(...targets) : null,
      maxTarget: targets.length > 0 ? Math.max(...targets) : null,
      bestValuePlanId: bestValueItem?.metrics.plan.id ?? null,
      lowestPricePlanId: lowestPriceItem?.metrics.plan.id ?? null,
      highestLeveragePlanId: highestLeverageItem?.metrics.plan.id ?? null,
    },
  };
}
