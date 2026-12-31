import type {
  ApprovalCalendarSummary,
  ApprovalHoliday,
  AssetCode,
  CalculateResponse,
  ClosestFeeEntry,
  DynamicContractOption,
  DynamicOpsOption,
  FullHandScenario,
  HealthySetup,
  IdealPlusClosestResult,
  LeverageRangeRecommendation,
  OperationalManagementPlan,
  PartialExitPlan,
  PartialFullHandScenario,
  PlanFit,
  PlanFormat,
  PlanMetrics,
  ProfileIncoherence,
  ProjectionPoint,
  PropPlan,
  RiskDetailPayload,
  SingleStopBreachScenario,
  TraderProfile,
  Verdict,
} from '../src/types';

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
  partialEnabled: true,
  partialPct: 50,
  partialTargetPts: null,
  moveStopToBreakeven: true,
};

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function optionalNum(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeTraderProfile(raw: unknown): TraderProfile {
  const src = raw && typeof raw === 'object' ? (raw as Partial<TraderProfile>) : {};
  const asset: AssetCode =
    src.asset === 'WIN' || src.asset === 'CUSTOM' || src.asset === 'WDO' ? src.asset : 'WDO';
  const traderStage =
    src.traderStage === 'estudo' || src.traderStage === 'profissional'
      ? src.traderStage
      : 'consistente';
  const startDate =
    typeof src.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.startDate.slice(0, 10))
      ? src.startDate.slice(0, 10)
      : null;

  return {
    winRatePct: clampNum(src.winRatePct, DEFAULT_TRADER_PROFILE.winRatePct, 1, 99),
    payoff: clampNum(src.payoff, DEFAULT_TRADER_PROFILE.payoff, 0.1, 20),
    businessDays: Math.round(clampNum(src.businessDays, DEFAULT_TRADER_PROFILE.businessDays, 1, 260)),
    holidays: Math.round(clampNum(src.holidays, 0, 0, 60)),
    approvalDays: Math.round(clampNum(src.approvalDays, DEFAULT_TRADER_PROFILE.approvalDays, 1, 365)),
    startDate,
    asset,
    customPointValue: clampNum(src.customPointValue, 1, 0.01, 10000),
    costPerContractWdo: clampNum(src.costPerContractWdo, DEFAULT_TRADER_PROFILE.costPerContractWdo, 0, 200),
    costPerContractWin: clampNum(src.costPerContractWin, DEFAULT_TRADER_PROFILE.costPerContractWin, 0, 200),
    costPerContractCustom: clampNum(src.costPerContractCustom, 1, 0, 200),
    preferredContracts: optionalNum(src.preferredContracts, 1, 1000),
    preferredOpsPerDay: optionalNum(src.preferredOpsPerDay, 1, 20),
    currentContracts: optionalNum(src.currentContracts, 1, 1000),
    desiredContracts: optionalNum(src.desiredContracts, 1, 1000),
    monthlyIncomeGoal: optionalNum(src.monthlyIncomeGoal, 100, 10_000_000),
    onlySimilarPlans: Boolean(src.onlySimilarPlans),
    currentCapital: optionalNum(src.currentCapital, 100, 10_000_000),
    traderStage,
    partialEnabled: src.partialEnabled !== false,
    partialPct: clampNum(src.partialPct, 50, 10, 90),
    partialTargetPts: optionalNum(src.partialTargetPts, 0.5, 5000),
    moveStopToBreakeven: src.moveStopToBreakeven !== false,
  };
}

