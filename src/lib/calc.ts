import type {
  AssetCode,
  HealthySetup,
  PartialExitPlan,
  PlanFit,
  PlanFormat,
  PlanMetrics,
  ProjectionPoint,
  PropPlan,
  SpreadsheetAudit,
  TraderProfile,
  Verdict,
} from '../types';

export const DEFAULT_TRADER_PROFILE: TraderProfile = {
  winRatePct: 70,
  payoff: 1,
  businessDays: 22,
  holidays: 0,
  approvalDays: 60,
  startDate: null,
  asset: 'WDO',
  customPointValue: 1,
  costPerContractWdo: 2.5,
  costPerContractWin: 0.5,
  costPerContractCustom: 1.0,
  preferredContracts: null,
  preferredOpsPerDay: null,
  currentContracts: null,
  desiredContracts: null,
  monthlyIncomeGoal: null,
  onlySimilarPlans: false,
  currentCapital: null,
  traderStage: 'consistente',
  entryStyle: 'entrada_seca',
  entryLotsCount: 3,
  entryLevelStepPts: null,
  partialEnabled: true,
  partialPct: 50,
  partialTargetPts: null,
  moveStopToBreakeven: true,
};

export function getDefaultLevelStepPts(asset: AssetCode): number {
  if (asset === 'WIN') return 50;
  if (asset === 'WDO') return 1;
  return 1;
}

