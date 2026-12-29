export type AssetCode = 'WDO' | 'WIN' | 'CUSTOM';

export type UserRole = 'admin' | 'especial' | 'geral';

export type TabKey = 'comparador' | 'gestao' | 'regulamentos' | 'catalogo' | 'usuarios';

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

export interface AppConfigRecord {
  configId: 'global';
  onlyLvlActive: boolean;
  updatedByUid: string;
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
  category?: string; // ex.: "Sem Prazo", "Direto", "Margem Turbinada", "60 dias"
  asset: AssetCode;
  pointValue?: number; // overrides WDO=10 / WIN=0.20 if CUSTOM
  fee: number | null; // current promo/final fee (null = N/I)
  feeFull?: number | null; // original full price before discount
  coupon?: string;
  discountLabel?: string;
  promoExpiresAt?: string; // YYYY-MM-DD
  activationFee?: number | null;
  cashback?: number | null;
  target: number; // evaluation profit target in R$
  drawdown: number; // total max drawdown in R$
  ddBase?: number; // optional base DD before margin boost (e.g. Euroinvest 8k+4k)
  ddBonus?: number; // optional bonus DD (margin boost)
  ddType: DrawdownType;
  dailyStop?: number | null; // firm daily loss limit in R$
  maxContracts: number;
  minDays?: number | null;
  maxDays?: number | null; // null = sem prazo
  businessDaysPlan?: number; // default planning window (ex: 22)
  holidays?: number;
  consistencyRule?: string;
  newsRule?: string;
  overnightRule?: string;
  closeTime?: string;
  payoutPct: number; // 0..100
  payoutNote?: string;
  payoutDays?: string;
  sourceUrl?: string;
  rulesUrl?: string;
  reviewedAt: string; // YYYY-MM-DD
  notes?: string;
  redFlags?: string[];
  isSpreadsheetRef?: boolean; // marks LVL Grow original spreadsheet audit target
  isEstimate?: boolean; // true when regulation detail needs confirmation
}

export type EntryStyle = 'entrada_seca' | 'distribui_lotes';

export interface TraderProfile {
  winRatePct: number; // e.g., 70
  payoff: number; // e.g., 1.5 (Gain : 1 Risk)
  businessDays: number; // e.g., 22 (synced automatically when startDate is set)
  holidays: number; // e.g., 0
  approvalDays: number; // Prazo para aprovação em dias corridos (ex.: 30)
  startDate: string | null; // YYYY-MM-DD — calcula dias úteis B3 automaticamente
  asset: AssetCode;
  customPointValue: number; // used when asset === 'CUSTOM'
  costPerContractWdo: number; // round-trip R$ per contract
  costPerContractWin: number; // round-trip R$ per contract
  costPerContractCustom: number;
  preferredContracts: number | null; // null = auto healthy
  preferredOpsPerDay: number | null; // null = auto healthy
  // Similarity filter ("planos similares")
  currentContracts: number | null; // "Com quantos contratos você opera hoje?"
  desiredContracts: number | null; // "Com quantos contratos gostaria de operar?"
  monthlyIncomeGoal: number | null; // "Qual rendimento mensal gostaria de fazer? (R$)"
  onlySimilarPlans: boolean;
  // Financial leverage & trader maturity
  currentCapital: number | null; // Margin/capital currently traded (R$); ideal leverage = 3x
  traderStage: TraderStage; // 'estudo' | 'consistente' | 'profissional'
  // Entry & partial-exit strategy ("entrada seca vs distribui lotes" + "com/sem parcial")
  entryStyle: EntryStyle;
  entryLotsCount: number; // number of price-level entries when entryStyle === 'distribui_lotes'
  entryLevelStepPts: number | null; // price spacing in points between levels (null = asset default: 1pt WDO / 50pts WIN)
  partialEnabled: boolean;
  partialPct: number; // % of position closed at first target (e.g., 50)
  partialTargetPts: number | null; // null = auto default (3 pts WDO / 150 pts WIN)
  moveStopToBreakeven: boolean;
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
  ddRiskPctPerDay: number; // dailyStop / drawdown * 100
  folegoDays: number; // drawdown / dailyStop
  withinFirmDailyStop: boolean;
  isRealisticPts: boolean;
  isLowContracts: boolean;
  isLowOps: boolean;
  healthLabel: 'Sadio' | 'Atenção' | 'Pesado';
}

export interface PartialExitPlan {
  available: boolean; // requires >= 2 contracts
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
  fullWinCash: number; // gross win before costs if runner hits target
  breakevenCash: number; // result if stopped at entry after partial
  fullStopCash: number; // loss if stopped before partial
  effectivePayoffWithPartial: number; // fullWin / fullStop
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
  projectedMonthlyNet: number; // base monthly net after payout split
  reason: string;
  capitalRatio: number | null; // plan.drawdown / currentCapital
}

export interface SpreadsheetAudit {
  exactDailyTarget: number;
  exactDailyStop: number;
  exactCheckTotal: number;
  legacyDailyTarget: number;
  legacyDailyStop: number;
  legacyProjectedTotal: number;
  legacyDiffAmount: number;
  legacyDiffPct: number;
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
  targetToDdRatio: number; // target / drawdown
  costPer1kDd: number | null; // fee / (drawdown/1000)
  leverageMultiple: number | null; // drawdown / fee (how many R$ of margin per R$ 1 paid)
  planFormat: PlanFormat;
  planFormatLabel: string;
  daysToRecoverFee: number | null; // after approval & payout split
  setup: HealthySetup;
  activeSetup: HealthySetup; // using preferred overrides when provided
  mesaLabScore: number; // 0..100 objective decision index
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
}