export function classifyPlanFormat(plan: PropPlan): { format: PlanFormat; label: string } {
  const hay = `${plan.category ?? ''} ${plan.name ?? ''} ${plan.payoutNote ?? ''} ${plan.notes ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/\b(direto|remunerad|pular|imediato|instant|europass|veloz|fasttrack)/.test(hay)) {
    return { format: 'direto_remunerado', label: 'Simulador Remunerado' };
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
  minHeavy: number;
  minIdeal: number;
  ideal: number;
  max: number;
} {
  if (asset === 'WIN') return { minHeavy: 100, minIdeal: 125, ideal: 200, max: 350 };
  return { minHeavy: 2.0, minIdeal: 2.5, ideal: 4.0, max: 7.0 };
}

/**
 * Half-down rounding: fractional part strictly above 0.5 rounds up,
 * while 0.5 or below rounds down.
 */
export function roundHalfDown(value: number): number {
  return Math.ceil(value - 0.5 - 1e-9);
}

/**
 * Ideal contract sizing: 9% to 11% of (meta ÷ 100), rounded half-down
 * (> 0.5 rounds up, <= 0.5 rounds down), clamped to [1, maxContracts].
 */
export function computeIdealContractRangeForTarget(
  target: number,
  maxContracts: number,
): { minContracts: number; maxContracts: number } {
  const safeMax = Math.max(1, Math.round(maxContracts || 1));
  const safeTarget = Math.max(0, target);
  if (safeTarget <= 0) return { minContracts: 1, maxContracts: 1 };

  const metaDiv100 = safeTarget / 100;
  const rawMin = roundHalfDown(metaDiv100 * 0.09);
  const rawMax = roundHalfDown(metaDiv100 * 0.11);

  const minContracts = Math.max(1, Math.min(safeMax, rawMin));
  const maxContractsClamped = Math.max(minContracts, Math.min(safeMax, rawMax));
  return { minContracts, maxContracts: maxContractsClamped };
}

/**
 * Reserves a 10% early safety buffer in B3 business days so the target is always
 * reached at least 10% ahead of the stipulated deadline.
 */
export function computeTargetBusinessDaysWithBuffer(
  totalBusinessDays: number,
  bufferPct = 10,
): { totalBusinessDays: number; targetBusinessDays: number; bufferDays: number } {
  const safeTotal = Math.max(1, Math.round(totalBusinessDays));
  const safePct = Math.max(0, Math.min(50, bufferPct));
  const targetBusinessDays = Math.max(1, Math.floor((safeTotal * (100 - safePct)) / 100));
  return {
    totalBusinessDays: safeTotal,
    targetBusinessDays,
    bufferDays: Math.max(0, safeTotal - targetBusinessDays),
  };
}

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

export function computeMinPayoffForWinRate(winRatePct: number): number {
  const safeWr = Math.min(99, Math.max(1, winRatePct));
  return (100 - safeWr) / safeWr;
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

  const { minHeavy, minIdeal, ideal, max } = getHealthyPtsCeiling(asset);
  const isStopTooShort = ptsPerOpStop <= minHeavy + 1e-9;
  const isStopBelowIdeal = !isStopTooShort && ptsPerOpStop < minIdeal - 1e-9;
  const isRealisticPts = ptsPerOpStop <= max + 1e-9;
  const isIdealPts = ptsPerOpStop <= ideal + 1e-9;
  const { maxContracts: idealMaxContracts } = computeIdealContractRangeForTarget(
    plan.target,
    plan.maxContracts,
  );
  const contractsPctOfMax = plan.maxContracts > 0 ? (safeContracts / plan.maxContracts) * 100 : 100;
  const contractsOverIdealPct =
    idealMaxContracts > 0 ? Math.round(((safeContracts - idealMaxContracts) / idealMaxContracts) * 100) : 0;
  const isLowContracts = safeContracts <= idealMaxContracts || contractsPctOfMax <= 25;
  const isLowOps = safeOps >= 2 && safeOps <= 4;
  const isSingleOp = safeOps === 1;
  const isHighOpsAttention = safeOps >= 5 && safeOps <= 6;
  const isExcessiveOps = safeOps > 6;
  const isHeavyContracts = safeContracts > idealMaxContracts * 2 && contractsPctOfMax > 35;
  const isAboveIdeal50 = !isHeavyContracts && safeContracts >= idealMaxContracts * 1.5 - 1e-9;
  const isModerateContracts =
    !isHeavyContracts &&
    (isAboveIdeal50 || (safeContracts > Math.max(idealMaxContracts, 3) && contractsPctOfMax > 25));
  const feePctOfTarget = plan.target > 0 ? (totalPeriodCost / plan.target) * 100 : 0;
  const isHeavyFees = feePctOfTarget > 40;
  const isAttentionFees = !isHeavyFees && feePctOfTarget > 25;

  let healthLabel: HealthySetup['healthLabel'] = 'Sadio';
  if (
    !withinFirmDailyStop ||
    ddRiskPctPerDay > 15 ||
    !isRealisticPts ||
    isStopTooShort ||
    isHeavyContracts ||
    isExcessiveOps ||
    isHeavyFees
  ) {
    healthLabel = 'Pesado';
  } else if (
    ddRiskPctPerDay > 8 ||
    !isIdealPts ||
    isStopBelowIdeal ||
    isModerateContracts ||
    isSingleOp ||
    isHighOpsAttention ||
    isAttentionFees
  ) {
    healthLabel = 'Atenção';
  }

  // Operational scenario classification (compares contract/ops setups within the same plan)
  const heavyReasons: string[] = [];
  if (!withinFirmDailyStop) heavyReasons.push('Estoura stop da mesa');
  if (ddRiskPctPerDay > 15) heavyReasons.push('DD/dia > 15%');
  if (isStopTooShort) heavyReasons.push('Stop curto (ruído)');
  if (!isRealisticPts) heavyReasons.push('Stop muito largo');
  if (isExcessiveOps) heavyReasons.push(`Acima de 6 op/d`);
  if (isHeavyFees) heavyReasons.push(`Taxas ${Math.round(feePctOfTarget)}% da meta`);
  if (isHeavyContracts) heavyReasons.push(`Mão pesada (${Math.round(contractsPctOfMax)}% mesa)`);

  const attentionReasons: string[] = [];
  if (isSingleOp) attentionReasons.push('1 op/d · tiro único');
  if (isHighOpsAttention) attentionReasons.push(`${safeOps} op/d · exige atenção`);
  if (isAboveIdeal50) {
    attentionReasons.push(`+${contractsOverIdealPct}% acima do ideal`);
  } else if (isModerateContracts && !isHeavyContracts) {
    attentionReasons.push(`Mão alta (${Math.round(contractsPctOfMax)}% mesa)`);
  }
  if (isStopBelowIdeal) attentionReasons.push('Stop apertado');
  if (!isIdealPts && isRealisticPts) attentionReasons.push('Stop largo');
  if (isAttentionFees) attentionReasons.push(`Taxas ${Math.round(feePctOfTarget)}% da meta`);

  let scenarioLabel: HealthySetup['scenarioLabel'] = 'Sadio';
  let scenarioReason = ddRiskPctPerDay > 8 ? 'Equilibrado (DD/d elevado)' : 'Equilibrado';
  if (heavyReasons.length > 0) {
    scenarioLabel = 'Pesado';
    scenarioReason = heavyReasons.slice(0, 2).join(' · ');
  } else if (attentionReasons.length > 0) {
    scenarioLabel = 'Atenção';
    scenarioReason = attentionReasons.slice(0, 2).join(' · ');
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
    scenarioLabel,
    scenarioReason,
  };
}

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

  return Array.from(
    new Set(rawCandidates.map((c) => Math.max(1, Math.min(safeMax, Math.round(c))))),
  )
    .sort((a, b) => a - b)
    .map((contracts) => ({
      contracts,
      pctOfMax: (contracts / safeMax) * 100,
      isIdeal: contracts === ideal,
    }));
}

export function buildDynamicOpsOptions(idealOps: number): DynamicOpsOption[] {
  const ideal = Math.max(1, Math.min(20, Math.round(idealOps || 1)));
  const raw = ideal <= 1 ? [1, 2, 3] : [ideal - 1, ideal, Math.min(20, ideal + 1)];
  return Array.from(new Set(raw))
    .sort((a, b) => a - b)
    .map((ops) => ({ ops, isIdeal: ops === ideal }));
}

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
  // Prioritize 2-4 op/d (Sadio) before 1 op/d or 5-6 op/d (Atenção) and 7+ op/d (Pesado).
  const opsPriorityOrder = [
    2, 3, 4,
    1,
    5, 6,
    ...Array.from({ length: maxOpsSearch - 6 }, (_, idx) => idx + 7),
  ];

  for (const ops of opsPriorityOrder) {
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
      if (candidate.ptsPerOpStop >= minIdeal - 1e-9 && candidate.ptsPerOpStop <= ideal + 1e-9) {
        return candidate;
      }
    }
  }

  let bestUnderIdeal: HealthySetup | null = null;
  for (const ops of opsPriorityOrder) {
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
        if (!bestUnderIdeal || candidate.ptsPerOpStop > bestUnderIdeal.ptsPerOpStop + 1e-9) {
          bestUnderIdeal = candidate;
        }
      }
    }
    if (bestUnderIdeal) return bestUnderIdeal;
  }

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
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

export function getBrazilianB3Holidays(year: number): Map<string, string> {
  const easter = computeEasterSundayUtc(year);
  return new Map<string, string>([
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
}

export function computeApprovalBusinessDays(
  startDateIso: string,
  approvalDays: number,
): ApprovalCalendarSummary {
  const safeDays = Math.max(1, Math.min(365, Math.round(approvalDays || 60)));
  const cleanIso = /^\d{4}-\d{2}-\d{2}$/.test(startDateIso.slice(0, 10))
    ? startDateIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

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
    if (holidayName) holidays.push({ iso, name: holidayName });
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

export function getDefaultPartialPts(asset: AssetCode): number {
  if (asset === 'WIN') return 150;
  if (asset === 'WDO') return 3.0;
  return 4.0;
}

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

export function computePlanFit(
  plan: PropPlan,
  setup: HealthySetup,
  profile: TraderProfile,
): PlanFit {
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
    const idealCapital = capitalRatio === null ? true : capitalRatio >= 1.5 && capitalRatio <= 4.5;
    const tightIncome =
      incomeGoal && incomeGoal > 0 ? Math.abs(projectedMonthlyNet / incomeGoal - 1) <= 0.35 : true;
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
        ? 'Margem abaixo de 1,2x do seu capital atual'
        : contractsDir === 'low'
          ? `Limite da mesa (${plan.maxContracts} ct) abaixo do desejado`
          : 'Meta abaixo do rendimento mensal informado',
  };
}

export function evaluatePlan(
  plan: PropPlan,
  profile: TraderProfile,
  referenceDateIso = new Date().toISOString().slice(0, 10),
  precomputedCalendar?: ApprovalCalendarSummary | null,
): PlanMetrics {
  const effectiveAsset: AssetCode = profile.asset;
  const pointValue = getPointValue(effectiveAsset, plan.pointValue ?? profile.customPointValue);
  const costPerContractRt = getCostPerContract(effectiveAsset, profile);

  const calendarWindow =
    precomputedCalendar !== undefined
      ? precomputedCalendar
      : profile.startDate && /^\d{4}-\d{2}-\d{2}$/.test(profile.startDate)
        ? computeApprovalBusinessDays(profile.startDate, profile.approvalDays || 60)
        : null;

  const rawBusinessDays = Math.max(
    1,
    Math.round(calendarWindow ? calendarWindow.businessDays : profile.businessDays - profile.holidays),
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
  const activationFee =
    typeof plan.activationFee === 'number' && Number.isFinite(plan.activationFee) && plan.activationFee > 0
      ? plan.activationFee
      : 0;
  const totalFee = hasFee ? (plan.fee as number) + activationFee : null;
  const effectiveFee = totalFee !== null ? Math.max(0, totalFee - (plan.cashback ?? 0)) : null;
  const costPer1kDd =
    totalFee !== null && plan.drawdown > 0 ? totalFee / (plan.drawdown / 1000) : null;
  const leverageMultiple =
    totalFee !== null && totalFee > 0 && plan.drawdown > 0
      ? plan.drawdown / totalFee
      : null;
  const { format: planFormat, label: planFormatLabel } = classifyPlanFormat(plan);

  const netDailyAfterPayout = exact.expectancyPerDay * (Math.max(0, plan.payoutPct) / 100);
  const daysToRecoverFee =
    effectiveFee !== null && netDailyAfterPayout > 0 ? effectiveFee / netDailyAfterPayout : null;

  const discountPct =
    hasFee && plan.feeFull && plan.feeFull > (plan.fee as number)
      ? ((plan.feeFull - (plan.fee as number)) / (plan.feeFull + activationFee)) * 100
      : null;

  const reviewAgeDays = daysBetweenIso(plan.reviewedAt, referenceDateIso);
  const isReviewStale = reviewAgeDays > 7;
  const isPromoExpired = Boolean(
    plan.promoExpiresAt && plan.promoExpiresAt.slice(0, 10) < referenceDateIso.slice(0, 10),
  );

  let score = 46;
  const reasons: string[] = [];

  if (!exact.isViable) {
    score = 10;
    reasons.push('Expectativa matemática negativa para o acerto/payoff informados');
  } else {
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
    } else if (planFormat === 'direto_remunerado' || planFormat === 'sem_prazo') {
      score += 3;
    }

    if (setup.folegoDays >= 18) score += 8;
    else if (setup.folegoDays >= 12) score += 4;
    else if (setup.folegoDays < 8) {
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
    activationFee,
    totalFee,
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
    fit: computePlanFit(plan, setup, profile),
    partialExit: computePartialExitPlan(activeSetup, effectiveAsset, pointValue, profile),
    reviewAgeDays,
    isReviewStale,
    isPromoExpired,
    discountPct,
  };
}

export function detectProfileIncoherence(profile: TraderProfile): ProfileIncoherence | null {
  const contracts = profile.desiredContracts ?? profile.currentContracts;
  const income = profile.monthlyIncomeGoal;
  if (!contracts || contracts <= 0 || !income || income <= 0) return null;

  const expectedPerContract = profile.asset === 'WIN' ? 900 : 1000;
  const expectedLow = contracts * expectedPerContract * 0.5;
  const expectedHigh = contracts * expectedPerContract * 2.5;
  const suggestedIncome = Math.max(1000, Math.round((contracts * expectedPerContract) / 500) * 500);
  const suggestedContracts = Math.max(1, Math.min(100, Math.round(income / expectedPerContract)));

  if (income < expectedLow && contracts >= 3) {
    return {
      kind: 'too_many_contracts',
      message: `${contracts} contratos é muito alto para R$ ${income.toLocaleString('pt-BR')}/mês — isso pode esconder planos de entrada. Para esse rendimento, ${suggestedContracts} ${suggestedContracts === 1 ? 'contrato basta' : 'contratos bastam'}; com ${contracts} ct, o retorno compatível parte de ~R$ ${suggestedIncome.toLocaleString('pt-BR')}/mês.`,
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

function roundToStep(value: number, step = 500): number {
  return Math.max(step, Math.round(value / step) * step);
}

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
    recommendedFormatLabel = 'Simulador Remunerado';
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
      explanation:
        'Alavancar cerca de 3× o que você já opera hoje amplia seu potencial financeiro sem gerar o salto emocional de pegar uma mesa gigante.',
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

export function buildScenarioMatrix(metrics: PlanMetrics): HealthySetup[] {
  const { plan, setup, exactDailyTarget, exactDailyStop, effectiveDays, effectiveAsset, pointValue, costPerContractRt } =
    metrics;
  const maxC = Math.max(1, plan.maxContracts || 1);
  const dailyVolume = Math.max(1, setup.contracts * setup.opsPerDay);

  const candidates: Array<{ contracts: number; ops: number }> = [
    { contracts: setup.contracts, ops: setup.opsPerDay },
  ];

  // 1. Daily-volume equivalents across 1..6 ops/day (max hand at 1 op/d down to min hand at 6 op/d)
  const volumeByContracts = new Map<number, { ops: number; diff: number }>();
  for (const ops of [1, 2, 3, 4, 5, 6]) {
    const rawCt = dailyVolume / ops;
    const ct = Math.max(1, Math.min(maxC, Math.round(rawCt)));
    const diff = Math.abs(ct * ops - dailyVolume) / dailyVolume;
    const isBoundary = ops === 1 || ops === 6;
    if (!isBoundary && diff > 0.16) continue;
    const prev = volumeByContracts.get(ct);
    if (!prev || diff < prev.diff - 1e-6) {
      volumeByContracts.set(ct, { ops, diff });
    }
  }
  for (const [ct, info] of volumeByContracts.entries()) {
    candidates.push({ contracts: ct, ops: info.ops });
  }

  // 2. Under-leveraged contrast at the ideal ops/day (shows why too few contracts widens the stop)
  if (setup.contracts >= 2) {
    const lowCt = Math.max(1, Math.floor(setup.contracts * 0.5));
    if (lowCt < setup.contracts) {
      candidates.push({ contracts: lowCt, ops: setup.opsPerDay });
    }
  }

  // 3. One step heavier than ideal at the same ops/day (shows tighter stop / rising fees)
  if (setup.contracts + 1 <= maxC) {
    candidates.push({ contracts: setup.contracts + 1, ops: setup.opsPerDay });
  }

  // 4. Firm contract limit stress test
  if (maxC > setup.contracts) {
    candidates.push({ contracts: maxC, ops: Math.max(2, setup.opsPerDay) });
  }

  const seen = new Set<string>();
  const rows: HealthySetup[] = [];
  for (const c of candidates) {
    const ct = Math.min(maxC, Math.max(1, Math.round(c.contracts)));
    const ops = Math.max(1, Math.round(c.ops));
    const key = `${ct}-${ops}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(
      buildSetupForConfig(
        plan,
        ct,
        ops,
        exactDailyTarget,
        exactDailyStop,
        effectiveDays,
        effectiveAsset,
        pointValue,
        costPerContractRt,
      ),
    );
  }

  // Order smoothly from fewest contracts (top) to firm limit (bottom)
  rows.sort((a, b) => a.contracts - b.contracts || b.opsPerDay - a.opsPerDay);
  return rows;
}