export function classifyPlanFormat(plan: PropPlan): { format: PlanFormat; label: string } {
  const hay = `${plan.category ?? ''} ${plan.name ?? ''} ${plan.payoutNote ?? ''} ${plan.notes ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/\b(direto|remunerad|pular|imediato|instant)/.test(hay)) {
    return { format: 'direto_remunerado', label: 'Simulador Remunerado / Direto' };
  }
  if (/\b(sem\s*prazo|ilimitad)/.test(hay)) {
    return { format: 'sem_prazo', label: 'Sem Prazo' };
  }
  if (plan.maxDays && plan.maxDays > 0) {
    return { format: 'prazo_fixo', label: `Prazo ${plan.maxDays}d` };
  }
  return { format: 'avaliacao', label: 'Sem Prazo' };
}

export function getPointValue(asset: AssetCode, customPointValue = 1): number {
  if (asset === 'WDO') return 10;
  if (asset === 'WIN') return 0.2;
  return customPointValue > 0 ? customPointValue : 1;
}

export function getCostPerContract(asset: AssetCode, profile: TraderProfile): number {
  if (asset === 'WDO') return Math.max(0, profile.costPerContractWdo);
  if (asset === 'WIN') return Math.max(0, profile.costPerContractWin);
  return Math.max(0, profile.costPerContractCustom);
}

export function getHealthyPtsCeiling(asset: AssetCode): {
  minIdeal: number;
  ideal: number;
  max: number;
} {
  if (asset === 'WIN') return { minIdeal: 125, ideal: 200, max: 350 };
  if (asset === 'WDO') return { minIdeal: 2.5, ideal: 4.0, max: 7.0 };
  return { minIdeal: 2.5, ideal: 4.0, max: 7.0 };
}

/**
 * Ideal contract sizing rule: 1 contract for every R$ 800,00 to R$ 1.000,00 of the
 * plan's overall profit target (meta geral), clamped to [1, maxContracts].
 * When no integer yields exactly [800, 1000] R$/ct (e.g. R$ 1.050 or R$ 1.500),
 * picks the integer whose R$/contract is closest to the [800, 1000] range.
 */
export function computeIdealContractRangeForTarget(
  target: number,
  maxContracts: number,
): { minContracts: number; maxContracts: number } {
  const safeMax = Math.max(1, Math.round(maxContracts || 1));
  const safeTarget = Math.max(0, target);
  if (safeTarget <= 0) {
    return { minContracts: 1, maxContracts: 1 };
  }

  const rawMin = Math.ceil(safeTarget / 1000);
  const rawMax = Math.floor(safeTarget / 800);

  if (rawMin <= rawMax) {
    const minC = Math.max(1, Math.min(safeMax, rawMin));
    const maxC = Math.max(minC, Math.min(safeMax, rawMax));
    return { minContracts: minC, maxContracts: maxC };
  }

  // No exact integer inside [800, 1000] R$/ct: choose closest boundary integer
  const low = Math.max(1, Math.min(safeMax, rawMax));
  const high = Math.max(1, Math.min(safeMax, rawMin));
  const distToRange = (ct: number) => {
    const perCt = safeTarget / ct;
    if (perCt < 800) return 800 - perCt;
    if (perCt > 1000) return perCt - 1000;
    return 0;
  };
  const chosen = distToRange(low) <= distToRange(high) ? low : high;
  return { minContracts: chosen, maxContracts: chosen };
}

/**
 * Reserves a 10% safety buffer in business days so the profit target is always reached
 * at least 10% before the stipulated business-day deadline.
 * Example: 40 business days -> 36 target days (4d buffer); 20 -> 18 (2d); 22 -> 19 (3d).
 */
export function computeTargetBusinessDaysWithBuffer(
  totalBusinessDays: number,
  bufferPct = 10,
): { totalBusinessDays: number; targetBusinessDays: number; bufferDays: number } {
  const safeTotal = Math.max(1, Math.round(totalBusinessDays));
  const safePct = Math.max(0, Math.min(50, bufferPct));
  const targetBusinessDays = Math.max(
    1,
    Math.floor((safeTotal * (100 - safePct)) / 100),
  );
  const bufferDays = Math.max(0, safeTotal - targetBusinessDays);
  return {
    totalBusinessDays: safeTotal,
    targetBusinessDays,
    bufferDays,
  };
}

/**
 * Exact mathematical formula correcting the spreadsheet's omitted payoff:
 *   Target = D_G * M - D_L * (M / payoff)
 *   M = Target / (D_G - D_L / payoff)
 *   S = M / payoff
 */
export function computeExactDailyTargets(
  target: number,
  businessDays: number,
  holidays: number,
  winRatePct: number,
  payoff: number,
) {
  const effectiveDays = Math.max(1, Math.round(businessDays - holidays));
  const wr = Math.min(0.99, Math.max(0.01, winRatePct / 100));
  const safePayoff = Math.max(0.1, payoff);
  const daysGain = effectiveDays * wr;
  const daysLoss = effectiveDays * (1 - wr);
  const denom = daysGain - daysLoss / safePayoff;
  const breakevenWinRatePct = (1 / (1 + safePayoff)) * 100;

  if (denom <= 0.0001) {
    return {
      effectiveDays,
      daysGain,
      daysLoss,
      breakevenWinRatePct,
      isViable: false,
      dailyTarget: 0,
      dailyStop: 0,
      expectancyPerDay: 0,
      checkTotal: 0,
    };
  }

  const dailyTarget = target / denom;
  const dailyStop = dailyTarget / safePayoff;
  const expectancyPerDay = wr * dailyTarget - (1 - wr) * dailyStop;
  const checkTotal = daysGain * dailyTarget - daysLoss * dailyStop;

  return {
    effectiveDays,
    daysGain,
    daysLoss,
    breakevenWinRatePct,
    isViable: true,
    dailyTarget,
    dailyStop,
    expectancyPerDay,
    checkTotal,
  };
}

/**
 * Minimum gross payoff (Gain / Loss) needed to break even (before fees) for a given win rate.
 * Example: 40% win rate -> (100 - 40) / 40 = 1.5 (1,5:1).
 */
export function computeMinPayoffForWinRate(winRatePct: number): number {
  const safeWr = Math.min(99, Math.max(1, winRatePct));
  return (100 - safeWr) / safeWr;
}

/**
 * Audits the original LVL Grow spreadsheet formula flaw:
 *   legacyDailyTarget = (target / effectiveDays) * (1 + winRate) / winRate
 *   For target=1070, bd=22, wr=0.70, payoff=1.5 -> R$ 118,12 / R$ 78,74 -> R$ 1.299,29 (+21,4%)
 */
export function computeSpreadsheetAudit(
  target: number,
  businessDays: number,
  holidays: number,
  winRatePct: number,
  payoff: number,
): SpreadsheetAudit {
  const exact = computeExactDailyTargets(target, businessDays, holidays, winRatePct, payoff);
  const effectiveDays = Math.max(1, Math.round(businessDays - holidays));
  const wr = Math.min(0.99, Math.max(0.01, winRatePct / 100));
  const avgPerDay = target / effectiveDays;
  const legacyDailyTarget = (avgPerDay * (1 + wr)) / wr;
  const legacyDailyStop = legacyDailyTarget / Math.max(0.1, payoff);
  const legacyProjectedTotal = exact.daysGain * legacyDailyTarget - exact.daysLoss * legacyDailyStop;
  const legacyDiffAmount = legacyProjectedTotal - target;
  const legacyDiffPct = target > 0 ? (legacyDiffAmount / target) * 100 : 0;

  return {
    exactDailyTarget: exact.dailyTarget,
    exactDailyStop: exact.dailyStop,
    exactCheckTotal: exact.checkTotal,
    legacyDailyTarget,
    legacyDailyStop,
    legacyProjectedTotal,
    legacyDiffAmount,
    legacyDiffPct,
  };
}

export function buildSetupForConfig(
  plan: PropPlan,
  contracts: number,
  opsPerDay: number,
  dailyTarget: number,
  dailyStop: number,
  effectiveDays: number,
  asset: AssetCode,
  pointValue: number,
  costPerContractRt: number,
): HealthySetup {
  const safeContracts = Math.max(1, Math.min(plan.maxContracts || 1, Math.round(contracts)));
  const safeOps = Math.max(1, Math.round(opsPerDay));
  const dailyCostRt = safeContracts * safeOps * costPerContractRt;
  const totalPeriodCost = dailyCostRt * effectiveDays;

  const grossDailyTarget = dailyTarget + dailyCostRt;
  const grossDailyStop = Math.max(0, dailyStop - dailyCostRt);
  const ptsPerDayTarget = grossDailyTarget / (safeContracts * pointValue);
  const ptsPerOpTarget = ptsPerDayTarget / safeOps;
  const ptsPerOpStop = grossDailyStop / (safeContracts * pointValue * safeOps);

  const ddRiskPctPerDay = plan.drawdown > 0 ? (dailyStop / plan.drawdown) * 100 : 100;
  const folegoDays = dailyStop > 0 ? plan.drawdown / dailyStop : 0;
  const withinFirmDailyStop = plan.dailyStop ? dailyStop <= plan.dailyStop + 0.01 : true;

  const { ideal, max } = getHealthyPtsCeiling(asset);
  const isRealisticPts = ptsPerOpStop <= max + 1e-9;
  const isIdealPts = ptsPerOpStop <= ideal + 1e-9;
  const { maxContracts: idealMaxContracts } = computeIdealContractRangeForTarget(
    plan.target,
    plan.maxContracts,
  );
  const contractsPctOfMax = plan.maxContracts > 0 ? (safeContracts / plan.maxContracts) * 100 : 100;
  const isLowContracts = safeContracts <= idealMaxContracts || contractsPctOfMax <= 25;
  const isLowOps = safeOps <= 4;
  const isHeavyContracts = safeContracts > idealMaxContracts * 2 && contractsPctOfMax > 35;
  const isModerateContracts = safeContracts > Math.max(idealMaxContracts, 3) && contractsPctOfMax > 25;

  let healthLabel: HealthySetup['healthLabel'] = 'Sadio';
  if (!withinFirmDailyStop || ddRiskPctPerDay > 15 || !isRealisticPts || isHeavyContracts || safeOps > 8) {
    healthLabel = 'Pesado';
  } else if (ddRiskPctPerDay > 8 || !isIdealPts || isModerateContracts || safeOps > 4) {
    healthLabel = 'Atenção';
  }

  return {
    contracts: safeContracts,
    opsPerDay: safeOps,
    dailyTarget,
    dailyStop,
    ptsPerDayTarget,
    ptsPerOpTarget,
    ptsPerOpStop,
    dailyCostRt,
    totalPeriodCost,
    ddRiskPctPerDay,
    folegoDays,
    withinFirmDailyStop,
    isRealisticPts,
    isLowContracts,
    isLowOps,
    healthLabel,
  };
}

export interface DynamicContractOption {
  contracts: number;
  pctOfMax: number;
  isIdeal: boolean;
}

export interface DynamicOpsOption {
  ops: number;
  isIdeal: boolean;
}

/**
 * Builds 3–4 contract presets centered around the ideal hand using ±20% steps
 * (minimum ±1 contract), clamped to [1, maxContracts], so both small plans (10 ct)
 * and large plans (275 ct) show meaningful buttons around the ideal hand.
 */
export function buildDynamicContractOptions(
  idealContracts: number,
  maxContracts: number,
): DynamicContractOption[] {
  const safeMax = Math.max(1, Math.round(maxContracts || 1));
  const ideal = Math.max(1, Math.min(safeMax, Math.round(idealContracts || 1)));

  let rawCandidates: number[];
  if (ideal <= 1) {
    rawCandidates = [1, 2, 3];
  } else if (ideal === 2) {
    rawCandidates = [1, 2, 3, 4];
  } else if (ideal <= 4) {
    rawCandidates = [ideal - 1, ideal, ideal + 1, ideal + 2];
  } else {
    const step = Math.max(1, Math.round(ideal * 0.2));
    const lower = Math.max(1, ideal - step);
    const higher = Math.min(safeMax, ideal + step);
    rawCandidates = [lower, ideal, higher];
    if (lower === ideal && higher < safeMax) {
      rawCandidates.push(Math.min(safeMax, ideal + step * 2));
    } else if (higher === ideal && lower > 1) {
      rawCandidates.unshift(Math.max(1, ideal - step * 2));
    }
  }

  const unique = Array.from(
    new Set(rawCandidates.map((c) => Math.max(1, Math.min(safeMax, Math.round(c))))),
  ).sort((a, b) => a - b);

  return unique.map((contracts) => ({
    contracts,
    pctOfMax: (contracts / safeMax) * 100,
    isIdeal: contracts === ideal,
  }));
}

/**
 * Builds 3 ops/day presets centered around the ideal ops/day
 * (e.g., ideal 3 -> [2, 3, 4]; ideal 2 -> [1, 2, 3]; ideal 1 -> [1, 2, 3]).
 */
export function buildDynamicOpsOptions(idealOps: number): DynamicOpsOption[] {
  const ideal = Math.max(1, Math.min(20, Math.round(idealOps || 1)));
  const raw =
    ideal <= 1
      ? [1, 2, 3]
      : [ideal - 1, ideal, Math.min(20, ideal + 1)];

  const unique = Array.from(new Set(raw)).sort((a, b) => a - b);
  return unique.map((ops) => ({
    ops,
    isIdeal: ops === ideal,
  }));
}

/**
 * Finds the ideal healthy setup using the two core operational rules:
 * 1) Ideal contracts = 1 contract for every R$ 800,00 to R$ 1.000,00 of the plan's overall target (meta geral).
 * 2) Ideal ops/day = smallest integer ops/day (1..20) whose loss limit per op (without partial)
 *    lands between 2,5 and 4,0 pts on WDO (125 to 200 pts on WIN); falls back to the closest
 *    setup <= 4,0 pts if no integer pair falls strictly inside [2,5 ; 4,0].
 */
export function findRecommendedHealthySetup(
  plan: PropPlan,
  dailyTarget: number,
  dailyStop: number,
  effectiveDays: number,
  asset: AssetCode,
  pointValue: number,
  costPerContractRt: number,
): HealthySetup {
  const { minIdeal, ideal } = getHealthyPtsCeiling(asset);
  const { minContracts, maxContracts } = computeIdealContractRangeForTarget(
    plan.target,
    plan.maxContracts,
  );
  const maxOpsSearch = 20;

  // Pass 1: exact hit inside [2.5, 4.0] pts (WDO) / [125, 200] pts (WIN), preferring fewest ops & lowest contracts
  for (let ops = 1; ops <= maxOpsSearch; ops += 1) {
    for (let contracts = minContracts; contracts <= maxContracts; contracts += 1) {
      const candidate = buildSetupForConfig(
        plan,
        contracts,
        ops,
        dailyTarget,
        dailyStop,
        effectiveDays,
        asset,
        pointValue,
        costPerContractRt,
      );
      if (
        candidate.ptsPerOpStop >= minIdeal - 1e-9 &&
        candidate.ptsPerOpStop <= ideal + 1e-9
      ) {
        return candidate;
      }
    }
  }

  // Pass 2: if no integer pair lands strictly in [minIdeal, ideal], pick the closest setup <= ideal (preferring fewest ops & closest to minIdeal)
  let bestUnderIdeal: HealthySetup | null = null;
  for (let ops = 1; ops <= maxOpsSearch; ops += 1) {
    for (let contracts = minContracts; contracts <= maxContracts; contracts += 1) {
      const candidate = buildSetupForConfig(
        plan,
        contracts,
        ops,
        dailyTarget,
        dailyStop,
        effectiveDays,
        asset,
        pointValue,
        costPerContractRt,
      );
      if (candidate.ptsPerOpStop <= ideal + 1e-9) {
        if (
          !bestUnderIdeal ||
          candidate.ptsPerOpStop > bestUnderIdeal.ptsPerOpStop + 1e-9
        ) {
          bestUnderIdeal = candidate;
        }
      }
    }
    if (bestUnderIdeal) {
      return bestUnderIdeal;
    }
  }

  // Fallback for extreme deadlines: maxContracts at maxOpsSearch
  return buildSetupForConfig(
    plan,
    maxContracts,
    maxOpsSearch,
    dailyTarget,
    dailyStop,
    effectiveDays,
    asset,
    pointValue,
    costPerContractRt,
  );
}

export interface ApprovalHoliday {
  iso: string;
  name: string;
}

export interface ApprovalCalendarSummary {
  startDate: string;
  endDate: string;
  calendarDays: number;
  weekdaysTotal: number;
  businessDays: number;
  holidays: ApprovalHoliday[];
}

function formatUtcIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * Anonymous Gregorian algorithm (Computus) for Easter Sunday in UTC.
 */
function computeEasterSundayUtc(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Returns Brazilian national & B3 non-trading holidays for a given year.
 */
export function getBrazilianB3Holidays(year: number): Map<string, string> {
  const easter = computeEasterSundayUtc(year);
  const map = new Map<string, string>([
    [`${year}-01-01`, 'Confraternização Universal'],
    [formatUtcIso(addUtcDays(easter, -48)), 'Carnaval (segunda)'],
    [formatUtcIso(addUtcDays(easter, -47)), 'Carnaval (terça)'],
    [formatUtcIso(addUtcDays(easter, -2)), 'Sexta-feira Santa'],
    [`${year}-04-21`, 'Tiradentes'],
    [`${year}-05-01`, 'Dia do Trabalho'],
    [formatUtcIso(addUtcDays(easter, 60)), 'Corpus Christi'],
    [`${year}-09-07`, 'Independência do Brasil'],
    [`${year}-10-12`, 'N. Sra. Aparecida'],
    [`${year}-11-02`, 'Finados'],
    [`${year}-11-15`, 'Proclamação da República'],
    [`${year}-11-20`, 'Consciência Negra'],
    [`${year}-12-24`, 'Véspera de Natal (B3)'],
    [`${year}-12-25`, 'Natal'],
    [`${year}-12-31`, 'Sem pregão B3 (31/12)'],
  ]);
  return map;
}

/**
 * Counts B3 business days (Mon–Fri excluding Brazilian national & B3 holidays)
 * within an inclusive approval window starting at startDateIso for approvalDays calendar days.
 */
export function computeApprovalBusinessDays(
  startDateIso: string,
  approvalDays: number,
): ApprovalCalendarSummary {
  const safeDays = Math.max(1, Math.min(365, Math.round(approvalDays || 30)));
  const cleanIso = /^\d{4}-\d{2}-\d{2}$/.test(startDateIso.slice(0, 10))
    ? startDateIso.slice(0, 10)
    : '2026-12-29';

  const startDate = new Date(`${cleanIso}T00:00:00Z`);
  const holidayCache = new Map<number, Map<string, string>>();
  const getYearMap = (y: number) => {
    let cached = holidayCache.get(y);
    if (!cached) {
      cached = getBrazilianB3Holidays(y);
      holidayCache.set(y, cached);
    }
    return cached;
  };

  let weekdaysTotal = 0;
  const holidays: ApprovalHoliday[] = [];
  let lastDate = startDate;

  for (let offset = 0; offset < safeDays; offset += 1) {
    const current = addUtcDays(startDate, offset);
    lastDate = current;
    const dow = current.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    weekdaysTotal += 1;
    const iso = formatUtcIso(current);
    const holidayName = getYearMap(current.getUTCFullYear()).get(iso);
    if (holidayName) {
      holidays.push({ iso, name: holidayName });
    }
  }

  return {
    startDate: cleanIso,
    endDate: formatUtcIso(lastDate),
    calendarDays: safeDays,
    weekdaysTotal,
    businessDays: Math.max(1, weekdaysTotal - holidays.length),
    holidays,
  };
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = new Date(fromIso.slice(0, 10) + 'T00:00:00Z').getTime();
  const b = new Date(toIso.slice(0, 10) + 'T00:00:00Z').getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
}

export function evaluatePlan(
  plan: PropPlan,
  profile: TraderProfile,
  referenceDateIso = '2026-12-28',
): PlanMetrics {
  const effectiveAsset: AssetCode = profile.asset;
  const pointValue = getPointValue(
    effectiveAsset,
    plan.pointValue ?? profile.customPointValue,
  );
  const costPerContractRt = getCostPerContract(effectiveAsset, profile);

  const calendarWindow =
    profile.startDate && /^\d{4}-\d{2}-\d{2}$/.test(profile.startDate)
      ? computeApprovalBusinessDays(profile.startDate, profile.approvalDays || 30)
      : null;

  const rawBusinessDays = Math.max(
    1,
    Math.round(
      calendarWindow
        ? calendarWindow.businessDays
        : profile.businessDays - profile.holidays,
    ),
  );
  const { totalBusinessDays, targetBusinessDays, bufferDays } =
    computeTargetBusinessDaysWithBuffer(rawBusinessDays, 10);

  const exact = computeExactDailyTargets(
    plan.target,
    targetBusinessDays,
    0,
    profile.winRatePct,
    profile.payoff,
  );

  const setup = findRecommendedHealthySetup(
    plan,
    exact.dailyTarget,
    exact.dailyStop,
    exact.effectiveDays,
    effectiveAsset,
    pointValue,
    costPerContractRt,
  );

  const activeSetup =
    profile.preferredContracts !== null || profile.preferredOpsPerDay !== null
      ? buildSetupForConfig(
          plan,
          profile.preferredContracts ?? setup.contracts,
          profile.preferredOpsPerDay ?? setup.opsPerDay,
          exact.dailyTarget,
          exact.dailyStop,
          exact.effectiveDays,
          effectiveAsset,
          pointValue,
          costPerContractRt,
        )
      : setup;

  const grossTargetNeeded = plan.target + activeSetup.totalPeriodCost;
  const netTargetAfterCosts = plan.target - activeSetup.totalPeriodCost;
  const targetToDdRatio = plan.drawdown > 0 ? plan.target / plan.drawdown : 0;

  const hasFee = plan.fee !== null && plan.fee !== undefined && Number.isFinite(plan.fee);
  const effectiveFee = hasFee ? Math.max(0, (plan.fee as number) - (plan.cashback ?? 0)) : null;
  const costPer1kDd =
    hasFee && plan.drawdown > 0 ? (plan.fee as number) / (plan.drawdown / 1000) : null;
  const leverageMultiple =
    hasFee && (plan.fee as number) > 0 && plan.drawdown > 0
      ? plan.drawdown / (plan.fee as number)
      : null;
  const { format: planFormat, label: planFormatLabel } = classifyPlanFormat(plan);

  const netDailyAfterPayout = exact.expectancyPerDay * (Math.max(0, plan.payoutPct) / 100);
  const daysToRecoverFee =
    effectiveFee !== null && netDailyAfterPayout > 0
      ? effectiveFee / netDailyAfterPayout
      : null;

  const discountPct =
    hasFee && plan.feeFull && plan.feeFull > (plan.fee as number)
      ? ((plan.feeFull - (plan.fee as number)) / plan.feeFull) * 100
      : null;

  const reviewAgeDays = daysBetweenIso(plan.reviewedAt, referenceDateIso);
  const isReviewStale = reviewAgeDays > 7;
  const isPromoExpired = Boolean(
    plan.promoExpiresAt && plan.promoExpiresAt.slice(0, 10) < referenceDateIso.slice(0, 10),
  );

  // Composite MesaLab Index (0..100) — Financial leverage weighted higher than Meta/DD
  let score = 46;
  const reasons: string[] = [];

  if (!exact.isViable) {
    score = 10;
    reasons.push('Expectativa matemática negativa para o acerto/payoff informados');
  } else {
    // 1. Financial Leverage (Drawdown / Fee) — primary weight!
    if (leverageMultiple !== null) {
      const fmtLev = leverageMultiple.toFixed(1).replace('.', ',');
      if (leverageMultiple >= 15) {
        score += 24;
        reasons.push(`Alavancagem financeira alta (${fmtLev}x a taxa)`);
      } else if (leverageMultiple >= 8) {
        score += 18;
        reasons.push(`Boa alavancagem financeira (${fmtLev}x a taxa)`);
      } else if (leverageMultiple >= 4.5) {
        score += 10;
      } else if (leverageMultiple >= 3) {
        score += 2;
      } else {
        score -= 10;
        reasons.push(`Alavancagem baixa (${fmtLev}x a taxa)`);
      }
    } else {
      score -= 4;
      reasons.push('Preço pendente de preenchimento');
    }

    // 2. Target / Drawdown ratio (secondary weight)
    const fmtRatio = targetToDdRatio.toFixed(2).replace('.', ',');
    if (targetToDdRatio <= 0.75) {
      score += 10;
      reasons.push(`Meta/DD excelente (${fmtRatio}x)`);
    } else if (targetToDdRatio <= 0.92) {
      score += 7;
      reasons.push(`Meta menor que o drawdown (${fmtRatio}x)`);
    } else if (targetToDdRatio <= 1.05) {
      score += 4;
    } else {
      score -= 8;
      reasons.push(`Meta acima do drawdown (${fmtRatio}x)`);
    }

    // 3. Capital step-up check (ideal = ~3x current margin/capital)
    if (profile.currentCapital && profile.currentCapital > 0) {
      const capRatio = plan.drawdown / profile.currentCapital;
      const fmtCap = capRatio.toFixed(1).replace('.', ',');
      if (capRatio >= 1.5 && capRatio <= 4.5) {
        score += 10;
        reasons.push(`Margem ideal (${fmtCap}x do seu capital)`);
      } else if (capRatio > 8) {
        score -= 14;
        reasons.push(`Salto excessivo (${fmtCap}x do seu capital)`);
      } else if (capRatio > 4.5) {
        score -= 4;
        reasons.push(`Salto acima do ideal (${fmtCap}x)`);
      }
    }

    // 4. Trader stage fit (Em estudo -> Sem Prazo | Profissional -> Simulador Remunerado)
    if (profile.traderStage === 'estudo') {
      if (planFormat === 'sem_prazo' || planFormat === 'avaliacao') {
        score += 8;
        reasons.push('Sem prazo: ideal em fase de estudo');
      } else if (planFormat === 'direto_remunerado') {
        score -= 8;
        reasons.push('Direto/remunerado exige maturidade');
      }
    } else if (profile.traderStage === 'profissional') {
      if (planFormat === 'direto_remunerado') {
        score += 12;
        reasons.push('Simulador remunerado: recebe sem prazo de aprovação');
      } else if (planFormat === 'sem_prazo' || planFormat === 'avaliacao') {
        score -= 4;
        reasons.push('Sem prazo atrasa ganho p/ quem já é lucrativo');
      }
    } else {
      if (planFormat === 'direto_remunerado') score += 3;
      else if (planFormat === 'sem_prazo') score += 3;
    }

    // 5. Drawdown buffer (fôlego) & Healthy Risk
    if (setup.folegoDays >= 18) {
      score += 8;
    } else if (setup.folegoDays >= 12) {
      score += 4;
    } else if (setup.folegoDays < 8) {
      score -= 10;
      reasons.push(`Fôlego apertado (${setup.folegoDays.toFixed(1).replace('.', ',')} stops)`);
    }

    if (setup.healthLabel === 'Sadio') {
      score += 6;
      reasons.push(`Gestão sadia (${setup.contracts} ct · ${setup.opsPerDay} op/d)`);
    } else if (setup.healthLabel === 'Pesado') {
      score -= 10;
      reasons.push('Exige muitos contratos ou risco diário alto');
    }

    // 6. Regulation signals
    if (plan.ddType === 'Estático') score += 8;
    else if (plan.ddType === 'EOD (Fim do Dia)') score += 4;
    else if (plan.ddType === 'Trailing Intradiário') {
      score -= 14;
      reasons.push('Alerta: Trailing Intradiário');
    }

    if (plan.payoutPct >= 95) score += 5;
    if (plan.maxDays && plan.maxDays <= 30) score -= 5;
    if (plan.minDays && plan.minDays >= 10) score -= 3;
    if (plan.activationFee && plan.activationFee > 0) score -= 4;
    if (plan.isEstimate) score -= 4;
    if (plan.consistencyRule && /50%|40%|30%/.test(plan.consistencyRule)) {
      score -= 4;
      reasons.push(`Consistência rígida (${plan.consistencyRule})`);
    }
  }

  const mesaLabScore = Math.max(0, Math.min(100, Math.round(score)));

  let verdict: Verdict = 'Avaliar';
  if (!hasFee || !exact.isViable) {
    verdict = !exact.isViable ? 'Arriscado' : 'Avaliar';
  } else if (mesaLabScore >= 72 && plan.ddType !== 'Trailing Intradiário' && setup.healthLabel !== 'Pesado') {
    verdict = 'Vale a Pena';
  } else if (mesaLabScore < 50 || plan.ddType === 'Trailing Intradiário' || setup.healthLabel === 'Pesado') {
    verdict = 'Arriscado';
  }

  const partialExit = computePartialExitPlan(
    activeSetup,
    effectiveAsset,
    pointValue,
    profile,
  );

  const fit = computePlanFit(
    plan,
    setup,
    exact.effectiveDays,
    profile,
  );

  return {
    plan,
    effectiveAsset,
    pointValue,
    costPerContractRt,
    totalBusinessDays,
    bufferBusinessDays: bufferDays,
    effectiveDays: exact.effectiveDays,
    daysGain: exact.daysGain,
    daysLoss: exact.daysLoss,
    breakevenWinRatePct: exact.breakevenWinRatePct,
    isViable: exact.isViable,
    exactDailyTarget: exact.dailyTarget,
    exactDailyStop: exact.dailyStop,
    expectancyPerDay: exact.expectancyPerDay,
    netTargetAfterCosts,
    grossTargetNeeded,
    targetToDdRatio,
    costPer1kDd,
    leverageMultiple,
    planFormat,
    planFormatLabel,
    daysToRecoverFee,
    setup,
    activeSetup,
    mesaLabScore,
    verdict,
    verdictReasons: reasons.slice(0, 3),
    fit,
    partialExit,
    reviewAgeDays,
    isReviewStale,
    isPromoExpired,
    discountPct,
  };
}

export function getDefaultPartialPts(asset: AssetCode): number {
  if (asset === 'WIN') return 150;
  if (asset === 'WDO') return 3.0;
  return 4.0;
}

/**
 * Calculates a real partial-exit plan (parcial + mão final/runner) that still
 * reaches the exact daily net target + brokerage costs for the selected setup.
 */
export function computePartialExitPlan(
  setup: HealthySetup,
  asset: AssetCode,
  pointValue: number,
  profile: TraderProfile,
): PartialExitPlan {
  const totalContracts = Math.max(1, setup.contracts);
  const available = totalContracts >= 2;
  const partialPts =
    profile.partialTargetPts !== null && profile.partialTargetPts > 0
      ? profile.partialTargetPts
      : getDefaultPartialPts(asset);

  const grossDailyPerOp = (setup.dailyTarget + setup.dailyCostRt) / Math.max(1, setup.opsPerDay);
  const fullStopCash = setup.dailyStop / Math.max(1, setup.opsPerDay);
  const stopPts = setup.ptsPerOpStop;

  if (!available) {
    return {
      available: false,
      enabled: false,
      totalContracts,
      partialContracts: 0,
      runnerContracts: totalContracts,
      partialPts,
      runnerPtsNeeded: setup.ptsPerOpTarget,
      weightedAvgWinPts: setup.ptsPerOpTarget,
      stopPts,
      partialCash: 0,
      runnerCash: grossDailyPerOp,
      fullWinCash: grossDailyPerOp,
      breakevenCash: 0,
      fullStopCash,
      effectivePayoffWithPartial: fullStopCash > 0 ? grossDailyPerOp / fullStopCash : 0,
    };
  }

  const pct = Math.min(90, Math.max(10, profile.partialPct || 50)) / 100;
  const partialContracts = Math.max(1, Math.min(totalContracts - 1, Math.round(totalContracts * pct)));
  const runnerContracts = totalContracts - partialContracts;

  const partialCash = partialContracts * partialPts * pointValue;
  const remainingNeeded = grossDailyPerOp - partialCash;
  const runnerPtsNeeded = Math.max(0.1, remainingNeeded / (runnerContracts * pointValue));
  const runnerCash = runnerContracts * runnerPtsNeeded * pointValue;
  const fullWinCash = partialCash + runnerCash;
  const weightedAvgWinPts = (partialContracts * partialPts + runnerContracts * runnerPtsNeeded) / totalContracts;

  // If trader moves stop to entry (0x0) after partial fills, a reversal keeps the partial gain minus round-trip op cost
  const opCost = setup.dailyCostRt / Math.max(1, setup.opsPerDay);
  const breakevenCash = profile.moveStopToBreakeven
    ? partialCash - opCost
    : partialCash - runnerContracts * stopPts * pointValue - opCost;

  return {
    available: true,
    enabled: Boolean(profile.partialEnabled),
    totalContracts,
    partialContracts,
    runnerContracts,
    partialPts,
    runnerPtsNeeded,
    weightedAvgWinPts,
    stopPts,
    partialCash,
    runnerCash,
    fullWinCash,
    breakevenCash,
    fullStopCash,
    effectivePayoffWithPartial: fullStopCash > 0 ? fullWinCash / fullStopCash : 0,
  };
}

/**
 * Classifies how closely a plan matches the trader's current/desired contracts
 * and monthly income goal so only similar plans are compared together.
 */
export function computePlanFit(
  plan: PropPlan,
  setup: HealthySetup,
  effectiveDays: number,
  profile: TraderProfile,
): PlanFit {
  // Base monthly net on the plan's actual target payout so changing evaluation days (e.g. 22 -> 30)
  // does not artificially shrink a firm's monthly potential and hide plans like LVL Apex.
  void effectiveDays;
  const projectedMonthlyNet = plan.target * (Math.max(0, plan.payoutPct) / 100);
  const targetContracts = profile.desiredContracts ?? profile.currentContracts;
  const incomeGoal = profile.monthlyIncomeGoal;
  const currentCapital = profile.currentCapital;
  const capitalRatio =
    currentCapital && currentCapital > 0 ? plan.drawdown / currentCapital : null;

  if (!targetContracts && !incomeGoal && !currentCapital) {
    return {
      label: 'Compatível',
      isSimilar: true,
      projectedMonthlyNet,
      reason: 'Sem filtro de porte ativo',
      capitalRatio: null,
    };
  }

  // Rule of 3x: avoid taking R$ 50.000 margin when trading R$ 1.000 today (> 8x = Salto excessivo)
  if (capitalRatio !== null && capitalRatio > 8) {
    return {
      label: 'Salto excessivo',
      isSimilar: false,
      projectedMonthlyNet,
      capitalRatio,
      reason: `Margem ${capitalRatio.toFixed(1).replace('.', ',')}x acima do seu capital (ideal ~3x)`,
    };
  }

  let contractsOk = true;
  let contractsDir: 'ok' | 'low' | 'high' = 'ok';
  if (targetContracts && targetContracts > 0) {
    const minCt = Math.max(1, Math.floor(targetContracts * 0.5));
    const maxCt = Math.ceil(targetContracts * 1.5);
    if (setup.contracts > maxCt) {
      contractsOk = false;
      contractsDir = 'high';
    } else if (plan.maxContracts < targetContracts) {
      contractsOk = false;
      contractsDir = 'low';
    } else if (setup.contracts < minCt && plan.target < 2000 && targetContracts >= 4) {
      contractsOk = false;
      contractsDir = 'low';
    }
  }

  let incomeOk = true;
  let incomeDir: 'ok' | 'low' | 'high' = 'ok';
  if (incomeGoal && incomeGoal > 0) {
    const ratio = projectedMonthlyNet / incomeGoal;
    if (ratio < 0.5) {
      incomeOk = false;
      incomeDir = 'low';
    } else if (ratio > 2.2) {
      incomeOk = false;
      incomeDir = 'high';
    }
  }

  const capitalOk = capitalRatio === null || (capitalRatio >= 1.2 && capitalRatio <= 5.5);

  if (contractsOk && incomeOk && capitalOk) {
    const idealCapital =
      capitalRatio === null ? true : capitalRatio >= 1.5 && capitalRatio <= 4.5;
    const tightIncome =
      incomeGoal && incomeGoal > 0
        ? Math.abs(projectedMonthlyNet / incomeGoal - 1) <= 0.35
        : true;
    const tightCt =
      targetContracts && targetContracts > 0
        ? Math.abs(setup.contracts - targetContracts) <= Math.max(1, Math.round(targetContracts * 0.35))
        : true;

    return {
      label: idealCapital && tightIncome && tightCt ? 'Ideal' : 'Compatível',
      isSimilar: true,
      projectedMonthlyNet,
      capitalRatio,
      reason:
        capitalRatio !== null && idealCapital
          ? `Alavancagem ideal (${capitalRatio.toFixed(1).replace('.', ',')}x do seu capital)`
          : tightIncome && tightCt
            ? 'Aderente aos seus contratos e meta mensal'
            : 'Faixa compatível com seu objetivo',
    };
  }

  if (incomeDir === 'high' || contractsDir === 'high' || (capitalRatio !== null && capitalRatio > 5.5)) {
    return {
      label: 'Acima do porte',
      isSimilar: false,
      projectedMonthlyNet,
      capitalRatio,
      reason:
        capitalRatio !== null && capitalRatio > 5.5
          ? `Margem ${capitalRatio.toFixed(1).replace('.', ',')}x do seu capital (ideal ~3x)`
          : contractsDir === 'high'
            ? `Pede ${setup.contracts} ct no plano sadio`
            : 'Meta muito acima do rendimento mensal informado',
    };
  }

  return {
    label: 'Abaixo do porte',
    isSimilar: false,
    projectedMonthlyNet,
    capitalRatio,
    reason:
      capitalRatio !== null && capitalRatio < 1.2
        ? `Margem abaixo de 1,2x do seu capital atual`
        : contractsDir === 'low'
          ? `Limite da mesa (${plan.maxContracts} ct) abaixo do desejado`
          : 'Meta abaixo do rendimento mensal informado',
  };
}

export interface ProfileIncoherence {
  kind: 'too_many_contracts' | 'income_too_high';
  message: string;
  suggestedIncome: number;
  suggestedContracts: number;
}

/**
 * Detects obvious mismatches between desired/current contracts and monthly income goal
 * (e.g. 10 contracts on WDO seeking only R$ 1.000/month, or 1 contract seeking R$ 10.000/month).
 */
export function detectProfileIncoherence(profile: TraderProfile): ProfileIncoherence | null {
  const contracts = profile.desiredContracts ?? profile.currentContracts;
  const income = profile.monthlyIncomeGoal;
  if (!contracts || contracts <= 0 || !income || income <= 0) return null;

  // Conservative monthly capacity per contract (after costs, ~1000/ct on WDO/WIN baseline)
  const expectedPerContract = profile.asset === 'WIN' ? 900 : 1000;
  const expectedLow = contracts * expectedPerContract * 0.5;
  const expectedHigh = contracts * expectedPerContract * 2.5;
  const suggestedIncome = Math.max(1000, Math.round((contracts * expectedPerContract) / 500) * 500);
  const suggestedContracts = Math.max(1, Math.min(100, Math.round(income / expectedPerContract)));

  if (income < expectedLow && contracts >= 3) {
    return {
      kind: 'too_many_contracts',
      message: `${contracts} contratos é muito alto para R$ ${income.toLocaleString('pt-BR')}/mês — isso pode esconder planos de entrada (como a LVL). Para esse rendimento, ${suggestedContracts} ${suggestedContracts === 1 ? 'contrato basta' : 'contratos bastam'}; com ${contracts} ct, o retorno compatível parte de ~R$ ${suggestedIncome.toLocaleString('pt-BR')}/mês.`,
      suggestedIncome,
      suggestedContracts,
    };
  }

  if (income > expectedHigh && contracts <= 3) {
    return {
      kind: 'income_too_high',
      message: `R$ ${income.toLocaleString('pt-BR')}/mês exige metas pesadas para apenas ${contracts} ${contracts === 1 ? 'contrato' : 'contratos'}. Considere ~${suggestedContracts} contratos ou ajuste a meta mensal para cerca de R$ ${suggestedIncome.toLocaleString('pt-BR')}/mês.`,
      suggestedIncome,
      suggestedContracts,
    };
  }

  return null;
}

export interface LeverageRangeRecommendation {
  minDrawdown: number;
  maxDrawdown: number;
  idealDrawdown: number;
  basis: 'capital' | 'income' | 'contracts' | 'default';
  basisLabel: string;
  multiplierLabel: string;
  explanation: string;
  recommendedFormat: PlanFormat;
  recommendedFormatLabel: string;
  formatExplanation: string;
}

function roundToStep(value: number, step = 500): number {
  return Math.max(step, Math.round(value / step) * step);
}

/**
 * Computes the recommended maximum drawdown (stop máximo da mesa) range in R$
 * before showing market plans, using the 3x current-capital rule as primary anchor.
 */
export function computeRecommendedLeverageRange(
  profile: TraderProfile,
): LeverageRangeRecommendation {
  let recommendedFormat: PlanFormat = 'sem_prazo';
  let recommendedFormatLabel = 'Sem Prazo ou Avaliação Flexível';
  let formatExplanation =
    'Equilíbrio entre custo baixo, margem saudável e tempo confortável para executar seu operacional.';

  if (profile.traderStage === 'estudo') {
    recommendedFormat = 'sem_prazo';
    recommendedFormatLabel = 'Sem Prazo (foco em evolução)';
    formatExplanation =
      'Como você ainda está validando o operacional, evite pressão de prazo e contas diretas caras. Priorize mesas Sem Prazo para operar leve.';
  } else if (profile.traderStage === 'profissional') {
    recommendedFormat = 'direto_remunerado';
    recommendedFormatLabel = 'Simulador Remunerado / Direto';
    formatExplanation =
      'Como você já é consistente e lucrativo, planos de Simulador Remunerado permitem receber sem perder semanas em prazo de aprovação.';
  }

  const cap = profile.currentCapital;
  if (cap && cap > 0) {
    const minMult = profile.traderStage === 'estudo' ? 1.5 : profile.traderStage === 'profissional' ? 3.0 : 2.5;
    const idealMult = profile.traderStage === 'estudo' ? 2.5 : profile.traderStage === 'profissional' ? 3.5 : 3.0;
    const maxMult = profile.traderStage === 'estudo' ? 3.5 : 4.5;

    const minDrawdown = roundToStep(cap * minMult, 500);
    const idealDrawdown = roundToStep(cap * idealMult, 500);
    const maxDrawdown = Math.max(minDrawdown + 500, roundToStep(cap * maxMult, 500));

    return {
      minDrawdown,
      maxDrawdown,
      idealDrawdown,
      basis: 'capital',
      basisLabel: `Baseado na sua margem atual (R$ ${cap.toLocaleString('pt-BR')})`,
      multiplierLabel: `${minMult.toFixed(1).replace('.', ',')}× a ${maxMult.toFixed(1).replace('.', ',')}× o seu capital`,
      explanation: `Alavancar cerca de 3× o que você já opera hoje amplia seu potencial financeiro sem gerar o salto emocional de pegar uma mesa gigante (ex.: R$ 50.000 operando R$ 1.000).`,
      recommendedFormat,
      recommendedFormatLabel,
      formatExplanation,
    };
  }

  const income = profile.monthlyIncomeGoal;
  if (income && income > 0) {
    const minDrawdown = roundToStep(income * 0.85, 500);
    const idealDrawdown = roundToStep(income * 1.1, 500);
    const maxDrawdown = Math.max(minDrawdown + 500, roundToStep(income * 1.4, 500));

    return {
      minDrawdown,
      maxDrawdown,
      idealDrawdown,
      basis: 'income',
      basisLabel: `Baseado no rendimento desejado (R$ ${income.toLocaleString('pt-BR')}/mês)`,
      multiplierLabel: 'Stop máximo compatível com a meta',
      explanation:
        'Para buscar essa meta mensal com risco diário controlado (até 8% do drawdown por dia), o stop máximo da mesa precisa ficar nessa faixa.',
      recommendedFormat,
      recommendedFormatLabel,
      formatExplanation,
    };
  }

  const contracts = profile.desiredContracts ?? profile.currentContracts;
  if (contracts && contracts > 0) {
    const minDrawdown = roundToStep(contracts * 1000, 500);
    const idealDrawdown = roundToStep(contracts * 1250, 500);
    const maxDrawdown = Math.max(minDrawdown + 500, roundToStep(contracts * 1600, 500));

    return {
      minDrawdown,
      maxDrawdown,
      idealDrawdown,
      basis: 'contracts',
      basisLabel: `Baseado em ${contracts} ${contracts === 1 ? 'contrato' : 'contratos'}`,
      multiplierLabel: 'Margem saudável por contrato',
      explanation:
        'Reserva cerca de R$ 1.000 a R$ 1.600 de drawdown por contrato para manter fôlego confortável contra sequências de stop.',
      recommendedFormat,
      recommendedFormatLabel,
      formatExplanation,
    };
  }

  return {
    minDrawdown: 1000,
    maxDrawdown: 4500,
    idealDrawdown: 3000,
    basis: 'default',
    basisLabel: 'Faixa conservadora inicial',
    multiplierLabel: 'Ideal para começar com risco baixo',
    explanation:
      'Informe sua margem atual no Passo 1 para calcular exatamente a regra dos 3× e personalizar a faixa ideal de stop máximo.',
    recommendedFormat,
    recommendedFormatLabel,
    formatExplanation,
  };
}

export function buildScenarioMatrix(metrics: PlanMetrics, profile: TraderProfile): HealthySetup[] {
  const { plan, setup, exactDailyTarget, exactDailyStop, effectiveDays, effectiveAsset, pointValue, costPerContractRt } =
    metrics;
  const maxC = Math.max(1, plan.maxContracts || 1);
  const dynamicContracts = buildDynamicContractOptions(setup.contracts, maxC);
  const dynamicOps = buildDynamicOpsOptions(setup.opsPerDay);

  const candidates: Array<{ contracts: number; ops: number }> = [];

  // Include ideal setup & its neighboring contract sizes and ops/day
  for (const opt of dynamicContracts) {
    candidates.push({ contracts: opt.contracts, ops: setup.opsPerDay });
  }
  for (const opOpt of dynamicOps) {
    if (opOpt.ops !== setup.opsPerDay) {
      candidates.push({ contracts: setup.contracts, ops: opOpt.ops });
    }
  }

  // Keep a small-hand baseline if ideal is much larger, plus firm limit reference
  if (setup.contracts > 3) {
    candidates.unshift({ contracts: Math.max(1, Math.round(setup.contracts * 0.5)), ops: setup.opsPerDay });
  } else {
    candidates.unshift({ contracts: 1, ops: 1 });
    if (maxC >= 5) {
      candidates.push({ contracts: 5, ops: 2 });
    }
  }
  if (maxC > 5) {
    candidates.push({ contracts: maxC, ops: Math.max(2, setup.opsPerDay) });
  }

  // Deduplicate clamped contract counts
  const seen = new Set<string>();
  const rows: HealthySetup[] = [];
  for (const c of candidates) {
    const ct = Math.min(maxC, Math.max(1, c.contracts));
    const key = `${ct}-${c.ops}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(
      buildSetupForConfig(
        plan,
        ct,
        c.ops,
        exactDailyTarget,
        exactDailyStop,
        effectiveDays,
        effectiveAsset,
        pointValue,
        costPerContractRt,
      ),
    );
  }
  void profile;
  return rows;
}

