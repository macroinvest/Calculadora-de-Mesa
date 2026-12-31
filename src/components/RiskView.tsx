import { memo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ApprovalCalendarSummary,
  AssetCode,
  PlanMetrics,
  RiskDetailPayload,
  TraderProfile,
} from '../types';
import {
  formatBRL,
  formatDateBR,
  formatNumber,
  formatPct,
  formatPts,
  getTodayLocalIso,
} from '../lib/format';
import {
  classifyPlanModality,
  DEFAULT_SEM_PRAZO_DAYS,
  DEFAULT_SIMULADOR_REMUNERADO_DAYS,
  getDefaultApprovalDaysForPlan,
} from '../lib/payout';
import { ProjectionChart } from './ProjectionChart';
import { NumericInput } from './NumericInput';

type HelpTopic = 'winRate' | 'payoff' | 'approvalDays';

type ScenarioHelpTopic =
  | 'config'
  | 'ptsDay'
  | 'ptsOpGain'
  | 'ptsOpStop'
  | 'periodCost'
  | 'ddPctDay'
  | 'classification'
  | 'justification';

const HELP_COPY: Record<HelpTopic, { title: string; body: string }> = {
  winRate: {
    title: 'Assertividade (%)',
    body: 'Proporção de trades vencedores (ex.: 7 de 10 = 70%). Sempre trabalha junto com o payoff.',
  },
  payoff: {
    title: 'Payoff médio / op',
    body: 'Relação ganho médio ÷ perda média por operação (ex.: 1:1 = ganha 1 p/ cada 1 perdido; 2:1 = ganha o dobro).',
  },
  approvalDays: {
    title: 'Prazo p/ aprovação',
    body: 'Padrão do plano: prazo do regulamento (ex.: 30/60d), 45d em Simulador Remunerado ou 75d em Sem Prazo. Mais prazo = menor meta e risco diário.',
  },
};

interface RiskViewProps {
  metricsList: PlanMetrics[];
  selectedPlanId: string;
  recommendedPlanId: string;
  calendarSummary: ApprovalCalendarSummary | null;
  riskDetail: RiskDetailPayload | null;
  onSelectPlan: (id: string) => void;
  profile: TraderProfile;
  onUpdateProfile: (patch: Partial<TraderProfile>) => void;
  canSeeComparator?: boolean;
}