/**
 * Calculates what stop size (in points) using the plan's maxContracts in 1 op/day
 * would consume 100% of the firm's total drawdown in a single stop.
 */
export function computeSingleStopBreachScenario(
  metrics: PlanMetrics,
): SingleStopBreachScenario | null {
  const drawdown = metrics.plan.drawdown;
  const pointValue = metrics.pointValue;
  const costPerContractRt = Math.max(0, metrics.costPerContractRt);
  const contracts = Math.max(1, Math.round(metrics.plan.maxContracts || 1));
  if (!Number.isFinite(drawdown) || drawdown <= 0 || !Number.isFinite(pointValue) || pointValue <= 0) {
    return null;
  }

  const cashPerPoint = contracts * pointValue;
  const costOneOp = contracts * costPerContractRt;
  const availableForStop = Math.max(0, drawdown - costOneOp);
  const stopPts = availableForStop / cashPerPoint;
  const stopPtsNoFees = drawdown / cashPerPoint;
  const totalLoss = costOneOp + stopPts * cashPerPoint;
  const ddPct = (totalLoss / drawdown) * 100;

  return {
    contracts,
    opsPerDay: 1,
    stopPts,
    stopPtsNoFees,
    costOneOp,
    totalLoss,
    ddPct,
  };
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
    { day: 0, base: 0, optimistic: 0, conservative: 0, target: metrics.plan.target, ddFloor: -metrics.plan.drawdown },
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
  const eligible = all.filter((m) => m.plan.fee !== null && m.plan.fee !== undefined && m.isViable);
  if (eligible.length === 0) return all[0] ?? null;
  return [...eligible].sort((a, b) => b.mesaLabScore - a.mesaLabScore)[0];
}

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
  const getTotalFee = (m: PlanMetrics): number | null =>
    m.totalFee !== null && m.totalFee !== undefined ? m.totalFee : m.plan.fee ?? null;
  const inRangePriced = inRange.filter((m) => getTotalFee(m) !== null);
  const idealPool = inRangePriced.length > 0 ? inRangePriced : inRange.length > 0 ? inRange : all;
  const ideal = pickBestRecommendation(idealPool);
  if (!ideal) {
    return { ideal: null, closestByFee: [], combined: [], idealIsInRange: false };
  }

  const idealIsInRange =
    ideal.plan.drawdown >= range.minDrawdown && ideal.plan.drawdown <= range.maxDrawdown;
  const anchorFee = getTotalFee(ideal);
  const candidates = all.filter(
    (m) => m.plan.id !== ideal.plan.id && getTotalFee(m) !== null,
  );

  let picked: ClosestFeeEntry[];
  if (anchorFee !== null && candidates.length > 0) {
    picked = [...candidates]
      .sort((a, b) => {
        const diffA = Math.abs((getTotalFee(a) as number) - anchorFee);
        const diffB = Math.abs((getTotalFee(b) as number) - anchorFee);
        if (Math.abs(diffA - diffB) > 0.01) return diffA - diffB;
        return b.mesaLabScore - a.mesaLabScore;
      })
      .slice(0, closestCount)
      .map((metrics) => ({ metrics, feeDiff: (getTotalFee(metrics) as number) - anchorFee }));
  } else {
    picked = all
      .filter((m) => m.plan.id !== ideal.plan.id)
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
  const opsPerDay = Math.max(1, activeSetup.opsPerDay);

  const buildHandMetrics = (contracts: number): FullHandScenario => {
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
    const dailyGainGross = exactDailyTarget + dailyCostRt;
    const rawDailyLossGross = exactDailyStop - dailyCostRt;
    const feesExceedStop = rawDailyLossGross <= 0;
    const dailyLossGross = Math.max(0, rawDailyLossGross);

    const cashPerOpTargetNet = exactDailyTarget / opsPerDay;
    const cashPerOpTargetGross = dailyGainGross / opsPerDay;
    const cashPerOpStopNet = exactDailyStop / opsPerDay;
    const cashPerOpStopGross = dailyLossGross / opsPerDay;
    const denom = contracts * pointValue;

    return {
      available: true,
      contracts,
      opsPerDay,
      dailyCostRt,
      costPerOpRt,
      dailyGainGross,
      dailyLossGross,
      feesExceedStop,
      cashPerOpTargetNet,
      cashPerOpTargetGross,
      cashPerOpStopNet,
      cashPerOpStopGross,
      ptsPerOpTarget: denom > 0 ? cashPerOpTargetGross / denom : 0,
      ptsPerOpStop: denom > 0 ? cashPerOpStopGross / denom : 0,
      ddRiskPctPerDay: setup.ddRiskPctPerDay,
      folegoDays: setup.folegoDays,
    };
  };

  const contractsNoPartial = Math.max(1, Math.min(maxC, activeSetup.contracts));
  const noPartial = buildHandMetrics(contractsNoPartial);

  const canPartial = maxC >= 2 && contractsNoPartial >= 2;
  const contractsWithPartial = canPartial ? contractsNoPartial : Math.min(maxC, 2);
  const withPartialBase = buildHandMetrics(contractsWithPartial);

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

  const partialPlan = computePartialExitPlan(setupForPartial, effectiveAsset, pointValue, {
    ...profile,
    partialEnabled: true,
  });

  const withPartial: PartialFullHandScenario = {
    ...withPartialBase,
    available: canPartial,
    ptsPerOpTarget: partialPlan.weightedAvgWinPts,
    ptsPerOpStop: partialPlan.stopPts,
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
    partialEnabled: Boolean(profile.partialEnabled),
    noPartial,
    withPartial,
  };
}