export function buildProjectionCurve(
  metrics: PlanMetrics,
  profile: TraderProfile,
): ProjectionPoint[] {
  const days = Math.max(1, metrics.effectiveDays);
  const wrBase = Math.min(0.99, Math.max(0.01, profile.winRatePct / 100));
  const wrOpt = Math.min(0.98, wrBase + 0.08);
  const wrCons = Math.max(0.05, wrBase - 0.12);

  const exp = (wr: number) => wr * metrics.exactDailyTarget - (1 - wr) * metrics.exactDailyStop;
  const eBase = exp(wrBase);
  const eOpt = exp(wrOpt);
  const eCons = exp(wrCons);

  const pts: ProjectionPoint[] = [
    {
      day: 0,
      base: 0,
      optimistic: 0,
      conservative: 0,
      target: metrics.plan.target,
      ddFloor: -metrics.plan.drawdown,
    },
  ];

  for (let d = 1; d <= days; d += 1) {
    pts.push({
      day: d,
      base: eBase * d,
      optimistic: eOpt * d,
      conservative: eCons * d,
      target: metrics.plan.target,
      ddFloor: -metrics.plan.drawdown,
    });
  }
  return pts;
}

export function pickBestRecommendation(all: PlanMetrics[]): PlanMetrics | null {
  const eligible = all.filter(
    (m) =>
      m.plan.fee !== null &&
      m.plan.fee !== undefined &&
      m.isViable &&
      !m.plan.isSpreadsheetRef,
  );
  if (eligible.length === 0) return all[0] ?? null;
  const sorted = [...eligible].sort((a, b) => b.mesaLabScore - a.mesaLabScore);
  return sorted[0];
}

