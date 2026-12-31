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
  PlanHealthChecklistItem,
  PlanHealthChecklistStatus,
  PlanMetrics,
  ProfileIncoherence,
  ProjectionPoint,
  PropPlan,
  RiskDetailPayload,
  ScenarioAlertItem,
  SingleStopBreachScenario,
  TraderProfile,
  Verdict,
} from '../src/types';

const SERVER_BRL_2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const SERVER_INT_0 = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 0,
});
const B3_HOLIDAY_CACHE = new Map<number, Map<string, string>>();
const MAX_OPS_SEARCH = 20;
// Prioritize 2-4 op/d (Sadio) before 1 op/d or 5-6 op/d (Atenção) and 7+ op/d (Pesado).
const OPS_PRIORITY_ORDER: readonly number[] = [
  2, 3, 4, 1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
];

export const DEFAULT_FALLBACK_PLAN_ID = 'lvl-apex-60d';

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
  completedMesaIdeal: false,
};

export function hasCompletedMesaIdeal(profile: Pick<
  TraderProfile,
  | 'completedMesaIdeal'
  | 'currentCapital'
  | 'currentContracts'
  | 'desiredContracts'
  | 'monthlyIncomeGoal'
>): boolean {
  return Boolean(
    profile.completedMesaIdeal ||
      (profile.currentCapital !== null && profile.currentCapital > 0) ||
      (profile.currentContracts !== null && profile.currentContracts > 0) ||
      (profile.desiredContracts !== null && profile.desiredContracts > 0) ||
      (profile.monthlyIncomeGoal !== null && profile.monthlyIncomeGoal > 0),
  );
}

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
    completedMesaIdeal: Boolean(src.completedMesaIdeal),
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
  dayAttention: number;
  dayHeavy: number;
  targetAttention: number;
  targetHeavyNoPartial: number;
} {
  if (asset === 'WIN') {
    return {
      minHeavy: 100,
      minIdeal: 125,
      ideal: 200,
      max: 500,
      dayAttention: 750,
      dayHeavy: 1000,
      targetAttention: 200,
      targetHeavyNoPartial: 300,
    };
  }
  return {
    minHeavy: 2.0,
    minIdeal: 2.5,
    ideal: 4.0,
    max: 10.0,
    dayAttention: 15.0,
    dayHeavy: 20.0,
    targetAttention: 4.0,
    targetHeavyNoPartial: 6.0,
  };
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

function fmtPtsLabel(value: number, asset: AssetCode): string {
  if (asset === 'WIN') {
    return `${SERVER_INT_0.format(Math.round(value))} pts`;
  }
  return `${value.toFixed(1).replace('.', ',')} pts`;
}

function fmtPctLabel(value: number, decimals = 1): string {
  return `${value.toFixed(decimals).replace('.', ',')}%`;
}

function fmtBrlLabel(value: number): string {
  return `R$ ${SERVER_BRL_2.format(value)}`;
}

/**
 * Single source of truth for all operational risk flags shared across:
 * - Cenários: poucos contratos vs. limite da mesa (buildSetupForConfig)
 * - Checklist de saúde do plano (buildPlanHealthChecklist)
 * - Alertas da seção Parâmetros (buildScenarioAlerts)
 */
function evaluateSetupRiskFlags(params: {
  plan: PropPlan;
  contracts: number;
  opsPerDay: number;
  ptsPerDayTarget: number;
  ptsPerOpTarget: number;
  ptsPerOpStop: number;
  dailyStop: number;
  dailyCostRt: number;
  totalPeriodCost: number;
  asset: AssetCode;
  partialEnabled: boolean;
}) {
  const {
    plan,
    contracts,
    opsPerDay,
    ptsPerDayTarget,
    ptsPerOpTarget,
    ptsPerOpStop,
    dailyStop,
    dailyCostRt,
    totalPeriodCost,
    asset,
    partialEnabled,
  } = params;

  const ptsRange = getHealthyPtsCeiling(asset);
  const { minContracts: idealMinContracts, maxContracts: idealMaxContracts } =
    computeIdealContractRangeForTarget(plan.target, plan.maxContracts);
  const maxC = Math.max(1, plan.maxContracts || 1);
  const contractsPctOfMax = (contracts / maxC) * 100;
  const compactContractsPct =
    contractsPctOfMax < 10 ? fmtPctLabel(contractsPctOfMax, 1) : fmtPctLabel(contractsPctOfMax, 0);
  const idealRangeLabel =
    idealMinContracts === idealMaxContracts
      ? `${idealMaxContracts} ct`
      : `${idealMinContracts}–${idealMaxContracts} ct`;
  const contractsOverIdealPct =
    idealMaxContracts > 0
      ? Math.round(((contracts - idealMaxContracts) / idealMaxContracts) * 100)
      : 0;

  const hasActivePartial = Boolean(partialEnabled) && contracts >= 2;
  const isStopTooShort = ptsPerOpStop <= ptsRange.minHeavy + 1e-9;
  const isStopBelowIdeal = !isStopTooShort && ptsPerOpStop < ptsRange.minIdeal - 1e-9;
  const isDayPtsHeavy = ptsPerDayTarget > ptsRange.dayHeavy + 1e-9;
  const isDayPtsAttention = !isDayPtsHeavy && ptsPerDayTarget > ptsRange.dayAttention + 1e-9;
  const isTargetAtOrAboveHeavy = ptsPerOpTarget >= ptsRange.targetHeavyNoPartial - 1e-9;
  const isTargetHeavyNoPartial = !hasActivePartial && isTargetAtOrAboveHeavy;
  const isTargetLongAttention =
    !isTargetHeavyNoPartial && ptsPerOpTarget > ptsRange.targetAttention + 1e-9;
  const isRealisticPts = !isDayPtsHeavy && !isStopTooShort && !isTargetHeavyNoPartial;

  const isLowContracts = contracts <= idealMaxContracts;
  const isHeavyContracts = contracts > idealMaxContracts * 2 && contractsPctOfMax > 35;
  const isAboveIdeal50 = !isHeavyContracts && contracts >= idealMaxContracts * 1.5 - 1e-9;
  const isAboveIdealRange = !isHeavyContracts && contracts > idealMaxContracts;

  const isLowOps = opsPerDay >= 2 && opsPerDay <= 4;
  const isSingleOp = opsPerDay === 1;
  const isHighOpsAttention = opsPerDay >= 5 && opsPerDay <= 6;
  const isExcessiveOps = opsPerDay > 6;

  const feePctOfTarget = plan.target > 0 ? (totalPeriodCost / plan.target) * 100 : 0;
  const isHeavyFees = feePctOfTarget > 40;
  const isAttentionFees = !isHeavyFees && feePctOfTarget > 25;
  const feesExceedStop = dailyStop - dailyCostRt <= 0;

  return {
    ptsRange,
    idealMinContracts,
    idealMaxContracts,
    idealRangeLabel,
    contractsPctOfMax,
    compactContractsPct,
    contractsOverIdealPct,
    hasActivePartial,
    isStopTooShort,
    isStopBelowIdeal,
    isDayPtsHeavy,
    isDayPtsAttention,
    isTargetAtOrAboveHeavy,
    isTargetHeavyNoPartial,
    isTargetLongAttention,
    isRealisticPts,
    isLowContracts,
    isHeavyContracts,
    isAboveIdeal50,
    isAboveIdealRange,
    isLowOps,
    isSingleOp,
    isHighOpsAttention,
    isExcessiveOps,
    feePctOfTarget,
    isHeavyFees,
    isAttentionFees,
    feesExceedStop,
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
  partialEnabled = false,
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

  const flags = evaluateSetupRiskFlags({
    plan,
    contracts: safeContracts,
    opsPerDay: safeOps,
    ptsPerDayTarget,
    ptsPerOpTarget,
    ptsPerOpStop,
    dailyStop,
    dailyCostRt,
    totalPeriodCost,
    asset,
    partialEnabled,
  });

  const dayHeavyLabel = asset === 'WIN' ? '1.000 pts' : '20 pts';
  const dayAttentionLabel = asset === 'WIN' ? '750 pts' : '15 pts';
  const targetAttentionLabel = asset === 'WIN' ? '200 pts' : '4 pts';
  const targetHeavyLabel = asset === 'WIN' ? '300 pts' : '6 pts';

  const heavyReasons: string[] = [];
  if (!withinFirmDailyStop) heavyReasons.push('Estoura stop da mesa');
  if (ddRiskPctPerDay > 15) heavyReasons.push('DD/dia > 15%');
  if (flags.isTargetHeavyNoPartial) heavyReasons.push(`Alvo ≥ ${targetHeavyLabel} s/ parcial`);
  if (flags.isDayPtsHeavy) heavyReasons.push(`Pts/dia > ${dayHeavyLabel}`);
  if (flags.isStopTooShort) heavyReasons.push('Stop curto (ruído)');
  if (flags.isExcessiveOps) heavyReasons.push('Acima de 6 op/d');
  if (flags.isHeavyFees) heavyReasons.push(`Taxas ${Math.round(flags.feePctOfTarget)}% da meta`);
  if (flags.isHeavyContracts) {
    heavyReasons.push(`Mão pesada (${Math.round(flags.contractsPctOfMax)}% mesa)`);
  }

  const attentionReasons: string[] = [];
  if (flags.isTargetLongAttention) {
    attentionReasons.push(
      flags.isTargetAtOrAboveHeavy
        ? `Alvo ≥ ${targetHeavyLabel} (exige parcial)`
        : `Alvo > ${targetAttentionLabel} (paga payoff)`,
    );
  }
  if (flags.isDayPtsAttention) attentionReasons.push(`Pts/dia > ${dayAttentionLabel}`);
  if (flags.isSingleOp) attentionReasons.push('1 op/d · tiro único');
  if (flags.isHighOpsAttention) attentionReasons.push(`${safeOps} op/d · exige atenção`);
  if (flags.isAboveIdeal50) {
    attentionReasons.push(`+${flags.contractsOverIdealPct}% acima do ideal`);
  } else if (flags.isAboveIdealRange) {
    attentionReasons.push(`Acima da faixa ideal (${flags.idealRangeLabel})`);
  }
  if (flags.isStopBelowIdeal) attentionReasons.push('Stop apertado');
  if (flags.isAttentionFees) {
    attentionReasons.push(`Taxas ${Math.round(flags.feePctOfTarget)}% da meta`);
  }

  let scenarioLabel: HealthySetup['scenarioLabel'] = 'Sadio';
  let scenarioReason = 'Equilibrado';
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
    isRealisticPts: flags.isRealisticPts,
    isLowContracts: flags.isLowContracts,
    isLowOps: flags.isLowOps,
    healthLabel: scenarioLabel,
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
  partialEnabled = false,
): HealthySetup {
  const { minIdeal, ideal, dayAttention, targetAttention } = getHealthyPtsCeiling(asset);
  const { minContracts, maxContracts } = computeIdealContractRangeForTarget(
    plan.target,
    plan.maxContracts,
  );

  let stopOnlyFallback: { contracts: number; ops: number } | null = null;
  let fallbackOps: number | null = null;
  let bestUnderIdeal: { contracts: number; ops: number; ptsPerOpStop: number } | null = null;

  for (let i = 0; i < OPS_PRIORITY_ORDER.length; i += 1) {
    const ops = OPS_PRIORITY_ORDER[i];
    for (let contracts = minContracts; contracts <= maxContracts; contracts += 1) {
      const denom = contracts * pointValue;
      const dailyCostRt = contracts * ops * costPerContractRt;
      const ptsPerDayTarget = (dailyTarget + dailyCostRt) / denom;
      const ptsPerOpTarget = ptsPerDayTarget / ops;
      const ptsPerOpStop = Math.max(0, dailyStop - dailyCostRt) / (denom * ops);

      if (ptsPerOpStop >= minIdeal - 1e-9 && ptsPerOpStop <= ideal + 1e-9) {
        if (
          ptsPerOpTarget <= targetAttention + 1e-9 &&
          ptsPerDayTarget <= dayAttention + 1e-9
        ) {
          return buildSetupForConfig(
            plan,
            contracts,
            ops,
            dailyTarget,
            dailyStop,
            effectiveDays,
            asset,
            pointValue,
            costPerContractRt,
            partialEnabled,
          );
        }
        if (!stopOnlyFallback) {
          stopOnlyFallback = { contracts, ops };
        }
      }
      if (ptsPerOpStop <= ideal + 1e-9 && (fallbackOps === null || fallbackOps === ops)) {
        fallbackOps = ops;
        if (!bestUnderIdeal || ptsPerOpStop > bestUnderIdeal.ptsPerOpStop + 1e-9) {
          bestUnderIdeal = { contracts, ops, ptsPerOpStop };
        }
      }
    }
  }

  const chosen = stopOnlyFallback ?? bestUnderIdeal ?? { contracts: maxContracts, ops: MAX_OPS_SEARCH };
  return buildSetupForConfig(
    plan,
    chosen.contracts,
    chosen.ops,
    dailyTarget,
    dailyStop,
    effectiveDays,
    asset,
    pointValue,
    costPerContractRt,
    partialEnabled,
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
  const cached = B3_HOLIDAY_CACHE.get(year);
  if (cached) return cached;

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
  B3_HOLIDAY_CACHE.set(year, map);
  return map;
}

export function computeApprovalBusinessDays(
  startDateIso: string,
  approvalDays: number,
): ApprovalCalendarSummary {
  const safeDays = Math.max(1, Math.min(365, Math.round(approvalDays || 60)));
  const cleanIso = /^\d{4}-\d{2}-\d{2}$/.test(startDateIso.slice(0, 10))
    ? startDateIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const cursor = new Date(`${cleanIso}T00:00:00Z`);
  let weekdaysTotal = 0;
  const holidays: ApprovalHoliday[] = [];
  let endIso = cleanIso;

  for (let offset = 0; offset < safeDays; offset += 1) {
    if (offset > 0) cursor.setUTCDate(cursor.getUTCDate() + 1);
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      weekdaysTotal += 1;
      const iso = formatUtcIso(cursor);
      const holidayName = getBrazilianB3Holidays(cursor.getUTCFullYear()).get(iso);
      if (holidayName) holidays.push({ iso, name: holidayName });
      if (offset === safeDays - 1) endIso = iso;
    } else if (offset === safeDays - 1) {
      endIso = formatUtcIso(cursor);
    }
  }

  return {
    startDate: cleanIso,
    endDate: endIso,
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
  const tick = asset === 'WIN' ? 5 : 0.5;
  const defaultPartialPts = getDefaultPartialPts(asset);
  let autoPartialPts = defaultPartialPts;
  if (setup.ptsPerOpTarget > 0 && defaultPartialPts >= setup.ptsPerOpTarget - 1e-6) {
    const stepped = Math.floor((setup.ptsPerOpTarget - tick) / tick) * tick;
    autoPartialPts =
      stepped >= tick
        ? stepped
        : Math.max(0.1, Number((setup.ptsPerOpTarget * 0.7).toFixed(asset === 'WIN' ? 0 : 1)));
  }
  const partialPts =
    profile.partialTargetPts !== null && profile.partialTargetPts > 0
      ? profile.partialTargetPts
      : autoPartialPts;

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
    Boolean(profile.partialEnabled),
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
          Boolean(profile.partialEnabled),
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

export function buildScenarioMatrix(
  metrics: PlanMetrics,
  partialEnabled = false,
): HealthySetup[] {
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

  // 2. Under-leveraged contrast at the ideal ops/day (shows why too few contracts increases pts/day and target length)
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
        partialEnabled,
      ),
    );
  }

  // Order smoothly from fewest contracts (top) to firm limit (bottom), keeping the risk gradient contiguous
  rows.sort(
    (a, b) =>
      a.contracts - b.contracts ||
      (a.contracts >= setup.contracts ? a.opsPerDay - b.opsPerDay : b.opsPerDay - a.opsPerDay),
  );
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
  let best: PlanMetrics | null = null;
  for (let i = 0; i < all.length; i += 1) {
    const m = all[i];
    if (m.plan.fee === null || m.plan.fee === undefined || !m.isViable) continue;
    if (!best || m.mesaLabScore > best.mesaLabScore) {
      best = m;
    }
  }
  return best ?? all[0] ?? null;
}

export function selectIdealAndClosestByFee(
  all: PlanMetrics[],
  range: Pick<LeverageRangeRecommendation, 'minDrawdown' | 'maxDrawdown'>,
  closestCount = 2,
  preferredDefaultPlanId?: string | null,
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

  const preferredIdeal = preferredDefaultPlanId
    ? all.find((m) => m.plan.id === preferredDefaultPlanId) ??
      all.find(
        (m) =>
          /\blvl\b/i.test(m.plan.firm) &&
          /\bapex\b/i.test(m.plan.name) &&
          (m.plan.maxDays === 60 || /60\s*d/i.test(m.plan.name)),
      )
    : undefined;

  const ideal = preferredIdeal ?? pickBestRecommendation(idealPool);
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

  const buildHandMetrics = (contracts: number): { scenario: FullHandScenario; setup: HealthySetup } => {
    const setup =
      contracts === activeSetup.contracts && opsPerDay === activeSetup.opsPerDay
        ? activeSetup
        : buildSetupForConfig(
            plan,
            contracts,
            opsPerDay,
            exactDailyTarget,
            exactDailyStop,
            effectiveDays,
            effectiveAsset,
            pointValue,
            costPerContractRt,
            Boolean(profile.partialEnabled),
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
      setup,
      scenario: {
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
      },
    };
  };

  const contractsNoPartial = Math.max(1, Math.min(maxC, activeSetup.contracts));
  const noPartialResult = buildHandMetrics(contractsNoPartial);
  const noPartial = noPartialResult.scenario;

  const canPartial = maxC >= 2 && contractsNoPartial >= 2;
  const contractsWithPartial = canPartial ? contractsNoPartial : Math.min(maxC, 2);
  const withPartialResult =
    contractsWithPartial === contractsNoPartial
      ? noPartialResult
      : buildHandMetrics(contractsWithPartial);
  const withPartialBase = withPartialResult.scenario;

  const partialPlan = computePartialExitPlan(withPartialResult.setup, effectiveAsset, pointValue, {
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
 * Builds the unified "Checklist de saúde do plano" aligned 1-to-1 with every rule
 * in "Cenários: poucos contratos vs. limite da mesa" and "Tabela de gestão por operação".
 * On the ideal setup of any healthy plan, every item evaluates to 'ok'.
 */
export function buildPlanHealthChecklist(
  metrics: PlanMetrics,
  profile: TraderProfile,
): PlanHealthChecklistItem[] {
  const { plan, activeSetup: active, effectiveAsset } = metrics;
  const flags = evaluateSetupRiskFlags({
    plan,
    contracts: active.contracts,
    opsPerDay: active.opsPerDay,
    ptsPerDayTarget: active.ptsPerDayTarget,
    ptsPerOpTarget: active.ptsPerOpTarget,
    ptsPerOpStop: active.ptsPerOpStop,
    dailyStop: active.dailyStop,
    dailyCostRt: active.dailyCostRt,
    totalPeriodCost: active.totalPeriodCost,
    asset: effectiveAsset,
    partialEnabled: Boolean(profile.partialEnabled),
  });
  const { ptsRange } = flags;

  const isViable = metrics.isViable && profile.winRatePct > metrics.breakevenWinRatePct;
  const expectancyStatus: PlanHealthChecklistStatus = isViable ? 'ok' : 'heavy';

  const dailyRiskStatus: PlanHealthChecklistStatus =
    !isViable || active.ddRiskPctPerDay > 15 + 1e-9 ? 'heavy' : 'ok';

  const contractsStatus: PlanHealthChecklistStatus = flags.isHeavyContracts
    ? 'heavy'
    : flags.isAboveIdealRange
      ? 'attention'
      : 'ok';
  const contractsDetail = flags.isHeavyContracts
    ? `${active.contracts} ct (${flags.compactContractsPct} da mesa · mão pesada acima de 2× o ideal)`
    : flags.isAboveIdeal50
      ? `${active.contracts} ct (+${flags.contractsOverIdealPct}% acima do teto ideal de ${flags.idealMaxContracts} ct · ${flags.compactContractsPct} da mesa)`
      : flags.isAboveIdealRange
        ? `${active.contracts} ct (+${flags.contractsOverIdealPct}% acima da faixa ideal ${flags.idealRangeLabel} · ${flags.compactContractsPct} da mesa)`
        : `${active.contracts} ct (${flags.compactContractsPct} da mesa · faixa ideal ${flags.idealRangeLabel})`;

  const opsStatus: PlanHealthChecklistStatus = flags.isExcessiveOps
    ? 'heavy'
    : flags.isSingleOp || flags.isHighOpsAttention
      ? 'attention'
      : 'ok';
  const opsDetail = flags.isExcessiveOps
    ? `${active.opsPerDay} operações/dia — acima de 6 op/d (risco de overtrading e excesso de taxas)`
    : flags.isSingleOp
      ? '1 operação/dia — tiro único concentra toda a meta e o stop em uma entrada'
      : flags.isHighOpsAttention
        ? `${active.opsPerDay} operações/dia — exige atenção redobrada (equilibrado: 2 a 4 op/d)`
        : `${active.opsPerDay} operações/dia (faixa equilibrada: 2 a 4 op/d)`;

  const targetStatus: PlanHealthChecklistStatus =
    !isViable || flags.isTargetHeavyNoPartial || flags.isDayPtsHeavy
      ? 'heavy'
      : flags.isTargetLongAttention || flags.isDayPtsAttention
        ? 'attention'
        : 'ok';
  const targetSuffix = flags.isTargetHeavyNoPartial
    ? ' · alvo longo sem parcial'
    : flags.isTargetAtOrAboveHeavy && flags.hasActivePartial
      ? ' · exige parcial disciplinada'
      : flags.isTargetLongAttention
        ? ' · já pagou o payoff'
        : '';
  const targetDetail = !isViable
    ? 'Ajuste assertividade/payoff para calcular alvo e meta de pontos'
    : `Alvo +${fmtPtsLabel(active.ptsPerOpTarget, effectiveAsset)}/op (até +${fmtPtsLabel(ptsRange.targetAttention, effectiveAsset)}) · ${fmtPtsLabel(active.ptsPerDayTarget, effectiveAsset)}/dia (até ${fmtPtsLabel(ptsRange.dayAttention, effectiveAsset)})${targetSuffix}`;

  const stopStatus: PlanHealthChecklistStatus =
    !isViable || flags.feesExceedStop || flags.isStopTooShort
      ? 'heavy'
      : flags.isStopBelowIdeal
        ? 'attention'
        : 'ok';
  const stopDetail = !isViable
    ? 'Aguardando expectativa matemática positiva'
    : flags.feesExceedStop
      ? `Taxas diárias (${fmtBrlLabel(active.dailyCostRt)}) superam o stop líquido (${fmtBrlLabel(active.dailyStop)})`
      : `Stop -${fmtPtsLabel(active.ptsPerOpStop, effectiveAsset)}/op (saudável ≥ -${fmtPtsLabel(ptsRange.minIdeal, effectiveAsset)}; ≤ -${fmtPtsLabel(ptsRange.minHeavy, effectiveAsset)} sofre ruído)`;

  const feesStatus: PlanHealthChecklistStatus = flags.isHeavyFees
    ? 'heavy'
    : flags.isAttentionFees
      ? 'attention'
      : 'ok';
  const feesDetail = `${fmtBrlLabel(active.totalPeriodCost)} no período (${fmtPctLabel(flags.feePctOfTarget, 1)} da meta · saudável ≤ 25%)`;

  const firmStructureStatus: PlanHealthChecklistStatus =
    plan.ddType === 'Trailing Intradiário' || !active.withinFirmDailyStop
      ? 'heavy'
      : plan.ddType === 'A Confirmar'
        ? 'attention'
        : 'ok';
  const dailyStopPart =
    !active.withinFirmDailyStop && plan.dailyStop
      ? `estoura stop diário da mesa (${fmtBrlLabel(active.dailyStop)} vs ${fmtBrlLabel(plan.dailyStop)})`
      : plan.dailyStop
        ? `stop diário ${fmtBrlLabel(active.dailyStop)} dentro do limite (${fmtBrlLabel(plan.dailyStop)})`
        : 'sem stop diário restritivo informado';
  const firmStructureDetail = `${plan.ddType} · ${dailyStopPart}`;

  return [
    {
      id: 'expectancy',
      label: 'Expectativa matemática positiva',
      status: expectancyStatus,
      detail: `Acerto ${fmtPctLabel(profile.winRatePct, 0)} vs equilíbrio ${fmtPctLabel(metrics.breakevenWinRatePct, 1)} (payoff ${profile.payoff.toFixed(2).replace('.', ',')}:1)`,
    },
    {
      id: 'daily_risk',
      label: 'Risco diário e fôlego no drawdown',
      status: dailyRiskStatus,
      detail: !isViable
        ? 'Inviável com expectativa negativa ou zero'
        : `${fmtPctLabel(active.ddRiskPctPerDay, 1)} do DD/dia (saudável ≤ 15%) · fôlego de ${active.folegoDays.toFixed(1).replace('.', ',')} dias de stop`,
    },
    {
      id: 'contracts',
      label: 'Mão calibrada ao plano (contratos)',
      status: contractsStatus,
      detail: contractsDetail,
    },
    {
      id: 'ops_per_day',
      label: 'Frequência operacional (ops/dia)',
      status: opsStatus,
      detail: opsDetail,
    },
    {
      id: 'target_and_daily_pts',
      label: 'Alvo por operação e meta diária de pontos',
      status: targetStatus,
      detail: targetDetail,
    },
    {
      id: 'stop_per_op',
      label: 'Stop por operação (sem ruído)',
      status: stopStatus,
      detail: stopDetail,
    },
    {
      id: 'fees',
      label: 'Custos operacionais (taxas no período)',
      status: feesStatus,
      detail: feesDetail,
    },
    {
      id: 'firm_structure',
      label: 'Regras da mesa (drawdown e stop diário)',
      status: firmStructureStatus,
      detail: firmStructureDetail,
    },
  ];
}

/**
 * Builds actionable alerts for the Parâmetros panel using the exact same
 * evaluateSetupRiskFlags thresholds as Cenários and Checklist de saúde.
 */
export function buildScenarioAlerts(
  metrics: PlanMetrics,
  profile: TraderProfile,
): ScenarioAlertItem[] {
  const isViable = metrics.isViable && profile.winRatePct > metrics.breakevenWinRatePct;
  if (!isViable) return [];

  const { plan, activeSetup: active, effectiveAsset } = metrics;
  const flags = evaluateSetupRiskFlags({
    plan,
    contracts: active.contracts,
    opsPerDay: active.opsPerDay,
    ptsPerDayTarget: active.ptsPerDayTarget,
    ptsPerOpTarget: active.ptsPerOpTarget,
    ptsPerOpStop: active.ptsPerOpStop,
    dailyStop: active.dailyStop,
    dailyCostRt: active.dailyCostRt,
    totalPeriodCost: active.totalPeriodCost,
    asset: effectiveAsset,
    partialEnabled: Boolean(profile.partialEnabled),
  });
  const { ptsRange } = flags;
  const alerts: ScenarioAlertItem[] = [];

  if (!active.withinFirmDailyStop && plan.dailyStop) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `O stop diário necessário (${fmtBrlLabel(active.dailyStop)}) ultrapassa o stop diário da mesa (${fmtBrlLabel(plan.dailyStop)}) — aumente o prazo ou melhore acerto/payoff.`,
    });
  }

  if (active.ddRiskPctPerDay > 15 + 1e-9) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Risco diário de ${fmtPctLabel(active.ddRiskPctPerDay, 1)} do drawdown ultrapassa o teto saudável de 15%/dia (fôlego de apenas ${active.folegoDays.toFixed(1).replace('.', ',')} dias de stop).`,
    });
  }

  if (flags.isExcessiveOps) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `${active.opsPerDay} operações/dia ultrapassa o limite de atenção (até 6 op/d), elevando o risco de overtrading e os custos.`,
    });
  } else if (flags.isSingleOp) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: 'Buscar a meta do dia em 1 única operação é possível, mas concentra todo o ganho e o stop diário em uma única entrada.',
    });
  } else if (flags.isHighOpsAttention) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Operar ${active.opsPerDay}x por dia aumenta exposição, cansaço e taxas — até 6 operações/dia demanda atenção redobrada.`,
    });
  }

  if (flags.isTargetHeavyNoPartial) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Alvo de +${fmtPtsLabel(active.ptsPerOpTarget, effectiveAsset)} por operação sem parcial é perigoso (≥ ${fmtPtsLabel(ptsRange.targetHeavyNoPartial, effectiveAsset)}) — ative a saída parcial ou aumente a mão/operações para não devolver movimento longo.`,
    });
  } else if (flags.isTargetAtOrAboveHeavy) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Alvo de +${fmtPtsLabel(active.ptsPerOpTarget, effectiveAsset)} por operação é longo (≥ ${fmtPtsLabel(ptsRange.targetHeavyNoPartial, effectiveAsset)}) — depende da execução disciplinada da parcial para proteger o resultado.`,
    });
  } else if (flags.isTargetLongAttention) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Alvo de +${fmtPtsLabel(active.ptsPerOpTarget, effectiveAsset)} por operação demanda atenção (acima de ${fmtPtsLabel(ptsRange.targetAttention, effectiveAsset)} e abaixo de ${fmtPtsLabel(ptsRange.targetHeavyNoPartial, effectiveAsset)}) — o trade já pagou o payoff antes do alvo final.`,
    });
  }

  if (flags.isDayPtsHeavy) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Meta de ${fmtPtsLabel(active.ptsPerDayTarget, effectiveAsset)} brutos no dia com ${active.contracts} ${active.contracts === 1 ? 'contrato' : 'contratos'} ultrapassa ${fmtPtsLabel(ptsRange.dayHeavy, effectiveAsset)}/dia — aproxima-se da amplitude inteira de muitos pregões.`,
    });
  } else if (flags.isDayPtsAttention) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Buscar ${fmtPtsLabel(active.ptsPerDayTarget, effectiveAsset)} brutos no dia já é exigente (acima de ${fmtPtsLabel(ptsRange.dayAttention, effectiveAsset)}/dia) — considere aumentar um pouco a mão para reduzir a pontuação diária necessária.`,
    });
  }

  if (flags.isStopTooShort) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Stop de -${fmtPtsLabel(active.ptsPerOpStop, effectiveAsset)} por operação está curto demais (mínimo saudável: ${fmtPtsLabel(ptsRange.minHeavy, effectiveAsset)}) — risco alto de violinada/ruído e slippage.`,
    });
  } else if (flags.isStopBelowIdeal) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Stop de -${fmtPtsLabel(active.ptsPerOpStop, effectiveAsset)} está apertado (ideal a partir de ${fmtPtsLabel(ptsRange.minIdeal, effectiveAsset)}).`,
    });
  }

  if (flags.isHeavyContracts) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Mão pesada: ${active.contracts} contratos (+${flags.contractsOverIdealPct}% acima do teto ideal de ${flags.idealMaxContracts} ct · ${flags.compactContractsPct} da mesa).`,
    });
  } else if (flags.isAboveIdeal50) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Trabalhar com ${active.contracts} contratos (+${flags.contractsOverIdealPct}% acima da faixa ideal ${flags.idealRangeLabel}) demanda atenção — 50% ou mais acima da mão ideal eleva o risco operacional.`,
    });
  } else if (flags.isAboveIdealRange) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Trabalhar com ${active.contracts} contratos (+${flags.contractsOverIdealPct}% acima da faixa ideal ${flags.idealRangeLabel}) demanda atenção no gerenciamento de risco.`,
    });
  }

  if (flags.isHeavyFees) {
    alerts.push({
      level: 'red',
      title: 'Pesado',
      body: `Taxas estimadas (${fmtBrlLabel(active.totalPeriodCost)}) consomem ${Math.round(flags.feePctOfTarget)}% da meta do plano.`,
    });
  } else if (flags.isAttentionFees) {
    alerts.push({
      level: 'amber',
      title: 'Atenção',
      body: `Taxas estimadas (${fmtBrlLabel(active.totalPeriodCost)}) consomem ${Math.round(flags.feePctOfTarget)}% da meta do plano.`,
    });
  }

  return alerts;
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
    (p) =>
      p &&
      typeof p.id === 'string' &&
      Number.isFinite(p.target) &&
      p.target > 0 &&
      Number.isFinite(p.drawdown) &&
      p.drawdown > 0,
  );

  const metricsList = validPlans.map((plan) =>
    evaluatePlan(plan, profile, referenceDateIso, calendarForEval),
  );

  const leverageRange = computeRecommendedLeverageRange(profile);
  const preferredDefaultPlanId = hasCompletedMesaIdeal(profile) ? null : DEFAULT_FALLBACK_PLAN_ID;
  const idealPlusClosest = selectIdealAndClosestByFee(
    metricsList,
    leverageRange,
    2,
    preferredDefaultPlanId,
  );
  const recommendedPlanId = idealPlusClosest.ideal?.plan.id ?? metricsList[0]?.plan.id ?? '';
  const selectedMetrics =
    (selectedPlanId ? metricsList.find((m) => m.plan.id === selectedPlanId) : undefined) ??
    metricsList.find((m) => m.plan.id === recommendedPlanId) ??
    null;
  const effectivePlanId = selectedMetrics?.plan.id ?? '';

  const selectedRiskDetail: RiskDetailPayload | null = selectedMetrics
    ? {
        planId: selectedMetrics.plan.id,
        mgmt: buildOperationalManagementPlan(selectedMetrics, profile),
        scenarios: buildScenarioMatrix(selectedMetrics, Boolean(profile.partialEnabled)),
        breachScenario: computeSingleStopBreachScenario(selectedMetrics),
        checklist: buildPlanHealthChecklist(selectedMetrics, profile),
        alerts: buildScenarioAlerts(selectedMetrics, profile),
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