/**
 * Single backend orchestrator that computes everything the frontend needs
 * in one fast server pass (calendar, all plan evaluations, recommendation,
 * leverage range, incoherence warnings, and full Gestão Sadia details).
 */
export function computeWorkspaceEvaluation(
  plans: PropPlan[],
  rawProfile: Partial<TraderProfile>,
  selectedPlanId: string | null | undefined,
  referenceDateIso = new Date().toISOString().slice(0, 10),
): CalculateResponse {
  const profile = sanitizeTraderProfile(rawProfile);
  const effectiveStartDate = profile.startDate || referenceDateIso;
  const calendarSummary = computeApprovalBusinessDays(effectiveStartDate, profile.approvalDays);
  const calendarForEval = profile.startDate ? calendarSummary : null;

  const validPlans = plans.filter(
    (p) => p && typeof p.id === 'string' && Number.isFinite(p.target) && p.target > 0 && Number.isFinite(p.drawdown) && p.drawdown > 0,
  );

  const metricsList = validPlans.map((plan) =>
    evaluatePlan(plan, profile, referenceDateIso, calendarForEval),
  );

  const leverageRange = computeRecommendedLeverageRange(profile);
  const idealPlusClosest = selectIdealAndClosestByFee(metricsList, leverageRange, 2);
  const recommendedPlanId = idealPlusClosest.ideal?.plan.id ?? metricsList[0]?.plan.id ?? '';
  const effectivePlanId =
    selectedPlanId && metricsList.some((m) => m.plan.id === selectedPlanId)
      ? selectedPlanId
      : recommendedPlanId;

  const selectedMetrics = metricsList.find((m) => m.plan.id === effectivePlanId) ?? null;
  const selectedRiskDetail: RiskDetailPayload | null = selectedMetrics
    ? {
        planId: selectedMetrics.plan.id,
        mgmt: buildOperationalManagementPlan(selectedMetrics, profile),
        scenarios: buildScenarioMatrix(selectedMetrics),
        breachScenario: computeSingleStopBreachScenario(selectedMetrics),
        curve: buildProjectionCurve(selectedMetrics, profile),
        contractOptions: buildDynamicContractOptions(
          selectedMetrics.setup.contracts,
          selectedMetrics.plan.maxContracts || 1,
        ),
        opsOptions: buildDynamicOpsOptions(selectedMetrics.setup.opsPerDay),
        minPayoffForWinRate: computeMinPayoffForWinRate(profile.winRatePct),
        ptsRange: getHealthyPtsCeiling(selectedMetrics.effectiveAsset),
      }
    : null;

  return {
    calendarSummary,
    metricsList,
    recommendedPlanId,
    selectedPlanId: effectivePlanId,
    leverageRange,
    idealPlusClosest,
    profileIncoherence: detectProfileIncoherence(profile),
    selectedRiskDetail,
  };
}