export interface ClosestFeeEntry {
  metrics: PlanMetrics;
  feeDiff: number | null;
}

export interface IdealPlusClosestResult {
  ideal: PlanMetrics | null;
  closestByFee: ClosestFeeEntry[];
  combined: PlanMetrics[];
  idealIsInRange: boolean;
}

/**
 * Selects the #1 ideal plan inside the trader's recommended Stop Máximo range
 * (falling back to the overall best plan if no plan falls inside the range)
 * plus the `closestCount` market plans whose investment fee (valor pago) is
 * closest to the ideal plan's fee.
 */
export function selectIdealAndClosestByFee(
  all: PlanMetrics[],
  range: Pick<LeverageRangeRecommendation, 'minDrawdown' | 'maxDrawdown'>,
  closestCount = 2,
): IdealPlusClosestResult {
  if (all.length === 0) {
    return { ideal: null, closestByFee: [], combined: [], idealIsInRange: false };
  }

  const inRange = all.filter(
    (m) => m.plan.drawdown >= range.minDrawdown && m.plan.drawdown <= range.maxDrawdown,
  );
  const inRangePriced = inRange.filter(
    (m) => m.plan.fee !== null && m.plan.fee !== undefined && !m.plan.isSpreadsheetRef,
  );

  const idealPool = inRangePriced.length > 0 ? inRangePriced : inRange.length > 0 ? inRange : all;
  const ideal = pickBestRecommendation(idealPool);
  if (!ideal) {
    return { ideal: null, closestByFee: [], combined: [], idealIsInRange: false };
  }

  const idealIsInRange =
    ideal.plan.drawdown >= range.minDrawdown && ideal.plan.drawdown <= range.maxDrawdown;
  const anchorFee = ideal.plan.fee;

  const candidates = all.filter(
    (m) =>
      m.plan.id !== ideal.plan.id &&
      !m.plan.isSpreadsheetRef &&
      m.plan.fee !== null &&
      m.plan.fee !== undefined,
  );

  let picked: ClosestFeeEntry[];
  if (anchorFee !== null && anchorFee !== undefined && candidates.length > 0) {
    picked = [...candidates]
      .sort((a, b) => {
        const diffA = Math.abs((a.plan.fee as number) - anchorFee);
        const diffB = Math.abs((b.plan.fee as number) - anchorFee);
        if (Math.abs(diffA - diffB) > 0.01) return diffA - diffB;
        return b.mesaLabScore - a.mesaLabScore;
      })
      .slice(0, closestCount)
      .map((metrics) => ({
        metrics,
        feeDiff: (metrics.plan.fee as number) - anchorFee,
      }));
  } else {
    picked = all
      .filter((m) => m.plan.id !== ideal.plan.id && !m.plan.isSpreadsheetRef)
      .sort((a, b) => b.mesaLabScore - a.mesaLabScore)
      .slice(0, closestCount)
      .map((metrics) => ({ metrics, feeDiff: null }));
  }

  return {
    ideal,
    closestByFee: picked,
    combined: [ideal, ...picked.map((p) => p.metrics)],
    idealIsInRange,
  };
}