function formatShortDayMonth(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function formatCompactPct(pct: number): string {
  return pct < 10 ? formatPct(pct, 1) : formatPct(pct, 0);
}

const SCENARIO_ROW_STYLES = {
  Sadio: {
    gradientBg:
      'bg-gradient-to-r from-emerald-50/40 via-emerald-50/75 to-emerald-100/90 dark:from-emerald-950/20 dark:via-emerald-950/35 dark:to-emerald-900/45 hover:from-emerald-50/70 hover:to-emerald-100 dark:hover:from-emerald-950/35 dark:hover:to-emerald-900/60',
    labelColor: 'text-emerald-800 dark:text-emerald-300',
    reasonColor: 'text-emerald-900/80 dark:text-emerald-200/85',
  },
  Pesado: {
    gradientBg:
      'bg-gradient-to-r from-red-50/40 via-red-50/75 to-red-100/90 dark:from-red-950/20 dark:via-red-950/35 dark:to-red-900/45 hover:from-red-50/70 hover:to-red-100 dark:hover:from-red-950/35 dark:hover:to-red-900/60',
    labelColor: 'text-red-800 dark:text-red-300',
    reasonColor: 'text-red-900/85 dark:text-red-200/85',
  },
  Atenção: {
    gradientBg:
      'bg-gradient-to-r from-amber-50/40 via-amber-50/75 to-amber-100/90 dark:from-amber-950/20 dark:via-amber-950/35 dark:to-amber-900/45 hover:from-amber-50/70 hover:to-amber-100 dark:hover:from-amber-950/35 dark:hover:to-amber-900/60',
    labelColor: 'text-amber-800 dark:text-amber-300',
    reasonColor: 'text-amber-900/85 dark:text-amber-200/85',
  },
} as const;

export const RiskView = memo(function RiskView({
  metricsList,
  selectedPlanId,
  recommendedPlanId,
  calendarSummary: serverCalendar,
  riskDetail,
  onSelectPlan,
  profile,
  onUpdateProfile,
  canSeeComparator = true,
}: RiskViewProps) {
  const recommendedMetrics =
    metricsList.find((m) => m.plan.id === recommendedPlanId) ?? metricsList[0] ?? null;

  const metrics =
    metricsList.find((m) => m.plan.id === selectedPlanId) ?? recommendedMetrics ?? null;

  const isRecommendedPlan = Boolean(
    metrics && recommendedMetrics && metrics.plan.id === recommendedMetrics.plan.id,
  );

  const hasPassedMesaIdeal = Boolean(
    profile.completedMesaIdeal ||
      (profile.currentCapital !== null && profile.currentCapital > 0) ||
      (profile.currentContracts !== null && profile.currentContracts > 0) ||
      (profile.desiredContracts !== null && profile.desiredContracts > 0) ||
      (profile.monthlyIncomeGoal !== null && profile.monthlyIncomeGoal > 0),
  );

  const [openHelp, setOpenHelp] = useState<HelpTopic | null>(null);
  const toggleHelp = (topic: HelpTopic) => setOpenHelp((prev) => (prev === topic ? null : topic));

  const [openScenarioHelp, setOpenScenarioHelp] = useState<ScenarioHelpTopic | null>(null);
  const toggleScenarioHelp = (topic: ScenarioHelpTopic) =>
    setOpenScenarioHelp((prev) => (prev === topic ? null : topic));

  const todayIso = getTodayLocalIso();
  const effectiveStartDate = profile.startDate || todayIso;
  const effectiveApprovalDays = Math.max(1, Math.min(365, Math.round(profile.approvalDays || 60)));

  const calendarSummary: ApprovalCalendarSummary = serverCalendar ?? {
    startDate: effectiveStartDate,
    endDate: effectiveStartDate,
    calendarDays: effectiveApprovalDays,
    weekdaysTotal: metrics?.totalBusinessDays ?? 22,
    businessDays: metrics?.totalBusinessDays ?? 22,
    holidays: [],
  };

  if (!metrics || !riskDetail) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
        Nenhum plano cadastrado. Importe ou adicione uma mesa para calcular a gestão.
      </div>
    );
  }

  const {
    mgmt,
    scenarios,
    breachScenario,
    checklist,
    alerts: scenarioAlerts,
    curve,
    contractOptions,
    opsOptions,
    minPayoffForWinRate,
    ptsRange,
  } = riskDetail;
  const ideal = metrics.setup;
  const active = metrics.activeSetup;
  const maxC = metrics.plan.maxContracts || 1;
  const activeContractsPct = (active.contracts / maxC) * 100;
  const isCustomContracts = active.contracts !== ideal.contracts;
  const isCustomOps = mgmt.opsPerDay !== ideal.opsPerDay;
  const costKey =
    profile.asset === 'WDO'
      ? 'costPerContractWdo'
      : profile.asset === 'WIN'
        ? 'costPerContractWin'
        : 'costPerContractCustom';

  const stage1 = metrics.plan.target;
  const stage2 = metrics.plan.target * 0.3;
  const stage3 = metrics.plan.target * 0.4;

  const isNegativeExpectancy =
    !metrics.isViable || profile.winRatePct <= metrics.breakevenWinRatePct;
  const costPerOpRt = mgmt.noPartial.costPerOpRt;
  const scenarioTier = active.scenarioLabel ?? active.healthLabel;
  const scenarioLimitRow =
    scenarios.find((s) => s.contracts === maxC) ?? scenarios[scenarios.length - 1] ?? active;

  const scenarioHelpCopy: Record<ScenarioHelpTopic, { label: string; title: string; body: string }> = {
    config: {
      label: 'Configuração',
      title: 'Configuração (ct · op/d)',
      body: `Contratos por operação, trades/dia, % do limite (${maxC} ct) e giro diário (ct × op/d).`,
    },
    ptsDay: {
      label: 'Pts / dia',
      title: 'Pts / dia',
      body: `(Meta líq./dia + Taxas/dia) ÷ (Ct × ${formatBRL(metrics.pointValue)}/pt). No ${metrics.effectiveAsset}: > ${formatPts(ptsRange.dayAttention, metrics.effectiveAsset)}/dia = Atenção; > ${formatPts(ptsRange.dayHeavy, metrics.effectiveAsset)}/dia = Pesado. No limite (${scenarioLimitRow.contracts} ct): ${formatPts(scenarioLimitRow.ptsPerDayTarget, metrics.effectiveAsset)}/dia.`,
    },
    ptsOpGain: {
      label: 'Pts / op (gain)',
      title: 'Pts / op (gain)',
      body: `Pts/dia ÷ op/d (atual: +${formatPts(active.ptsPerOpTarget, metrics.effectiveAsset)} brutos). No ${metrics.effectiveAsset}: > ${formatPts(ptsRange.targetAttention, metrics.effectiveAsset)} = Atenção; ≥ ${formatPts(ptsRange.targetHeavyNoPartial, metrics.effectiveAsset)} sem parcial = Pesado.`,
    },
    ptsOpStop: {
      label: 'Pts / op (stop)',
      title: 'Pts / op (stop)',
      body: `(Stop líq./dia − Taxas/dia) ÷ (Ct × ${formatBRL(metrics.pointValue)}/pt × op/d). Abaixo de ${formatPts(ptsRange.minHeavy, metrics.effectiveAsset)} é curto demais (ruído/slippage).`,
    },
    periodCost: {
      label: 'Custos período',
      title: 'Custos período',
      body: `Ct × op/d × ${formatBRL(metrics.costPerContractRt)} × ${metrics.effectiveDays}d úteis. Taxas > 25% da meta = Atenção; > 40% = Pesado.`,
    },
    ddPctDay: {
      label: '% DD / dia',
      title: '% DD / dia',
      body: `Stop diário (${formatBRL(metrics.exactDailyStop)}) ÷ DD (${formatBRL(metrics.plan.drawdown, false)}) = ${formatPct(active.ddRiskPctPerDay, 1)}. Saudável ≤ 15%/dia.`,
    },
    classification: {
      label: 'Classificação',
      title: 'Classificação (Sadio · Atenção · Pesado)',
      body: `Sadio: mão ideal, 2–4 op/d, ≤ ${formatPts(ptsRange.dayAttention, metrics.effectiveAsset)}/dia, alvo ≤ ${formatPts(ptsRange.targetAttention, metrics.effectiveAsset)}, stop ≥ ${formatPts(ptsRange.minIdeal, metrics.effectiveAsset)}, DD ≤ 15%, taxas ≤ 25%. Atenção: mão acima da ideal, alvo > ${formatPts(ptsRange.targetAttention, metrics.effectiveAsset)}, 1 ou 5–6 op/d, taxas > 25%. Pesado: alvo ≥ ${formatPts(ptsRange.targetHeavyNoPartial, metrics.effectiveAsset)} s/ parcial, stop ≤ ${formatPts(ptsRange.minHeavy, metrics.effectiveAsset)}, > 6 op/d, DD > 15% ou taxas > 40%.`,
    },
    justification: {
      label: 'Justificativa',
      title: 'Justificativa',
      body: `Principal fator da cor: contratos acima da faixa, alvo longo, meta diária alta, stop curto, excesso de entradas, taxas ou proximidade do limite.`,
    },
  };

  const checklistOkCount = checklist.filter((item) => item.status === 'ok').length;
  const checklistAttentionCount = checklist.filter((item) => item.status === 'attention').length;
  const checklistHeavyCount = checklist.filter((item) => item.status === 'heavy').length;
  const allChecklistOk = checklist.length > 0 && checklistOkCount === checklist.length;
  const noPartialTargetNote = !isNegativeExpectancy
    ? mgmt.noPartial.ptsPerOpTarget >= ptsRange.targetHeavyNoPartial - 1e-9
      ? {
          level: 'red' as const,
          text: `Alvo ≥ +${formatPts(ptsRange.targetHeavyNoPartial, metrics.effectiveAsset)} sem parcial é perigoso — use parcial ou reduza pts/op.`,
        }
      : mgmt.noPartial.ptsPerOpTarget > ptsRange.targetAttention + 1e-9
        ? {
            level: 'amber' as const,
            text: `Alvo > +${formatPts(ptsRange.targetAttention, metrics.effectiveAsset)} pede atenção (já pagou o payoff).`,
          }
        : null
    : null;

  return (
    <div className="space-y-8">
      {/* Header & Plan Picker (starts with the Comparator's ideal plan) */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Gestão do plano
          </h1>
          {isRecommendedPlan && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-md bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              {canSeeComparator && hasPassedMesaIdeal
                ? 'Plano indicado em Mesa Ideal'
                : 'Plano indicado'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          {!isRecommendedPlan && recommendedMetrics && (
            <button
              type="button"
              onClick={() => {
                onSelectPlan(recommendedMetrics.plan.id);
                onUpdateProfile({
                  preferredContracts: null,
                  preferredOpsPerDay: null,
                  approvalDays: getDefaultApprovalDaysForPlan(recommendedMetrics.plan),
                  startDate: effectiveStartDate,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Voltar ao indicado ({recommendedMetrics.plan.firm} — {recommendedMetrics.plan.name})
            </button>
          )}

          <select
            value={metrics.plan.id}
            onChange={(e) => {
              const nextId = e.target.value;
              const nextPlan = metricsList.find((m) => m.plan.id === nextId)?.plan;
              onSelectPlan(nextId);
              onUpdateProfile({
                preferredContracts: null,
                preferredOpsPerDay: null,
                ...(nextPlan
                  ? {
                      approvalDays: getDefaultApprovalDaysForPlan(nextPlan),
                      startDate: effectiveStartDate,
                    }
                  : {}),
              });
            }}
            aria-label="Selecionar plano para gestão de risco"
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2.5 sm:py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            {metricsList.map((m) => (
              <option key={m.plan.id} value={m.plan.id}>
                {m.plan.id === recommendedPlanId ? '★ Indicado · ' : ''}
                {m.plan.firm} — {m.plan.name} (Meta {formatBRL(m.plan.target, false)})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              onUpdateProfile({
                preferredContracts: null,
                preferredOpsPerDay: null,
                approvalDays: getDefaultApprovalDaysForPlan(metrics.plan),
                startDate: effectiveStartDate,
              });
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-4 h-4" aria-hidden="true" />
            Gestão automática
          </button>
        </div>
      </section>

      {/* 1. Parâmetros (first section right below plan header) */}
      <section
        aria-label="Configuração operacional"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Parâmetros</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Estatística, prazo e início · Limite da mesa: {maxC} ct.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
          <div className="block">
            <div className="flex items-center justify-between gap-1 mb-1">
              <label
                htmlFor="param-win-rate"
                className="text-xs text-slate-600 dark:text-slate-400"
              >
                Assertividade (%)
              </label>
              <button
                type="button"
                onClick={() => toggleHelp('winRate')}
                aria-label="Explicar assertividade"
                aria-expanded={openHelp === 'winRate'}
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  openHelp === 'winRate'
                    ? 'text-teal-700 dark:text-teal-300'
                    : 'text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <NumericInput
              id="param-win-rate"
              min={10}
              max={95}
              integer
              value={profile.winRatePct}
              onChange={(v) => onUpdateProfile({ winRatePct: v })}
              aria-label="Assertividade em porcentagem"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="block">
            <div className="flex items-center justify-between gap-1 mb-1">
              <label
                htmlFor="param-payoff"
                className="text-xs text-slate-600 dark:text-slate-400"
              >
                Payoff médio / op
              </label>
              <button
                type="button"
                onClick={() => toggleHelp('payoff')}
                aria-label="Explicar payoff médio por operação"
                aria-expanded={openHelp === 'payoff'}
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  openHelp === 'payoff'
                    ? 'text-teal-700 dark:text-teal-300'
                    : 'text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <NumericInput
              id="param-payoff"
              min={0.5}
              max={5}
              step={0.1}
              value={profile.payoff}
              onChange={(v) => onUpdateProfile({ payoff: v })}
              aria-label="Payoff médio por operação (Gain para Risco)"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="block">
            <div className="flex items-center justify-between gap-1 mb-1">
              <label
                htmlFor="param-approval-days"
                className="text-xs text-slate-600 dark:text-slate-400"
              >
                Prazo p/ aprovação (dias)
              </label>
              <button
                type="button"
                onClick={() => toggleHelp('approvalDays')}
                aria-label="Explicar prazo para aprovação"
                aria-expanded={openHelp === 'approvalDays'}
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  openHelp === 'approvalDays'
                    ? 'text-teal-700 dark:text-teal-300'
                    : 'text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <NumericInput
              id="param-approval-days"
              min={1}
              max={365}
              integer
              value={effectiveApprovalDays}
              onChange={(v) =>
                onUpdateProfile({
                  approvalDays: Math.max(1, Math.min(365, v)),
                  startDate: effectiveStartDate,
                })
              }
              aria-label="Prazo para aprovação em dias corridos"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <label className="block">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Dia de início</span>
            <input
              type="date"
              value={effectiveStartDate}
              onChange={(e) => {
                const val = e.target.value;
                if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                  onUpdateProfile({
                    startDate: val,
                    approvalDays: effectiveApprovalDays,
                  });
                }
              }}
              aria-label="Dia de início da avaliação"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="block col-span-2 sm:col-span-1">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Ativo</span>
            <select
              value={profile.asset}
              onChange={(e) => onUpdateProfile({ asset: e.target.value as AssetCode })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="WDO">WDO · Dólar (R$ 10/pt)</option>
              <option value="WIN">WIN · Índice (R$ 0,20/pt)</option>
              <option value="CUSTOM">Personalizado</option>
            </select>
          </label>
          <label className="block col-span-2 sm:col-span-1">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Custo/ct ida+volta (R$)</span>
            <NumericInput
              min={0}
              step={0.1}
              value={profile[costKey]}
              onChange={(v) => onUpdateProfile({ [costKey]: v })}
              aria-label="Custo por contrato ida e volta"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
        </div>

        {profile.asset === 'CUSTOM' && (
          <div className="max-w-xs">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Valor por ponto (R$)</span>
              <NumericInput
                min={0.01}
                step={0.1}
                value={profile.customPointValue}
                onChange={(v) => onUpdateProfile({ customPointValue: v })}
                aria-label="Valor por ponto em reais"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>
        )}

        {openHelp && (
          <div
            role="note"
            className="flex items-start justify-between gap-3 rounded-lg border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-950 dark:text-teal-100"
          >
            <div className="flex items-start gap-2 leading-relaxed">
              <Info className="w-4 h-4 mt-0.5 text-teal-700 dark:text-teal-300 shrink-0" aria-hidden="true" />
              <div>
                <strong className="font-semibold">{HELP_COPY[openHelp].title}</strong>{' '}
                {HELP_COPY[openHelp].body}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpenHelp(null)}
              aria-label="Fechar explicação"
              className="p-0.5 rounded text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Automatic B3 Business Days Breakdown */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1 text-xs text-slate-600 dark:text-slate-400">
          <p className="leading-relaxed">
            <strong className="text-slate-800 dark:text-slate-200">
              {formatDateBR(calendarSummary.startDate)} a {formatDateBR(calendarSummary.endDate)}:
            </strong>{' '}
            <strong className="font-mono text-teal-800 dark:text-teal-300">
              {calendarSummary.businessDays} dias úteis B3
            </strong>
            {calendarSummary.holidays.length > 0 ? (
              <>
                {' '}· Feriados ({calendarSummary.holidays.length}):{' '}
                {calendarSummary.holidays
                  .map((h) => `${formatShortDayMonth(h.iso)} ${h.name}`)
                  .join(', ')}
              </>
            ) : (
              ' · Sem feriados B3'
            )}
          </p>
          {(() => {
            const modality = classifyPlanModality(metrics.plan);
            const planDefaultDays = getDefaultApprovalDaysForPlan(metrics.plan);
            if (modality === 'direto_remunerado') {
              return (
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span>
                    Simulador Remunerado · padrão:{' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-200">
                      {DEFAULT_SIMULADOR_REMUNERADO_DAYS}d
                    </strong>
                  </span>
                  {effectiveApprovalDays !== DEFAULT_SIMULADOR_REMUNERADO_DAYS && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProfile({
                          approvalDays: DEFAULT_SIMULADOR_REMUNERADO_DAYS,
                          startDate: effectiveStartDate,
                        })
                      }
                      className="font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-900 dark:hover:text-teal-200 cursor-pointer"
                    >
                      Usar {DEFAULT_SIMULADOR_REMUNERADO_DAYS}d
                    </button>
                  )}
                </p>
              );
            }
            if (!metrics.plan.maxDays) {
              return (
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span>
                    Sem prazo · sugerido:{' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-200">
                      {DEFAULT_SEM_PRAZO_DAYS}d
                    </strong>
                  </span>
                  {effectiveApprovalDays !== DEFAULT_SEM_PRAZO_DAYS && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProfile({
                          approvalDays: DEFAULT_SEM_PRAZO_DAYS,
                          startDate: effectiveStartDate,
                        })
                      }
                      className="font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-900 dark:hover:text-teal-200 cursor-pointer"
                    >
                      Usar {DEFAULT_SEM_PRAZO_DAYS}d
                    </button>
                  )}
                </p>
              );
            }
            if (effectiveApprovalDays < planDefaultDays) {
              return (
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                  <span>
                    Prazo do plano:{' '}
                    <strong className="font-mono text-slate-700 dark:text-slate-200">
                      {planDefaultDays}d corridos
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProfile({
                        approvalDays: planDefaultDays,
                        startDate: effectiveStartDate,
                      })
                    }
                    className="font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-900 dark:hover:text-teal-200 cursor-pointer"
                  >
                    Usar {planDefaultDays}d
                  </button>
                </p>
              );
            }
            return null;
          })()}
          {metrics.plan.maxDays && effectiveApprovalDays > metrics.plan.maxDays && (
            <p className="text-[12.5px] font-medium text-amber-700 dark:text-amber-300 flex flex-wrap items-center gap-2">
              <span>
                Prazo máx. do regulamento: {metrics.plan.maxDays}d corridos.
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile({
                    approvalDays: metrics.plan.maxDays!,
                    startDate: effectiveStartDate,
                  })
                }
                className="font-semibold underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100 cursor-pointer"
              >
                Usar {metrics.plan.maxDays}d
              </button>
            </p>
          )}
        </div>

        {/* Risk Status Legend */}
        <div
          aria-label="Legenda dos níveis de risco da gestão"
          className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-slate-600 dark:text-slate-400"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" aria-hidden="true" />
            <strong className="font-semibold text-emerald-800 dark:text-emerald-300">Sadio:</strong>
            <span>equilibrada</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0" aria-hidden="true" />
            <strong className="font-semibold text-amber-800 dark:text-amber-300">Atenção:</strong>
            <span>cuidado extra</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-600 dark:bg-red-400 shrink-0" aria-hidden="true" />
            <strong className="font-semibold text-red-800 dark:text-red-300">Pesado:</strong>
            <span>não opere assim</span>
          </span>
        </div>

        {/* Dynamic Contract (% of limit around ideal) & Centered Ops/day Controls */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Contratos (% limite):
                </span>
                {!isNegativeExpectancy && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[12.5px] text-teal-800 dark:text-teal-300">
                    <span className="font-semibold">
                      ★ Ideal: {ideal.contracts} ct
                    </span>
                    <span className="hidden sm:inline font-sans text-slate-500 dark:text-slate-400">
                      · 9%–11% do capital
                    </span>
                    {isCustomContracts ? (
                      <button
                        type="button"
                        onClick={() => onUpdateProfile({ preferredContracts: null })}
                        className="font-sans font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-950 dark:hover:text-teal-100 cursor-pointer whitespace-nowrap"
                      >
                        Usar ideal
                      </button>
                    ) : (
                      <span className="font-sans text-teal-700/80 dark:text-teal-400/80">· em uso</span>
                    )}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {contractOptions.map((opt) => {
                  const isSelected = active.contracts === opt.contracts;
                  return (
                    <button
                      key={opt.contracts}
                      type="button"
                      onClick={() =>
                        onUpdateProfile({
                          preferredContracts: opt.isIdeal ? null : opt.contracts,
                        })
                      }
                      title={
                        opt.isIdeal
                          ? `Mão ideal sugerida (${opt.contracts} ct · ${formatCompactPct(opt.pctOfMax)} do limite)`
                          : `Simular ${opt.contracts} ct (${formatCompactPct(opt.pctOfMax)} do limite)`
                      }
                      className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap font-mono tabular-nums ${
                        isSelected
                          ? 'bg-teal-700 border-teal-700 text-white dark:bg-teal-600 dark:border-teal-600'
                          : opt.isIdeal
                            ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 hover:bg-teal-100/80 dark:hover:bg-teal-950/70'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.isIdeal ? '★ ' : ''}
                      {opt.contracts} ct{' '}
                      <span className={isSelected ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}>
                        ({formatCompactPct(opt.pctOfMax)})
                      </span>
                    </button>
                  );
                })}
                <label className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="sr-only">Quantidade personalizada de contratos</span>
                  <NumericInput
                    min={1}
                    max={maxC}
                    integer
                    value={active.contracts}
                    onChange={(v) => {
                      const clamped = Math.max(1, Math.min(maxC, v));
                      onUpdateProfile({
                        preferredContracts: clamped === ideal.contracts ? null : clamped,
                      });
                    }}
                    aria-label="Quantidade personalizada de contratos"
                    className="w-16 px-2 py-1.5 sm:py-1 text-xs font-mono tabular-nums text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <span>ct</span>
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Ops/dia:</span>
                {!isNegativeExpectancy && (
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[12.5px] text-teal-800 dark:text-teal-300">
                    <span className="font-semibold">★ Ideal: {ideal.opsPerDay} op/d</span>
                    <span className="hidden sm:inline font-sans text-slate-500 dark:text-slate-400">
                      · Stop -{formatPts(ideal.ptsPerOpStop, metrics.effectiveAsset)}
                    </span>
                    {isCustomOps ? (
                      <button
                        type="button"
                        onClick={() => onUpdateProfile({ preferredOpsPerDay: null })}
                        className="font-sans font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-950 dark:hover:text-teal-100 cursor-pointer whitespace-nowrap"
                      >
                        Usar ideal
                      </button>
                    ) : (
                      <span className="font-sans text-teal-700/80 dark:text-teal-400/80">· em uso</span>
                    )}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {opsOptions.map((opt) => {
                  const isSelected = active.opsPerDay === opt.ops;
                  return (
                    <button
                      key={opt.ops}
                      type="button"
                      onClick={() =>
                        onUpdateProfile({
                          preferredOpsPerDay: opt.isIdeal ? null : opt.ops,
                        })
                      }
                      title={
                        opt.isIdeal
                          ? `Frequência ideal sugerida (${opt.ops} op/dia)`
                          : `Simular ${opt.ops} operações por dia`
                      }
                      className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap font-mono tabular-nums ${
                        isSelected
                          ? 'bg-teal-700 border-teal-700 text-white dark:bg-teal-600 dark:border-teal-600'
                          : opt.isIdeal
                            ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 hover:bg-teal-100/80 dark:hover:bg-teal-950/70'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.isIdeal ? '★ ' : ''}
                      {opt.ops} op/d
                    </button>
                  );
                })}
                <label className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="sr-only">Operações por dia personalizadas</span>
                  <NumericInput
                    min={1}
                    max={20}
                    integer
                    value={active.opsPerDay}
                    onChange={(v) => {
                      const clamped = Math.max(1, Math.min(20, v));
                      onUpdateProfile({
                        preferredOpsPerDay: clamped === ideal.opsPerDay ? null : clamped,
                      });
                    }}
                    aria-label="Operações por dia personalizadas"
                    className="w-14 px-2 py-1.5 sm:py-1 text-xs font-mono tabular-nums text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <span>op/d</span>
                </label>
              </div>
            </div>
          </div>

          {!isNegativeExpectancy && scenarioAlerts.length === 0 && (
            <p className="text-[12.5px] font-medium rounded-lg px-3 py-2 border text-emerald-800 dark:text-emerald-300 bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60">
              <strong>Sadio:</strong> Contratos, alvo, stop, op/dia e taxas equilibrados para este plano.
            </p>
          )}

          {scenarioAlerts.map((alert, idx) => (
            <p
              key={`${alert.title}-${idx}`}
              className={`text-[12.5px] font-medium rounded-lg px-3 py-2 border ${
                alert.level === 'red'
                  ? 'text-red-800 dark:text-red-300 bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900/60'
                  : 'text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60'
              }`}
            >
              <strong>{alert.title}:</strong> {alert.body}
            </p>
          ))}
        </div>
      </section>

      {/* 2. Unviable Strategy Warning Banner (shown immediately below Parâmetros) */}
      {isNegativeExpectancy && (
        <section
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-4 sm:p-5 flex items-start gap-3"
        >
          <ShieldAlert className="w-5 h-5 text-red-700 dark:text-red-400 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-1.5 text-sm text-red-950 dark:text-red-100">
            <h2 className="font-semibold">
              Setup sem lucro matemático — ajuste acerto ou payoff
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-red-900/90 dark:text-red-200/90">
              Com <strong>{formatPct(profile.winRatePct, 0)}</strong> e payoff{' '}
              <strong>{formatNumber(profile.payoff, 2)}:1</strong>, a expectativa é{' '}
              {profile.winRatePct === metrics.breakevenWinRatePct
                ? 'zero (negativa após taxas).'
                : 'negativa — não fecha a meta.'}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-red-900 dark:text-red-200">
              <span>
                Acerto mín. (s/ taxas): <strong>&gt; {formatPct(metrics.breakevenWinRatePct, 1)}</strong>
              </span>
              <span>
                Payoff mín. p/ {formatPct(profile.winRatePct, 0)}: <strong>&gt; {formatNumber(minPayoffForWinRate, 2)}:1</strong>
              </span>
            </div>
          </div>
        </section>
      )}

      {/* 3. Selected Plan Summary Strip + 4 Balanced KPI Cards */}
      <div className="space-y-3">
        <div
          aria-label="Resumo do plano selecionado"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap lg:flex-nowrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400"
        >
          <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {metrics.plan.firm} — {metrics.plan.name}
          </strong>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            Meta <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatBRL(metrics.plan.target, false)}</strong>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            Stop Máx. <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatBRL(metrics.plan.drawdown, false)}</strong>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            Investimento <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatBRL(metrics.totalFee ?? metrics.plan.fee)}</strong>
            {metrics.activationFee > 0 ? ` (incl. ativação ${formatBRL(metrics.activationFee, false)})` : ''}
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            Limite da mesa: <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{maxC} ct</strong>
          </span>
        </div>

        <section aria-label="Resumo diário e mão atual" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex sm:block items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">Meta do dia (tela)</div>
            <div className="mt-0.5 sm:hidden text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? 'Expectativa ≤ 0'
                : `Líq. ${formatBRL(mgmt.dailyGainNet)} + ${formatBRL(mgmt.dailyCostRt)} taxas`}
            </div>
          </div>
          <div className="text-right sm:text-left shrink-0">
            <div className="sm:mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
              {isNegativeExpectancy ? '—' : formatBRL(mgmt.dailyGainGross)}
            </div>
            <div className="hidden sm:block mt-0.5 text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? 'Expectativa ≤ 0'
                : `Líq. ${formatBRL(mgmt.dailyGainNet)} + ${formatBRL(mgmt.dailyCostRt)} taxas`}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex sm:block items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">Stop do dia (tela)</div>
            <div className="mt-0.5 sm:hidden text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? `DD ${formatBRL(metrics.plan.drawdown, false)}`
                : `Líq. ${formatBRL(mgmt.dailyLossNet)} − ${formatBRL(mgmt.dailyCostRt)} · ${formatPct(active.ddRiskPctPerDay, 1)} DD`}
            </div>
          </div>
          <div className="text-right sm:text-left shrink-0">
            <div className="sm:mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400 whitespace-nowrap">
              {isNegativeExpectancy ? '—' : formatBRL(mgmt.dailyLossGross)}
            </div>
            <div className="hidden sm:block mt-0.5 text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? `DD ${formatBRL(metrics.plan.drawdown, false)}`
                : `Líq. ${formatBRL(mgmt.dailyLossNet)} − ${formatBRL(mgmt.dailyCostRt)} · ${formatPct(active.ddRiskPctPerDay, 1)} DD`}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex sm:block items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">Alvo / operação</div>
            <div className="mt-0.5 sm:hidden text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? 'Ajuste acerto/payoff'
                : `Stop -${formatPts(active.ptsPerOpStop, metrics.effectiveAsset)} · ${formatBRL(mgmt.noPartial.cashPerOpTargetGross)} / ${formatBRL(mgmt.noPartial.cashPerOpStopGross)}`}
            </div>
          </div>
          <div className="text-right sm:text-left shrink-0">
            <div className="sm:mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {isNegativeExpectancy ? '—' : `+${formatPts(active.ptsPerOpTarget, metrics.effectiveAsset)}`}
            </div>
            <div className="hidden sm:block mt-0.5 text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {isNegativeExpectancy
                ? 'Ajuste acerto/payoff'
                : `Stop -${formatPts(active.ptsPerOpStop, metrics.effectiveAsset)} · ${formatBRL(mgmt.noPartial.cashPerOpTargetGross)} / ${formatBRL(mgmt.noPartial.cashPerOpStopGross)}`}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex sm:block items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center sm:justify-between gap-x-2 gap-y-0.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">Mão atual</span>
              {!isNegativeExpectancy && (isCustomContracts || isCustomOps) ? (
                <button
                  type="button"
                  onClick={() => onUpdateProfile({ preferredContracts: null, preferredOpsPerDay: null })}
                  className="text-[12.5px] font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-900 dark:hover:text-teal-100 cursor-pointer whitespace-nowrap"
                >
                  Voltar p/ ideal
                </button>
              ) : (
                <span className="text-[12.5px] font-medium text-teal-700 dark:text-teal-400 whitespace-nowrap">
                  {scenarioTier === 'Sadio' ? 'Ideal · Sadio' : scenarioTier}
                </span>
              )}
            </div>
            <div className="mt-0.5 sm:hidden text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {`${formatCompactPct(activeContractsPct)} da mesa · ${formatBRL(mgmt.dailyCostRt)}/dia`}
            </div>
          </div>
          <div className="text-right sm:text-left shrink-0">
            <div className="sm:mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {active.contracts} ct · {mgmt.opsPerDay} op/d
            </div>
            <div className="hidden sm:block mt-0.5 text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {`${formatCompactPct(activeContractsPct)} da mesa · Taxas ${formatBRL(mgmt.dailyCostRt)}/dia`}
            </div>
          </div>
        </div>
      </section>
      </div>

      {/* 4. Per-Operation Management Table + Practical Explainer */}
      <div className="space-y-4">
        <section
          aria-label="Tabela de gestão por operação"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Gestão por operação — {metrics.plan.firm} {metrics.plan.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Valores por operação · {mgmt.noPartial.contracts} ct · {metrics.effectiveDays}/{metrics.totalBusinessDays}d úteis B3 (folga 10%) · {formatPct(profile.winRatePct, 0)} · {formatNumber(profile.payoff, 2)}:1.
              </p>
            </div>
          </div>

          {!isNegativeExpectancy && mgmt.feesExceedStop && (
            <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Taxas ({formatBRL(costPerOpRt)}/op) superam o stop líquido ({formatBRL(mgmt.noPartial.cashPerOpStopNet)}/op). Reduza contratos ou op/d.
              </span>
            </div>
          )}

          {/* Mobile Card Layout (strictly per operation — 3 rules) */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {/* 1. Meta por operação */}
            <div className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Meta por operação
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div className="text-base font-bold text-teal-700 dark:text-teal-400">
                    {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpTargetGross)}{' '}
                    {!isNegativeExpectancy && <span className="text-[12.5px] font-normal">bruto</span>}
                  </div>
                  <div className="text-[12.5px] text-teal-700 dark:text-teal-400 font-semibold">
                    {isNegativeExpectancy ? '—' : `+${formatPts(mgmt.noPartial.ptsPerOpTarget, metrics.effectiveAsset)}`}
                  </div>
                </div>
              </div>
              <div className="text-[12.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {isNegativeExpectancy
                  ? 'Inviável neste setup'
                  : `${formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líq. (+${formatBRL(costPerOpRt)} taxas/op) · ${mgmt.noPartial.contracts} ct`}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isNegativeExpectancy
                  ? 'Ajuste acerto ou payoff para calcular a meta por operação.'
                  : `Saída cheia com ${mgmt.noPartial.contracts} ct no alvo de +${formatPts(mgmt.noPartial.ptsPerOpTarget, metrics.effectiveAsset)} para sobrar ${formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líquidos.`}
              </p>
              {noPartialTargetNote && (
                <p
                  className={`text-[12.5px] font-medium leading-snug ${
                    noPartialTargetNote.level === 'red'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {noPartialTargetNote.text}
                </p>
              )}
            </div>

            {/* 2. Limite de perda por operação */}
            <div className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Limite de perda por operação
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div className="text-base font-bold text-red-700 dark:text-red-400">
                    {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpStopGross)}{' '}
                    {!isNegativeExpectancy && <span className="text-[12.5px] font-normal">bruto</span>}
                  </div>
                  <div className="text-[12.5px] text-red-700 dark:text-red-400 font-semibold">
                    {isNegativeExpectancy ? '—' : `-${formatPts(mgmt.noPartial.ptsPerOpStop, metrics.effectiveAsset)}`}
                  </div>
                </div>
              </div>
              <div className="text-[12.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {isNegativeExpectancy
                  ? 'Inviável neste setup'
                  : `${formatBRL(mgmt.noPartial.cashPerOpStopNet)} líq. (-${formatBRL(costPerOpRt)} taxas/op) · ${mgmt.noPartial.contracts} ct`}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isNegativeExpectancy
                  ? 'Ajuste acerto ou payoff para calcular o stop por operação.'
                  : `Stop bruto em -${formatPts(mgmt.noPartial.ptsPerOpStop, metrics.effectiveAsset)} já descontando ${formatBRL(costPerOpRt)} de taxas, limitando a perda real a ${formatBRL(mgmt.noPartial.cashPerOpStopNet)}/op.${mgmt.firmDailyStop ? ` Limite mesa: ${formatBRL(mgmt.firmDailyStop)}/dia.` : ''}`}
              </p>
            </div>

            {/* 3. Entrada com parcial */}
            <div className="p-4 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Entrada com parcial
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  {mgmt.withPartial.available ? (
                    <>
                      <div className="text-base font-bold text-teal-700 dark:text-teal-400">
                        {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpTargetGross)}{' '}
                        {!isNegativeExpectancy && <span className="text-[12.5px] font-normal">bruto</span>}
                      </div>
                      {!isNegativeExpectancy && (
                        <div className="text-[12.5px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          +{formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)} / +{formatPts(mgmt.withPartial.partialPlan.runnerPtsNeeded, metrics.effectiveAsset)}
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">Exige mín. 2 ct</span>
                  )}
                </div>
              </div>
              {mgmt.withPartial.available && !isNegativeExpectancy && (
                <div className="text-[12.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líq. (+{formatBRL(costPerOpRt)} taxas/op) · {mgmt.withPartial.partialPlan.partialContracts} ct + {mgmt.withPartial.partialPlan.runnerContracts} ct · Médio +{formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)}
                </div>
              )}
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {!mgmt.withPartial.available
                  ? maxC < 2
                    ? 'Limite de 1 contrato impede saída parcial.'
                    : 'Use 2 ct ou mais para fracionar a entrada.'
                  : isNegativeExpectancy
                    ? 'Ajuste acerto e payoff para calcular a parcial.'
                    : `Realiza ${mgmt.withPartial.partialPlan.partialContracts} ct em +${formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)} (+${formatBRL(mgmt.withPartial.partialPlan.partialCash)}), protege no 0×0 e leva ${mgmt.withPartial.partialPlan.runnerContracts} ct até +${formatPts(mgmt.withPartial.partialPlan.runnerPtsNeeded, metrics.effectiveAsset)} — preço médio de +${formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)}.`}
              </p>
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto table-scroll">
            <table className="w-full text-left text-sm border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 font-semibold">Regra</th>
                  <th className="py-3 px-5 font-semibold">Na tela (Bruto) / Líquido</th>
                  <th className="py-3 px-5 font-semibold">Pontos / Alvos</th>
                  <th className="py-3 px-5 font-semibold">Como funciona na prática</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {/* 1. Meta por operação */}
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                    Meta por operação
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap">
                    <div className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                      {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpTargetGross)}{' '}
                      {!isNegativeExpectancy && <span className="text-xs font-normal">bruto</span>}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {isNegativeExpectancy
                        ? 'Inviável neste setup'
                        : `${formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líq. (+${formatBRL(costPerOpRt)} taxas/op)`}
                    </div>
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap font-mono tabular-nums">
                    <div className="font-semibold text-teal-700 dark:text-teal-400">
                      {isNegativeExpectancy ? '—' : `+${formatPts(mgmt.noPartial.ptsPerOpTarget, metrics.effectiveAsset)}`}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {mgmt.noPartial.contracts} ct · saída cheia
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                    <div>
                      {isNegativeExpectancy
                        ? 'Expectativa ≤ 0: ajuste acerto ou payoff.'
                        : `Entra com ${mgmt.noPartial.contracts} ct e encerra tudo em +${formatPts(mgmt.noPartial.ptsPerOpTarget, metrics.effectiveAsset)}, somando ${formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líquidos após ${formatBRL(costPerOpRt)} de taxas.`}
                    </div>
                    {noPartialTargetNote && (
                      <div
                        className={`mt-1 text-[12.5px] font-medium ${
                          noPartialTargetNote.level === 'red'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {noPartialTargetNote.text}
                      </div>
                    )}
                  </td>
                </tr>

                {/* 2. Limite de perda por operação */}
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                    Limite de perda por operação
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap">
                    <div className="text-base font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                      {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpStopGross)}{' '}
                      {!isNegativeExpectancy && <span className="text-xs font-normal">bruto</span>}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {isNegativeExpectancy
                        ? 'Inviável neste setup'
                        : `${formatBRL(mgmt.noPartial.cashPerOpStopNet)} líq. (-${formatBRL(costPerOpRt)} taxas/op)`}
                    </div>
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap font-mono tabular-nums">
                    <div className="font-semibold text-red-700 dark:text-red-400">
                      {isNegativeExpectancy ? '—' : `-${formatPts(mgmt.noPartial.ptsPerOpStop, metrics.effectiveAsset)}`}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {mgmt.noPartial.contracts} ct · stop fixo
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                    {isNegativeExpectancy
                      ? 'Ajuste acerto ou payoff para calcular o stop por operação.'
                      : `Stop bruto em -${formatPts(mgmt.noPartial.ptsPerOpStop, metrics.effectiveAsset)} já descontando ${formatBRL(costPerOpRt)} de taxas, limitando a perda real a ${formatBRL(mgmt.noPartial.cashPerOpStopNet)}/op.${mgmt.firmDailyStop ? ` Limite mesa: ${formatBRL(mgmt.firmDailyStop)}/dia.` : ''}`}
                  </td>
                </tr>

                {/* 3. Entrada com parcial */}
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                    Entrada com parcial
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap">
                    {mgmt.withPartial.available ? (
                      <>
                        <div className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                          {isNegativeExpectancy ? '—' : formatBRL(mgmt.noPartial.cashPerOpTargetGross)}{' '}
                          {!isNegativeExpectancy && <span className="text-xs font-normal">bruto</span>}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {isNegativeExpectancy
                            ? 'Inviável neste setup'
                            : `${formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líq. (+${formatBRL(costPerOpRt)} taxas/op)`}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          {mgmt.withPartial.partialPlan.partialContracts} ct parcial +{' '}
                          {mgmt.withPartial.partialPlan.runnerContracts} ct final
                        </div>
                      </>
                    ) : (
                      <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                        Exige mín. 2 ct
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 align-top whitespace-nowrap font-mono tabular-nums">
                    {mgmt.withPartial.available && !isNegativeExpectancy ? (
                      <>
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          +{formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)} / +{formatPts(mgmt.withPartial.partialPlan.runnerPtsNeeded, metrics.effectiveAsset)}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          Preço médio: +{formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)}
                        </div>
                      </>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                    {!mgmt.withPartial.available ? (
                      maxC < 2
                        ? 'Limite de 1 contrato impede saída parcial.'
                        : 'Use 2 ct ou mais para fracionar a entrada.'
                    ) : isNegativeExpectancy ? (
                      'Ajuste acerto e payoff para calcular a parcial.'
                    ) : (
                      <>
                        Realiza{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100">
                          {mgmt.withPartial.partialPlan.partialContracts} ct
                        </strong>{' '}
                        em{' '}
                        <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                          +{formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)}
                        </strong>{' '}
                        (+{formatBRL(mgmt.withPartial.partialPlan.partialCash)}), protege no 0×0 e leva{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100">
                          {mgmt.withPartial.partialPlan.runnerContracts} ct
                        </strong>{' '}
                        até{' '}
                        <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                          +{formatPts(mgmt.withPartial.partialPlan.runnerPtsNeeded, metrics.effectiveAsset)}
                        </strong>{' '}
                        — preço médio de{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100">
                          +{formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)}
                        </strong>{' '}
                        na operação.
                      </>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Compact partial protection summary strip */}
          {mgmt.withPartial.available && !isNegativeExpectancy && (
            <div className="px-5 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">1ª saída: </span>
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  +{formatBRL(mgmt.withPartial.partialPlan.partialCash)} brutos
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Se voltar após parcial: </span>
                <strong
                  className={`font-mono ${
                    mgmt.withPartial.partialPlan.breakevenCash >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {mgmt.withPartial.partialPlan.breakevenCash >= 0 ? '+' : ''}
                  {formatBRL(mgmt.withPartial.partialPlan.breakevenCash)}
                </strong>{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  ({profile.moveStopToBreakeven ? '0×0' : 'stop cheio'})
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Preço médio / Stop: </span>
                <strong className="font-mono text-slate-900 dark:text-slate-100">
                  +{formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)} / -
                  {formatPts(mgmt.withPartial.partialPlan.stopPts, metrics.effectiveAsset)}
                </strong>
              </div>
            </div>
          )}
        </section>

        {/* Live educational explainer: Bruto x Líquido x Taxas & Saída Parcial */}
        <section
          aria-label="Entendendo bruto, líquido, taxas e parcial"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Bruto × Líquido nas taxas ({formatBRL(costPerOpRt)}/op)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Taxas <strong>descontam</strong> no gain e <strong>somam</strong> no loss.
              {!isNegativeExpectancy && (
                <>
                  {' '}No gain: busca <strong className="font-mono">{formatBRL(mgmt.noPartial.cashPerOpTargetGross)}</strong> p/ sobrar{' '}
                  <strong className="font-mono text-teal-700 dark:text-teal-400">{formatBRL(mgmt.noPartial.cashPerOpTargetNet)}</strong> líq.
                  {' '}No stop: para em <strong className="font-mono text-red-700 dark:text-red-400">{formatBRL(mgmt.noPartial.cashPerOpStopGross)}</strong> p/ limitar a{' '}
                  <strong className="font-mono">{formatBRL(mgmt.noPartial.cashPerOpStopNet)}</strong> líq.
                </>
              )}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Saída parcial na prática
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {mgmt.withPartial.available && !isNegativeExpectancy ? (
                <>
                  Realiza <strong>{mgmt.withPartial.partialPlan.partialContracts} ct</strong> em{' '}
                  <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                    +{formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)}
                  </strong>{' '}
                  ({formatBRL(mgmt.withPartial.partialPlan.partialCash)}), protege no 0×0 e conduz{' '}
                  <strong>{mgmt.withPartial.partialPlan.runnerContracts} ct</strong> até{' '}
                  <strong className="font-mono">
                    +{formatPts(mgmt.withPartial.partialPlan.runnerPtsNeeded, metrics.effectiveAsset)}
                  </strong>
                  . Se voltar, fecha em{' '}
                  <strong className="font-mono">
                    {mgmt.withPartial.partialPlan.breakevenCash >= 0 ? '+' : ''}
                    {formatBRL(mgmt.withPartial.partialPlan.breakevenCash)}
                  </strong>
                  .
                </>
              ) : !mgmt.withPartial.available ? (
                'Exige mínimo de 2 contratos para fracionar a entrada e proteger o restante no 0×0.'
              ) : (
                'Ajuste acerto e payoff para calcular os alvos da saída parcial.'
              )}
            </p>
          </div>
        </section>
      </div>

      {/* 5. Projection Chart */}
      <div className="space-y-6">

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
              Projeção ({metrics.effectiveDays}/{metrics.totalBusinessDays}d úteis · folga 10%)
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Exp./dia: {formatBRL(metrics.expectancyPerDay)} · Taxas período: {formatBRL(active.totalPeriodCost)}
            </span>
          </div>
          <ProjectionChart
            points={curve}
            target={metrics.plan.target}
            drawdown={metrics.plan.drawdown}
          />
        </section>
      </div>

      {/* Curva de risco */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Curva de risco
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clique numa linha para simular ou em{' '}
              <AlertCircle className="inline w-3.5 h-3.5 align-[-2px] text-slate-400" aria-hidden="true" />{' '}
              para ver a fórmula.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-medium">
            <span className="text-emerald-700 dark:text-emerald-400">Verde: Sadio</span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <span className="text-amber-700 dark:text-amber-400">Amarelo: Atenção</span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            <span className="text-red-700 dark:text-red-400">Vermelho: Pesado</span>
          </div>
        </div>

        {/* Mobile helper chips to inspect column formulas without clipping */}
        <div className="md:hidden flex flex-wrap gap-1.5">
          {(['ptsDay', 'ptsOpGain', 'ptsOpStop', 'periodCost', 'ddPctDay', 'classification', 'justification'] as ScenarioHelpTopic[]).map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => toggleScenarioHelp(topic)}
              aria-expanded={openScenarioHelp === topic}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[12.5px] font-medium rounded-md border transition-colors cursor-pointer ${
                openScenarioHelp === topic
                  ? 'border-teal-500 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900'
              }`}
            >
              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
              {scenarioHelpCopy[topic].label}
            </button>
          ))}
        </div>

        {openScenarioHelp && (
          <div
            role="note"
            className="flex items-start justify-between gap-3 rounded-lg border border-teal-200 dark:border-teal-800/80 bg-teal-50/75 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-950 dark:text-teal-100"
          >
            <div className="flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 mt-0.5 text-teal-700 dark:text-teal-300 shrink-0" aria-hidden="true" />
              <div>
                <strong className="font-semibold">{scenarioHelpCopy[openScenarioHelp].title}:</strong>{' '}
                {scenarioHelpCopy[openScenarioHelp].body}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpenScenarioHelp(null)}
              aria-label="Fechar explicação da coluna"
              className="p-0.5 rounded text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {/* Mobile tappable scenario cards */}
          <div className="md:hidden divide-y divide-slate-200/70 dark:divide-slate-800/80">
            {scenarios.map((s) => {
              const isActive = s.contracts === active.contracts && s.opsPerDay === active.opsPerDay;
              const tier = s.scenarioLabel ?? s.healthLabel;
              const reason = s.scenarioReason || (tier === 'Sadio' ? 'Equilibrado' : '');
              const pctOfMesa = (s.contracts / maxC) * 100;
              const { gradientBg, labelColor, reasonColor } = SCENARIO_ROW_STYLES[tier];

              return (
                <button
                  key={`m-${s.contracts}-${s.opsPerDay}`}
                  type="button"
                  onClick={() =>
                    onUpdateProfile({ preferredContracts: s.contracts, preferredOpsPerDay: s.opsPerDay })
                  }
                  className={`w-full text-left p-3.5 space-y-2 transition-colors cursor-pointer ${gradientBg} ${
                    isActive ? 'ring-1 ring-inset ring-slate-900/25 dark:ring-white/30' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {s.contracts} {s.contracts === 1 ? 'contrato' : 'contratos'} · {s.opsPerDay} op/d
                        {s.contracts === ideal.contracts && s.opsPerDay === ideal.opsPerDay && (
                          <span className="ml-1.5 whitespace-nowrap text-[12.5px] font-semibold text-teal-800 dark:text-teal-300">
                            (Ideal)
                          </span>
                        )}
                        {s.contracts === metrics.plan.maxContracts && (
                          <span className="ml-1.5 whitespace-nowrap text-[12.5px] font-normal text-red-800 dark:text-red-300">
                            (Limite)
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        {formatCompactPct(pctOfMesa)} da mesa · {s.contracts * s.opsPerDay} ct/dia
                        {isActive && (
                          <span className="ml-1.5 whitespace-nowrap font-sans font-semibold text-slate-800 dark:text-slate-100">
                            · Em uso
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${labelColor}`}>{tier}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                    <div>
                      <span className="block font-sans text-[11.5px] text-slate-600 dark:text-slate-400">Gain / op</span>
                      <span className="text-teal-800 dark:text-teal-300 font-semibold">
                        {formatPts(s.ptsPerOpTarget, metrics.effectiveAsset)}
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[11.5px] text-slate-600 dark:text-slate-400">Stop / op</span>
                      <span className="text-red-800 dark:text-red-300 font-semibold">
                        {formatPts(s.ptsPerOpStop, metrics.effectiveAsset)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block font-sans text-[11.5px] text-slate-600 dark:text-slate-400">% DD / dia</span>
                      <span className="text-slate-900 dark:text-slate-100 font-semibold">
                        {formatPct(s.ddRiskPctPerDay, 1)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[12.5px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    <span>Meta/dia: {formatPts(s.ptsPerDayTarget, metrics.effectiveAsset)}</span>
                    <span>Taxas: {formatBRL(s.totalPeriodCost)}</span>
                  </div>
                  {reason && (
                    <div className={`text-[12.5px] leading-snug pt-1 border-t border-slate-900/5 dark:border-white/5 ${reasonColor}`}>
                      {reason}
                    </div>
                  )}
                </button>
              );
            })}

            {breachScenario && (
              <div
                aria-label="Referência de quebra total em 1 operação"
                className="p-3.5 space-y-2 border-t-2 border-red-300/80 dark:border-red-800/80 bg-gradient-to-r from-red-100/70 via-red-100/90 to-red-200/80 dark:from-red-950/55 dark:via-red-950/75 dark:to-red-900/65"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-red-950 dark:text-red-100">
                      {breachScenario.contracts} {breachScenario.contracts === 1 ? 'contrato' : 'contratos'} · 1 op/d
                      <span className="ml-1.5 whitespace-nowrap text-[12.5px] font-semibold text-red-800 dark:text-red-300">
                        (Quebra total)
                      </span>
                    </div>
                    <div className="text-[12.5px] text-red-900/80 dark:text-red-200/80 font-mono tabular-nums">
                      100% mesa · s/ taxas: {formatPts(breachScenario.stopPtsNoFees, metrics.effectiveAsset)}
                    </div>
                  </div>
                  <span className="text-xs font-bold shrink-0 text-red-800 dark:text-red-300">Quebra</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="block font-sans text-[11.5px] text-red-900/70 dark:text-red-200/70">Gain / op</span>
                    <span className="text-red-900/70 dark:text-red-200/70">—</span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11.5px] text-red-900/70 dark:text-red-200/70">Stop / op</span>
                    <span className="text-red-900 dark:text-red-200 font-bold">
                      {formatPts(breachScenario.stopPts, metrics.effectiveAsset)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block font-sans text-[11.5px] text-red-900/70 dark:text-red-200/70">% DD / dia</span>
                    <span className="text-red-900 dark:text-red-200 font-bold">
                      {formatPct(breachScenario.ddPct, 1)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[12.5px] text-red-900/80 dark:text-red-200/80 font-mono tabular-nums">
                  <span>Perda 1 stop: {formatBRL(breachScenario.totalLoss)}</span>
                  <span>Taxa 1 op: {formatBRL(breachScenario.costOneOp)}</span>
                </div>
                <div className="text-[12.5px] leading-snug pt-1 border-t border-red-900/10 dark:border-red-200/10 text-red-950/90 dark:text-red-100/90">
                  Mão máx. ({breachScenario.contracts} ct): 1 stop de {formatPts(breachScenario.stopPts, metrics.effectiveAsset)} zera o DD ({formatBRL(metrics.plan.drawdown, false)}).
                </div>
              </div>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto table-scroll">
            <table className="w-full text-sm border-collapse min-w-[1000px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
                  {(
                    [
                      { key: 'config', align: 'left' },
                      { key: 'ptsDay', align: 'right' },
                      { key: 'ptsOpGain', align: 'right' },
                      { key: 'ptsOpStop', align: 'right' },
                      { key: 'periodCost', align: 'right' },
                      { key: 'ddPctDay', align: 'right' },
                      { key: 'classification', align: 'left' },
                      { key: 'justification', align: 'left' },
                    ] as Array<{ key: ScenarioHelpTopic; align: 'left' | 'right' }>
                  ).map((col) => (
                    <th
                      key={col.key}
                      className={`py-3 px-3.5 font-medium whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center gap-1 ${
                          col.align === 'right' ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        <span>{scenarioHelpCopy[col.key].label}</span>
                        <button
                          type="button"
                          onClick={() => toggleScenarioHelp(col.key)}
                          title={scenarioHelpCopy[col.key].body}
                          aria-label={`Explicar ${scenarioHelpCopy[col.key].label}`}
                          aria-expanded={openScenarioHelp === col.key}
                          className={`p-0.5 rounded transition-colors cursor-pointer ${
                            openScenarioHelp === col.key
                              ? 'text-teal-700 dark:text-teal-300'
                              : 'text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
                          }`}
                        >
                          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {scenarios.map((s) => {
                  const isActive = s.contracts === active.contracts && s.opsPerDay === active.opsPerDay;
                  const tier = s.scenarioLabel ?? s.healthLabel;
                  const reason = s.scenarioReason || (tier === 'Sadio' ? 'Equilibrado' : '');
                  const pctOfMesa = (s.contracts / maxC) * 100;
                  const { gradientBg, labelColor, reasonColor } = SCENARIO_ROW_STYLES[tier];

                  return (
                    <tr
                      key={`${s.contracts}-${s.opsPerDay}`}
                      onClick={() => onUpdateProfile({ preferredContracts: s.contracts, preferredOpsPerDay: s.opsPerDay })}
                      className={`cursor-pointer transition-colors ${gradientBg} ${
                        isActive ? 'ring-1 ring-inset ring-slate-900/25 dark:ring-white/30' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <div>
                          <span>
                            {s.contracts} {s.contracts === 1 ? 'contrato' : 'contratos'} · {s.opsPerDay} op/d
                          </span>
                          {s.contracts === ideal.contracts && s.opsPerDay === ideal.opsPerDay && (
                            <span className="ml-2 text-xs font-semibold text-teal-800 dark:text-teal-300">
                              (Ideal)
                            </span>
                          )}
                          {s.contracts === metrics.plan.maxContracts && (
                            <span className="ml-2 text-xs font-normal text-red-800 dark:text-red-300">
                              (Limite da mesa)
                            </span>
                          )}
                          {isActive && (
                            <span className="ml-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                              · Em uso
                            </span>
                          )}
                        </div>
                        <div className="text-[12.5px] font-normal font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatCompactPct(pctOfMesa)} da mesa · {s.contracts * s.opsPerDay} ct/dia
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatPts(s.ptsPerDayTarget, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatPts(s.ptsPerOpTarget, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatPts(s.ptsPerOpStop, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatBRL(s.totalPeriodCost)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatPct(s.ddRiskPctPerDay, 1)}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className={`font-semibold ${labelColor}`}>{tier}</span>
                      </td>
                      <td className={`py-2.5 px-3.5 text-xs leading-snug ${reasonColor}`}>
                        {reason}
                      </td>
                    </tr>
                  );
                })}

                {breachScenario && (
                  <tr
                    aria-label="Referência de quebra total da mesa em 1 operação"
                    className="border-t-2 border-red-300/80 dark:border-red-800/80 bg-gradient-to-r from-red-100/65 via-red-100/90 to-red-200/80 dark:from-red-950/55 dark:via-red-950/75 dark:to-red-900/65"
                  >
                    <td className="py-2.5 px-3.5 font-medium text-red-950 dark:text-red-100 whitespace-nowrap">
                      <div>
                        <span>
                          {breachScenario.contracts} {breachScenario.contracts === 1 ? 'contrato' : 'contratos'} · 1 op/d
                        </span>
                        <span className="ml-2 text-xs font-semibold text-red-800 dark:text-red-300">
                          (Quebra total)
                        </span>
                      </div>
                      <div className="text-[12.5px] font-normal font-mono tabular-nums text-red-900/80 dark:text-red-200/80">
                        100% mesa · s/ taxas: {formatPts(breachScenario.stopPtsNoFees, metrics.effectiveAsset)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-red-900/70 dark:text-red-200/70 whitespace-nowrap">
                      —
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-red-900/70 dark:text-red-200/70 whitespace-nowrap">
                      —
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-red-900 dark:text-red-200 whitespace-nowrap">
                      {formatPts(breachScenario.stopPts, metrics.effectiveAsset)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-red-950 dark:text-red-100 whitespace-nowrap">
                      <div>{formatBRL(breachScenario.costOneOp)}</div>
                      <div className="text-[11.5px] text-red-900/75 dark:text-red-200/75">1 op</div>
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-red-900 dark:text-red-200 whitespace-nowrap">
                      {formatPct(breachScenario.ddPct, 1)}
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <span className="font-bold text-red-800 dark:text-red-300">Quebra</span>
                    </td>
                    <td className="py-2.5 px-3.5 text-xs leading-snug text-red-950/90 dark:text-red-100/90">
                      Mão máx. ({breachScenario.contracts} ct) · 1 stop de {formatPts(breachScenario.stopPts, metrics.effectiveAsset)} zera o DD ({formatBRL(metrics.plan.drawdown, false)})
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Health Checklist & Evolution Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section
          aria-label="Checklist de saúde do plano"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Checklist de saúde
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mão ativa: {active.contracts} ct · {active.opsPerDay} op/d.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold font-mono tabular-nums border ${
                  allChecklistOk
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                    : checklistHeavyCount > 0
                      ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                }`}
              >
                {allChecklistOk ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : checklistHeavyCount > 0 ? (
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {allChecklistOk
                  ? `${checklistOkCount}/${checklist.length} OK`
                  : `${checklistOkCount}/${checklist.length} OK${checklistAttentionCount > 0 ? ` · ${checklistAttentionCount} Atenção` : ''}${checklistHeavyCount > 0 ? ` · ${checklistHeavyCount} Pesado` : ''}`}
              </span>
              {!allChecklistOk && (isCustomContracts || isCustomOps) && !isNegativeExpectancy && (
                <button
                  type="button"
                  onClick={() => onUpdateProfile({ preferredContracts: null, preferredOpsPerDay: null })}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-900 dark:hover:text-teal-100 cursor-pointer whitespace-nowrap"
                >
                  Usar ideal
                </button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {checklist.map((item) => (
              <li
                key={item.id}
                className={`py-2.5 flex items-start justify-between gap-4 ${
                  item.status === 'heavy'
                    ? '-mx-2 px-2 rounded-md bg-red-50/55 dark:bg-red-950/25'
                    : item.status === 'attention'
                      ? '-mx-2 px-2 rounded-md bg-amber-50/55 dark:bg-amber-950/25'
                      : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{item.label}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 leading-snug">{item.detail}</div>
                </div>
                {item.status === 'ok' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    OK
                  </span>
                ) : item.status === 'heavy' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400 shrink-0">
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    Pesado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    Atenção
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Etapas de evolução
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Escala pós-aprovação mantendo o mesmo risco.
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">1. Aprovação</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Meta da avaliação</div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatBRL(stage1)}
              </div>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">2. Consolidação (30%)</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Reserva na conta real</div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatBRL(stage2)}
              </div>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">3. Primeiro saque (40%)</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Líq. ({metrics.plan.payoutPct}%): {formatBRL(stage3 * (metrics.plan.payoutPct / 100))}
                </div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                {formatBRL(stage3)}
              </div>
            </div>
          </div>
          {metrics.daysToRecoverFee !== null && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              Retorno do investimento ({formatBRL(metrics.totalFee ?? metrics.plan.fee)}) pós-aprovação:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatNumber(metrics.daysToRecoverFee, 1)}d úteis
              </span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
});
