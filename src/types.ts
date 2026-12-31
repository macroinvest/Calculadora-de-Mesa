export type AssetCode = 'WDO' | 'WIN' | 'CUSTOM';
export type UserRole = 'admin' | 'especial' | 'geral';
export type TabKey = 'comparador' | 'mesas' | 'gestao' | 'regulamentos' | 'catalogo' | 'usuarios';

export interface UserAccountProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccessGrantRecord {
  grantId: string;
  email: string;
  role: UserRole;
  note?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DrawdownType =
  | 'Estático'
  | 'EOD (Fim do Dia)'
  | 'Trailing Intradiário'
  | 'A Confirmar';

export type Verdict = 'Vale a Pena' | 'Avaliar' | 'Arriscado';
export type TraderStage = 'estudo' | 'consistente' | 'profissional';
export type PlanFormat = 'sem_prazo' | 'direto_remunerado' | 'prazo_fixo' | 'avaliacao';

export interface PropPlan {
  id: string;
  firm: string;
  name: string;
  category?: string;
  asset: AssetCode;
  pointValue?: number;
  fee: number | null;
  feeFull?: number | null;
  coupon?: string;
  discountLabel?: string;
  promoExpiresAt?: string;
  activationFee?: number | null;
  cashback?: number | null;
  target: number;
  drawdown: number;
  ddBase?: number;
  ddBonus?: number;
  ddType: DrawdownType;
  dailyStop?: number | null;
  maxContracts: number;
  minDays?: number | null;
  maxDays?: number | null;
  businessDaysPlan?: number;
  holidays?: number;
  consistencyRule?: string;
  newsRule?: string;
  overnightRule?: string;
  closeTime?: string;
  payoutPct: number;
  payoutNote?: string;
  payoutDays?: string;
  sourceUrl?: string;
  rulesUrl?: string;
  reviewedAt: string;
  notes?: string;
  redFlags?: string[];
  isEstimate?: boolean;
}

export interface TraderProfile {
  winRatePct: number;
  payoff: number;
  businessDays: number;
  holidays: number;
  approvalDays: number;
  startDate: string | null;
  asset: AssetCode;
  customPointValue: number;
  costPerContractWdo: number;
  costPerContractWin: number;
  costPerContractCustom: number;
  preferredContracts: number | null;
  preferredOpsPerDay: number | null;
  currentContracts: number | null;
  desiredContracts: number | null;
  monthlyIncomeGoal: number | null;
  onlySimilarPlans: boolean;
  currentCapital: number | null;
  traderStage: TraderStage;
  partialEnabled: boolean;
  partialPct: number;
  partialTargetPts: number | null;
  moveStopToBreakeven: boolean;
  completedMesaIdeal?: boolean;
}

export interface CatalogFile {
  schemaVersion: number;
  updatedAt: string;
  sourceNote?: string;
  plans: PropPlan[];
}

export interface HealthySetup {
  contracts: number;
  opsPerDay: number;
  dailyTarget: number;
  dailyStop: number;
  ptsPerDayTarget: number;
  ptsPerOpTarget: number;
  ptsPerOpStop: number;
  dailyCostRt: number;
  totalPeriodCost: number;
  ddRiskPctPerDay: number;
  folegoDays: number;
  withinFirmDailyStop: boolean;
  isRealisticPts: boolean;
  isLowContracts: boolean;
  isLowOps: boolean;
  healthLabel: 'Sadio' | 'Atenção' | 'Pesado';
  scenarioLabel: 'Sadio' | 'Atenção' | 'Pesado';
  scenarioReason: string;
}

export interface PartialExitPlan {
  available: boolean;
  enabled: boolean;
  totalContracts: number;
  partialContracts: number;
  runnerContracts: number;
  partialPts: number;
  runnerPtsNeeded: number;
  weightedAvgWinPts: number;
  stopPts: number;
  partialCash: number;
  runnerCash: number;
  fullWinCash: number;
  breakevenCash: number;
  fullStopCash: number;
  effectivePayoffWithPartial: number;
}

export type PlanFitLabel =
  | 'Ideal'
  | 'Compatível'
  | 'Abaixo do porte'
  | 'Acima do porte'
  | 'Salto excessivo';

export interface PlanFit {
  label: PlanFitLabel;
  isSimilar: boolean;
  projectedMonthlyNet: number;
  reason: string;
  capitalRatio: number | null;
}

export interface PlanMetrics {
  plan: PropPlan;
  effectiveAsset: AssetCode;
  pointValue: number;
  costPerContractRt: number;
  totalBusinessDays: number;
  bufferBusinessDays: number;
  effectiveDays: number;
  daysGain: number;
  daysLoss: number;
  breakevenWinRatePct: number;
  isViable: boolean;
  exactDailyTarget: number;
  exactDailyStop: number;
  expectancyPerDay: number;
  netTargetAfterCosts: number;
  grossTargetNeeded: number;
  targetToDdRatio: number;
  activationFee: number;
  totalFee: number | null;
  costPer1kDd: number | null;
  leverageMultiple: number | null;
  planFormat: PlanFormat;
  planFormatLabel: string;
  daysToRecoverFee: number | null;
  setup: HealthySetup;
  activeSetup: HealthySetup;
  mesaLabScore: number;
  verdict: Verdict;
  verdictReasons: string[];
  fit: PlanFit;
  partialExit: PartialExitPlan;
  reviewAgeDays: number;
  isReviewStale: boolean;
  isPromoExpired: boolean;
  discountPct: number | null;
}

export interface ProjectionPoint {
  day: number;
  base: number;
  optimistic: number;
  conservative: number;
  target: number;
  ddFloor: number;
}

export interface ExtractedPlanDraft {
  firm: string;
  name: string;
  category?: string;
  asset?: AssetCode;
  fee?: number | null;
  feeFull?: number | null;
  coupon?: string;
  discountLabel?: string;
  promoExpiresAt?: string;
  activationFee?: number | null;
  cashback?: number | null;
  target: number;
  drawdown: number;
  ddType?: DrawdownType;
  dailyStop?: number | null;
  maxContracts?: number;
  minDays?: number | null;
  maxDays?: number | null;
  consistencyRule?: string;
  newsRule?: string;
  overnightRule?: string;
  closeTime?: string;
  payoutPct?: number;
  payoutNote?: string;
  payoutDays?: string;
  sourceUrl?: string;
  rulesUrl?: string;
  notes?: string;
  redFlags?: string[];
  isExistingMatch?: boolean;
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

export interface DynamicContractOption {
  contracts: number;
  pctOfMax: number;
  isIdeal: boolean;
}

export interface DynamicOpsOption {
  ops: number;
  isIdeal: boolean;
}

export interface ProfileIncoherence {
  kind: 'too_many_contracts' | 'income_too_high';
  message: string;
  suggestedIncome: number;
  suggestedContracts: number;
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

export interface FullHandScenario {
  available: boolean;
  contracts: number;
  opsPerDay: number;
  dailyCostRt: number;
  costPerOpRt: number;
  dailyGainGross: number;
  dailyLossGross: number;
  feesExceedStop: boolean;
  cashPerOpTargetNet: number;
  cashPerOpTargetGross: number;
  cashPerOpStopNet: number;
  cashPerOpStopGross: number;
  ptsPerOpTarget: number;
  ptsPerOpStop: number;
  ddRiskPctPerDay: number;
  folegoDays: number;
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
  partialEnabled: boolean;
  noPartial: FullHandScenario;
  withPartial: PartialFullHandScenario;
}

export interface SingleStopBreachScenario {
  contracts: number;
  opsPerDay: 1;
  stopPts: number;
  stopPtsNoFees: number;
  costOneOp: number;
  totalLoss: number;
  ddPct: number;
}

export type PlanHealthChecklistStatus = 'ok' | 'attention' | 'heavy';

export interface PlanHealthChecklistItem {
  id:
    | 'expectancy'
    | 'daily_risk'
    | 'contracts'
    | 'ops_per_day'
    | 'target_and_daily_pts'
    | 'stop_per_op'
    | 'fees'
    | 'firm_structure';
  label: string;
  status: PlanHealthChecklistStatus;
  detail: string;
}

export interface ScenarioAlertItem {
  level: 'amber' | 'red';
  title: 'Atenção' | 'Pesado';
  body: string;
}

export interface RiskDetailPayload {
  planId: string;
  mgmt: OperationalManagementPlan;
  scenarios: HealthySetup[];
  breachScenario?: SingleStopBreachScenario | null;
  checklist: PlanHealthChecklistItem[];
  alerts: ScenarioAlertItem[];
  curve: ProjectionPoint[];
  contractOptions: DynamicContractOption[];
  opsOptions: DynamicOpsOption[];
  minPayoffForWinRate: number;
  ptsRange: {
    minHeavy: number;
    minIdeal: number;
    ideal: number;
    max: number;
    dayAttention: number;
    dayHeavy: number;
    targetAttention: number;
    targetHeavyNoPartial: number;
  };
}

export interface CalculateResponse {
  calendarSummary: ApprovalCalendarSummary;
  metricsList: PlanMetrics[];
  recommendedPlanId: string;
  selectedPlanId: string;
  leverageRange: LeverageRangeRecommendation;
  idealPlusClosest: IdealPlusClosestResult;
  profileIncoherence: ProfileIncoherence | null;
  selectedRiskDetail: RiskDetailPayload | null;
}

export interface SavedFirmSource {
  firm: string;
  plansUrl: string;
  rulesUrl: string;
  lastCrawledAt?: string;
}

export interface ResearchedFirmSummary extends SavedFirmSource {
  planCount: number;
  lastUpdatedAt?: string;
}

export interface DailyFirmSyncResult {
  firm: string;
  ok: boolean;
  plansFound: number;
  added: number;
  updated: number;
  message: string;
  checkedAt: string;
}

export interface DailySyncStatus {
  enabled: boolean;
  aiConfigured: boolean;
  intervalHours: number;
  running: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  firmsTotal: number;
  firmsUpdated: number;
  plansUpdated: number;
  lastMessage: string;
  firmResults: DailyFirmSyncResult[];
}

export interface CatalogApiResponse extends CatalogFile {
  dailySync: DailySyncStatus;
  firmSources: ResearchedFirmSummary[];
}

export type CrossFirmPriceBasis = 'current' | 'full';
export type CrossFirmSortKey =
  | 'score'
  | 'price_asc'
  | 'leverage_desc'
  | 'target_asc'
  | 'target_desc'
  | 'target_dd_asc'
  | 'payout_desc'
  | 'folego_desc';

export interface CrossFirmCompareFilters {
  minTarget: number | null;
  maxTarget: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  minLeverage: number | null;
  priceBasis: CrossFirmPriceBasis;
  onlyPromo: boolean;
  firms: string[];
  format: 'all' | PlanFormat;
  sortBy: CrossFirmSortKey;
  search: string;
}

export interface CrossFirmPlanItem {
  metrics: PlanMetrics;
  effectivePrice: number | null;
  fullPrice: number | null;
  activationFee: number;
  hasPromo: boolean;
  savingsAmount: number | null;
  savingsPct: number | null;
  effectiveLeverage: number | null;
}

export interface CrossFirmFirmStat {
  firm: string;
  totalCount: number;
  matchedCount: number;
  promoCount: number;
}

export interface CrossFirmSummary {
  firmsRepresented: number;
  totalFirms: number;
  matchedCount: number;
  totalCatalogPlans: number;
  promoCount: number;
  minEffectivePrice: number | null;
  maxEffectivePrice: number | null;
  minTarget: number | null;
  maxTarget: number | null;
  bestValuePlanId: string | null;
  lowestPricePlanId: string | null;
  highestLeveragePlanId: string | null;
}

export interface CrossFirmCompareResponse {
  filters: CrossFirmCompareFilters;
  availableFirms: CrossFirmFirmStat[];
  matchedPlans: CrossFirmPlanItem[];
  bestByFirm: CrossFirmPlanItem[];
  summary: CrossFirmSummary;
}