export interface PriceLevelEntry {
  levelIndex: number;
  contracts: number;
  offsetPts: number;
  examplePrice: number;
}

export interface PriceLevelLadder {
  stepPts: number;
  zoneSpreadPts: number; // distance from 1st level to last level
  avgPriceOffsetPts: number; // weighted average price offset from 1st level
  exampleBasePrice: number;
  exampleAvgPrice: number;
  exampleStopPrice: number;
  exampleTargetPrice: number;
  stopAfterLastLotPts: number; // remaining room beyond the last filled level before stop
  fitsInsideStop: boolean;
  levels: PriceLevelEntry[];
}

export interface FullHandScenario {
  available: boolean;
  contracts: number;
  opsPerDay: number;
  lotDistribution: number[]; // e.g. [2] for entrada seca, [2, 2, 2] for 3 price levels
  dailyCostRt: number; // total daily fees (contracts * opsPerDay * costPerContractRt)
  costPerOpRt: number;
  dailyGainGross: number; // dailyGainNet + dailyCostRt
  dailyLossGross: number; // max(0, dailyLossNet - dailyCostRt) — always < dailyGainGross when payoff >= 1
  feesExceedStop: boolean;
  cashPerOpTargetNet: number;
  cashPerOpTargetGross: number;
  cashPerOpStopNet: number;
  cashPerOpStopGross: number;
  ptsPerOpTarget: number; // gross points needed per op to hit net target
  ptsPerOpStop: number; // gross stop points per op so net loss stays within limit
  ddRiskPctPerDay: number;
  folegoDays: number;
  priceLadder: PriceLevelLadder | null;
}

export interface PartialFullHandScenario extends FullHandScenario {
  partialPlan: PartialExitPlan;
}

export interface OperationalManagementPlan {
  dailyGainNet: number;
  dailyGainGross: number;
  dailyLossNet: number;
  dailyLossGross: number;
  dailyCostRt: number;
  feesExceedStop: boolean;
  firmDailyStop: number | null;
  withinFirmDailyStop: boolean;
  ddRiskPctPerDay: number;
  folegoDays: number;
  opsPerDay: number;
  entryStyle: 'entrada_seca' | 'distribui_lotes';
  entryLotsCount: number;
  entryLevelStepPts: number;
  partialEnabled: boolean;
  noPartial: FullHandScenario;
  withPartial: PartialFullHandScenario;
}

/**
 * Splits a full hand across N scale-in lots in ascending order (lighter first entry,
 * heavier final lot when indivisible — e.g. 4 contracts in 3 lots -> [1, 1, 2]).
 */
export function distributeContractsAcrossLots(totalContracts: number, lotsCount: number): number[] {
  const ct = Math.max(1, Math.round(totalContracts));
  const lots = Math.max(1, Math.min(ct, Math.round(lotsCount)));
  const base = Math.floor(ct / lots);
  const remainder = ct % lots;
  const dist: number[] = [];
  for (let i = 0; i < lots; i += 1) {
    // Put remainder on the later entries so the trader enters lighter and scales in
    const add = i >= lots - remainder ? 1 : 0;
    dist.push(base + add);
  }
  return dist;
}

/**
 * Computes an illustrative price-level ladder (e.g. 2 ct @ 5.000,00, 2 ct @ 5.001,00, 2 ct @ 5.002,00)
 * showing weighted average price (PM), stop price, target price, and whether the zone fits inside the stop.
 */
export function computePriceLevelLadder(
  lots: number[],
  stepPts: number,
  ptsStopFromAvg: number,
  ptsTargetFromAvg: number,
  asset: AssetCode,
): PriceLevelLadder {
  const cleanStep = Math.max(asset === 'WIN' ? 5 : 0.5, stepPts);
  const exampleBasePrice = asset === 'WIN' ? 130000 : asset === 'WDO' ? 5000 : 100;

  let totalCt = 0;
  let weightedOffsetSum = 0;
  const levels: PriceLevelEntry[] = lots.map((contracts, idx) => {
    const offsetPts = idx * cleanStep;
    totalCt += contracts;
    weightedOffsetSum += contracts * offsetPts;
    return {
      levelIndex: idx + 1,
      contracts,
      offsetPts,
      examplePrice: exampleBasePrice + offsetPts,
    };
  });

  const zoneSpreadPts = Math.max(0, (levels.length - 1) * cleanStep);
  const avgPriceOffsetPts = totalCt > 0 ? weightedOffsetSum / totalCt : 0;
  const exampleAvgPrice = exampleBasePrice + avgPriceOffsetPts;
  // Example shown on scaling into resistance (5.000 -> 5.001 -> 5.002):
  // stop sits above PM (exampleAvgPrice + ptsStopFromAvg), target sits below PM (exampleAvgPrice - ptsTargetFromAvg).
  const exampleStopPrice = exampleAvgPrice + ptsStopFromAvg;
  const exampleTargetPrice = exampleAvgPrice - ptsTargetFromAvg;
  const stopAfterLastLotPts = ptsStopFromAvg - (zoneSpreadPts - avgPriceOffsetPts);

  return {
    stepPts: cleanStep,
    zoneSpreadPts,
    avgPriceOffsetPts,
    exampleBasePrice,
    exampleAvgPrice,
    exampleStopPrice,
    exampleTargetPrice,
    stopAfterLastLotPts,
    fitsInsideStop: stopAfterLastLotPts > 0.01,
    levels,
  };
}

/**
 * Builds the daily operational management table for Gestão Sadia:
 * - Meta de gain diário (líquido + bruto na tela somando taxas)
 * - Limite de perda diário (bruto na tela descontando taxas para que o líquido respeite o limite — mesmo em payoff 1:1!)
 * - X contratos por operação de mão cheia sem parcial
 * - Y contratos de mão cheia com parcial
 * respecting entrada seca vs distribui lotes por nível de preço and partial exits.
 */
export function buildOperationalManagementPlan(
  metrics: PlanMetrics,
  profile: TraderProfile,
): OperationalManagementPlan {
  const {
    plan,
    activeSetup,
    exactDailyTarget,
    exactDailyStop,
    effectiveDays,
    effectiveAsset,
    pointValue,
    costPerContractRt,
  } = metrics;

  const maxC = Math.max(1, plan.maxContracts || 1);
  const entryStyle = profile.entryStyle ?? 'entrada_seca';
  const entryLotsCount = Math.max(2, Math.min(5, Math.round(profile.entryLotsCount || 3)));
  const entryLevelStepPts =
    profile.entryLevelStepPts && profile.entryLevelStepPts > 0
      ? profile.entryLevelStepPts
      : getDefaultLevelStepPts(effectiveAsset);
  const opsPerDay = Math.max(1, activeSetup.opsPerDay);

  const buildHandMetrics = (contracts: number, lots: number[]): FullHandScenario => {
    const setup = buildSetupForConfig(
      plan,
      contracts,
      opsPerDay,
      exactDailyTarget,
      exactDailyStop,
      effectiveDays,
      effectiveAsset,
      pointValue,
      costPerContractRt,
    );
    const dailyCostRt = contracts * opsPerDay * costPerContractRt;
    const costPerOpRt = contracts * costPerContractRt;

    // Crucial fee adjustment:
    // Gain day needs MORE gross on screen (net + fees) so net hits target.
    // Loss day allows LESS gross on screen (net - fees) so net loss (gross + fees) stays within daily stop!
    const dailyGainGross = exactDailyTarget + dailyCostRt;
    const rawDailyLossGross = exactDailyStop - dailyCostRt;
    const feesExceedStop = rawDailyLossGross <= 0;
    const dailyLossGross = Math.max(0, rawDailyLossGross);

    const cashPerOpTargetNet = exactDailyTarget / opsPerDay;
    const cashPerOpTargetGross = dailyGainGross / opsPerDay;
    const cashPerOpStopNet = exactDailyStop / opsPerDay;
    const cashPerOpStopGross = dailyLossGross / opsPerDay;

    const denom = contracts * pointValue;
    const ptsPerOpTarget = denom > 0 ? cashPerOpTargetGross / denom : 0;
    const ptsPerOpStop = denom > 0 ? cashPerOpStopGross / denom : 0;

    const priceLadder =
      entryStyle === 'distribui_lotes' && lots.length > 1
        ? computePriceLevelLadder(
            lots,
            entryLevelStepPts,
            ptsPerOpStop,
            ptsPerOpTarget,
            effectiveAsset,
          )
        : null;

    return {
      available: true,
      contracts,
      opsPerDay,
      lotDistribution: lots,
      dailyCostRt,
      costPerOpRt,
      dailyGainGross,
      dailyLossGross,
      feesExceedStop,
      cashPerOpTargetNet,
      cashPerOpTargetGross,
      cashPerOpStopNet,
      cashPerOpStopGross,
      ptsPerOpTarget,
      ptsPerOpStop,
      ddRiskPctPerDay: setup.ddRiskPctPerDay,
      folegoDays: setup.folegoDays,
      priceLadder,
    };
  };

  // Contracts for full hand without partial
  const minNoPartialCt =
    entryStyle === 'distribui_lotes' && profile.preferredContracts === null
      ? Math.min(maxC, Math.max(activeSetup.contracts, entryLotsCount))
      : activeSetup.contracts;
  const contractsNoPartial = Math.max(1, Math.min(maxC, minNoPartialCt));

  const noPartialLots =
    entryStyle === 'distribui_lotes'
      ? distributeContractsAcrossLots(contractsNoPartial, entryLotsCount)
      : [contractsNoPartial];

  const noPartial = buildHandMetrics(contractsNoPartial, noPartialLots);

  // Contracts for full hand with partial (requires >= 2 contracts)
  const canPartial = maxC >= 2;
  const minPartialBase =
    entryStyle === 'distribui_lotes' ? Math.max(2, entryLotsCount) : 2;
  const contractsWithPartial = canPartial
    ? Math.min(
        maxC,
        profile.preferredContracts !== null
          ? Math.max(2, activeSetup.contracts)
          : Math.max(minPartialBase, contractsNoPartial),
      )
    : 1;

  const withPartialLots =
    entryStyle === 'distribui_lotes'
      ? distributeContractsAcrossLots(contractsWithPartial, entryLotsCount)
      : [contractsWithPartial];

  const withPartialBase = buildHandMetrics(contractsWithPartial, withPartialLots);

  // Feed fee-adjusted gross targets into partial exit plan so 1st exit + runner hit gross gain and stop respects gross loss
  const setupForPartial: HealthySetup = {
    ...buildSetupForConfig(
      plan,
      contractsWithPartial,
      opsPerDay,
      withPartialBase.dailyGainGross,
      withPartialBase.dailyLossGross,
      effectiveDays,
      effectiveAsset,
      pointValue,
      costPerContractRt,
    ),
    dailyTarget: withPartialBase.dailyGainGross,
    dailyStop: withPartialBase.dailyLossGross,
    ptsPerOpTarget: withPartialBase.ptsPerOpTarget,
    ptsPerOpStop: withPartialBase.ptsPerOpStop,
  };

  const partialPlan = computePartialExitPlan(
    setupForPartial,
    effectiveAsset,
    pointValue,
    { ...profile, partialEnabled: true },
  );

  const withPartial: PartialFullHandScenario = {
    ...withPartialBase,
    available: canPartial,
    ptsPerOpTarget: partialPlan.weightedAvgWinPts,
    ptsPerOpStop: partialPlan.stopPts,
    priceLadder:
      entryStyle === 'distribui_lotes' && withPartialLots.length > 1
        ? computePriceLevelLadder(
            withPartialLots,
            entryLevelStepPts,
            partialPlan.stopPts,
            partialPlan.weightedAvgWinPts,
            effectiveAsset,
          )
        : null,
    partialPlan,
  };

  const activeModeScenario = profile.partialEnabled && canPartial ? withPartial : noPartial;
  const withinFirmDailyStop =
    plan.dailyStop && plan.dailyStop > 0 ? exactDailyStop <= plan.dailyStop + 0.01 : true;

  return {
    dailyGainNet: exactDailyTarget,
    dailyGainGross: activeModeScenario.dailyGainGross,
    dailyLossNet: exactDailyStop,
    dailyLossGross: activeModeScenario.dailyLossGross,
    dailyCostRt: activeModeScenario.dailyCostRt,
    feesExceedStop: activeModeScenario.feesExceedStop,
    firmDailyStop: plan.dailyStop ?? null,
    withinFirmDailyStop,
    ddRiskPctPerDay: activeModeScenario.ddRiskPctPerDay,
    folegoDays: activeModeScenario.folegoDays,
    opsPerDay,
    entryStyle,
    entryLotsCount,
    entryLevelStepPts,
    partialEnabled: Boolean(profile.partialEnabled),
    noPartial,
    withPartial,
  };
}


