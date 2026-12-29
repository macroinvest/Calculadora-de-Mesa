import { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { AssetCode, PlanMetrics, TraderProfile } from '../types';
import {
  buildOperationalManagementPlan,
  buildProjectionCurve,
  buildScenarioMatrix,
  computeApprovalBusinessDays,
} from '../lib/calc';
import { formatBRL, formatDateBR, formatNumber, formatPct, formatPts } from '../lib/format';
import { ProjectionChart } from './ProjectionChart';
import { NumericInput } from './NumericInput';

interface RiskViewProps {
  metricsList: PlanMetrics[];
  selectedPlanId: string;
  recommendedPlanId: string;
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

export function RiskView({
  metricsList,
  selectedPlanId,
  recommendedPlanId,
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

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const effectiveStartDate = profile.startDate || todayIso;
  const effectiveApprovalDays = Math.max(1, Math.min(365, Math.round(profile.approvalDays || 30)));

  const calendarSummary = useMemo(
    () => computeApprovalBusinessDays(effectiveStartDate, effectiveApprovalDays),
    [effectiveStartDate, effectiveApprovalDays],
  );

  const mgmt = useMemo(
    () => (metrics ? buildOperationalManagementPlan(metrics, profile) : null),
    [metrics, profile],
  );

  const scenarios = useMemo(
    () => (metrics ? buildScenarioMatrix(metrics, profile) : []),
    [metrics, profile],
  );

  const curve = useMemo(
    () => (metrics ? buildProjectionCurve(metrics, profile) : []),
    [metrics, profile],
  );

  if (!metrics || !mgmt) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
        Nenhum plano cadastrado. Importe ou adicione uma mesa para calcular a gestão sadia.
      </div>
    );
  }

  const active = metrics.activeSetup;
  const maxC = metrics.plan.maxContracts || 1;
  const costKey =
    profile.asset === 'WDO'
      ? 'costPerContractWdo'
      : profile.asset === 'WIN'
        ? 'costPerContractWin'
        : 'costPerContractCustom';

  const stage1 = metrics.plan.target;
  const stage2 = metrics.plan.target * 0.3;
  const stage3 = metrics.plan.target * 0.4;

  const checklist = [
    {
      label: 'Expectativa matemática positiva',
      ok: metrics.isViable && profile.winRatePct > metrics.breakevenWinRatePct,
      detail: `Acerto ${formatPct(profile.winRatePct, 0)} vs equilíbrio ${formatPct(metrics.breakevenWinRatePct, 1)}`,
    },
    {
      label: 'Fôlego confortável no drawdown',
      ok: active.folegoDays >= 12,
      detail: `${formatNumber(active.folegoDays, 1)} dias consecutivos de stop (ideal ≥ 12)`,
    },
    {
      label: 'Risco diário controlado',
      ok: active.ddRiskPctPerDay <= 8,
      detail: `${formatPct(active.ddRiskPctPerDay, 1)} do drawdown por dia (ideal ≤ 8%)`,
    },
    {
      label: 'Alvo realista em pontos por operação',
      ok: active.isRealisticPts,
      detail: `${formatPts(active.ptsPerOpTarget, metrics.effectiveAsset)} brutos por operação`,
    },
    {
      label: 'Respeita o stop diário da mesa',
      ok: active.withinFirmDailyStop,
      detail: metrics.plan.dailyStop
        ? `${formatBRL(active.dailyStop)} vs limite ${formatBRL(metrics.plan.dailyStop)}`
        : 'Mesa sem stop diário informado (confirme no regulamento)',
    },
    {
      label: 'Drawdown seguro (sem trailing intradiário)',
      ok: metrics.plan.ddType !== 'Trailing Intradiário',
      detail: metrics.plan.ddType,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header & Plan Picker (starts with the Comparator's ideal plan) */}
      <section className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Gestão sadia do plano
            </h1>
            {canSeeComparator && isRecommendedPlan && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-md bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Plano indicado no Comparador
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            <strong className="text-slate-900 dark:text-slate-100">
              {metrics.plan.firm} — {metrics.plan.name}
            </strong>{' '}
            · Meta {formatBRL(metrics.plan.target, false)} · Stop Máx.{' '}
            {formatBRL(metrics.plan.drawdown, false)} · Investimento{' '}
            {formatBRL(metrics.plan.fee)} · Limite da mesa: {maxC} ct.
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          {canSeeComparator && !isRecommendedPlan && recommendedMetrics && (
            <button
              type="button"
              onClick={() => {
                onSelectPlan(recommendedMetrics.plan.id);
                onUpdateProfile({ preferredContracts: null, preferredOpsPerDay: null });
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
              onSelectPlan(e.target.value);
              onUpdateProfile({ preferredContracts: null, preferredOpsPerDay: null });
            }}
            aria-label="Selecionar plano para gestão de risco"
            className="w-full sm:w-auto max-w-full min-w-0 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            {metricsList.map((m) => (
              <option key={m.plan.id} value={m.plan.id}>
                {canSeeComparator && m.plan.id === recommendedPlanId ? '★ Indicado · ' : ''}
                {m.plan.firm} — {m.plan.name} (Meta {formatBRL(m.plan.target, false)})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onUpdateProfile({ preferredContracts: null, preferredOpsPerDay: null })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-4 h-4" aria-hidden="true" />
            Gestão automática
          </button>
        </div>
      </section>

      {/* 1. Parâmetros (first section right below plan header) */}
      <section
        aria-label="Configuração operacional"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Parâmetros</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ajuste sua estatística, prazo e início — o limite da mesa ({maxC} contratos) fica separado.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-2.5 py-1 rounded-md font-mono tabular-nums">
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            {calendarSummary.businessDays} dias úteis B3 · {calendarSummary.calendarDays}d corridos
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <label className="block">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Assertividade (%)</span>
            <NumericInput
              min={10}
              max={95}
              integer
              value={profile.winRatePct}
              onChange={(v) => onUpdateProfile({ winRatePct: v })}
              aria-label="Assertividade em porcentagem"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Payoff médio / op</span>
            <NumericInput
              min={0.5}
              max={5}
              step={0.1}
              value={profile.payoff}
              onChange={(v) => onUpdateProfile({ payoff: v })}
              aria-label="Payoff médio por operação (Gain para Risco)"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>
          <label className="block">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              Prazo p/ aprovação (dias)
            </span>
            <NumericInput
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
          </label>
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
          <label className="block">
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
          <label className="block">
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

        {/* Automatic B3 Business Days Breakdown + Quick Contract & Ops shortcuts */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
            <p className="leading-relaxed">
              <strong className="text-slate-800 dark:text-slate-200">
                Período ({formatDateBR(calendarSummary.startDate)} a {formatDateBR(calendarSummary.endDate)}):
              </strong>{' '}
              <strong className="font-mono text-teal-800 dark:text-teal-300">
                {calendarSummary.businessDays} dias úteis na B3
              </strong>
              {calendarSummary.holidays.length > 0 ? (
                <>
                  {' '}· Feriados B3 descontados ({calendarSummary.holidays.length}):{' '}
                  {calendarSummary.holidays
                    .map((h) => `${formatShortDayMonth(h.iso)} ${h.name}`)
                    .join(', ')}
                  .
                </>
              ) : (
                ' · Sem feriados B3 em dias úteis no período.'
              )}
            </p>
            {metrics.plan.maxDays && effectiveApprovalDays > metrics.plan.maxDays && (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                Atenção: o regulamento deste plano prevê prazo máximo de {metrics.plan.maxDays} dias corridos.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">Contratos:</span>
              {[1, 2, 3, Math.min(5, maxC)]
                .filter((v, i, a) => a.indexOf(v) === i && v <= maxC)
                .map((ct) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => onUpdateProfile({ preferredContracts: ct })}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      active.contracts === ct
                        ? 'bg-teal-700 border-teal-700 text-white dark:bg-teal-600 dark:border-teal-600'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {ct} ct
                  </button>
                ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">Ops/dia:</span>
              {[1, 2, 3].map((ops) => (
                <button
                  key={ops}
                  type="button"
                  onClick={() => onUpdateProfile({ preferredOpsPerDay: ops })}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    active.opsPerDay === ops
                      ? 'bg-teal-700 border-teal-700 text-white dark:bg-teal-600 dark:border-teal-600'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {ops} op/d
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Main Daily Management Table */}
      <section
        aria-label="Tabela de gestão diária"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Tabela de gestão diária — {metrics.plan.firm} {metrics.plan.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {metrics.effectiveDays} dias úteis na B3 ({formatDateBR(calendarSummary.startDate)} a{' '}
              {formatDateBR(calendarSummary.endDate)}), {formatPct(profile.winRatePct, 0)} de acerto, payoff{' '}
              {formatNumber(profile.payoff, 1)}:1 e {mgmt.opsPerDay}{' '}
              {mgmt.opsPerDay === 1 ? 'operação/dia' : 'operações/dia'}.
            </p>
          </div>
        </div>

        {mgmt.feesExceedStop && (
          <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              As taxas diárias ({formatBRL(mgmt.dailyCostRt)}) superam o stop líquido ({formatBRL(mgmt.dailyLossNet)}). Reduza os contratos ou operações/dia.
            </span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-semibold">Regra de gestão</th>
                <th className="py-3 px-5 font-semibold">Na tela (Bruto) / Líquido</th>
                <th className="py-3 px-5 font-semibold">Execução prática no dia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {/* 1. Meta de gain diário */}
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                  Meta de gain diário
                </td>
                <td className="py-3.5 px-5 align-top whitespace-nowrap">
                  <div className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                    {formatBRL(mgmt.dailyGainGross)} <span className="text-xs font-normal">bruto</span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBRL(mgmt.dailyGainNet)} líquido (+{formatBRL(mgmt.dailyCostRt)} taxas)
                  </div>
                </td>
                <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                  {formatBRL(mgmt.noPartial.cashPerOpTargetGross)} bruto ({formatBRL(mgmt.noPartial.cashPerOpTargetNet)} líquido) por operação em {mgmt.opsPerDay} op/dia. Com {formatNumber(metrics.daysGain, 1)} dias de gain no período, fecha exatamente na meta líquida de {formatBRL(metrics.plan.target)}.
                </td>
              </tr>

              {/* 2. Limite de perda diário */}
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100 align-top">
                  Limite de perda diário
                </td>
                <td className="py-3.5 px-5 align-top whitespace-nowrap">
                  <div className="text-base font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                    {formatBRL(mgmt.dailyLossGross)} <span className="text-xs font-normal">bruto</span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatBRL(mgmt.dailyLossNet)} líquido (-{formatBRL(mgmt.dailyCostRt)} taxas)
                  </div>
                </td>
                <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                  Stop bruto de {formatBRL(mgmt.noPartial.cashPerOpStopGross)} por operação para que, somando as taxas, sua perda real não passe de {formatBRL(mgmt.dailyLossNet)}/dia ({formatPct(mgmt.ddRiskPctPerDay, 1)} do Stop Máx. · {formatNumber(mgmt.folegoDays, 1)} stops de fôlego).
                  {mgmt.firmDailyStop ? ` Limite diário da mesa: ${formatBRL(mgmt.firmDailyStop)}.` : ''}
                </td>
              </tr>

              {/* 3. X contratos por operação de mão cheia sem parcial */}
              <tr>
                <td className="py-3.5 px-5 align-top">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {mgmt.noPartial.contracts}{' '}
                    {mgmt.noPartial.contracts === 1 ? 'contrato' : 'contratos'} por operação de mão cheia sem parcial
                  </div>
                </td>
                <td className="py-3.5 px-5 align-top whitespace-nowrap">
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {mgmt.noPartial.contracts} ct
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Saída única no alvo
                  </div>
                </td>
                <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                  Alvo bruto:{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    +{formatPts(mgmt.noPartial.ptsPerOpTarget, metrics.effectiveAsset)}
                  </strong>{' '}
                  · Stop bruto:{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    -{formatPts(mgmt.noPartial.ptsPerOpStop, metrics.effectiveAsset)}
                  </strong>{' '}
                  ({mgmt.noPartial.opsPerDay} op/dia · taxas {formatBRL(mgmt.noPartial.dailyCostRt)}/dia).
                </td>
              </tr>

              {/* 4. X contratos de mão cheia com parcial */}
              <tr>
                <td className="py-3.5 px-5 align-top">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {mgmt.withPartial.available
                      ? `${mgmt.withPartial.contracts} contratos de mão cheia com parcial`
                      : 'Mão cheia com parcial'}
                  </div>
                </td>
                <td className="py-3.5 px-5 align-top whitespace-nowrap">
                  {mgmt.withPartial.available ? (
                    <>
                      <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {mgmt.withPartial.contracts} ct
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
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
                <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed align-top">
                  {mgmt.withPartial.available ? (
                    <>
                      1ª saída (parcial):{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                        {mgmt.withPartial.partialPlan.partialContracts} ct em +
                        {formatPts(mgmt.withPartial.partialPlan.partialPts, metrics.effectiveAsset)}
                      </strong>{' '}
                      ({formatBRL(mgmt.withPartial.partialPlan.partialCash)}) · Mão final:{' '}
                      <strong className="font-mono text-teal-700 dark:text-teal-400">
                        {mgmt.withPartial.partialPlan.runnerContracts} ct em +
                        {formatPts(
                          mgmt.withPartial.partialPlan.runnerPtsNeeded,
                          metrics.effectiveAsset,
                        )}
                      </strong>{' '}
                      · Stop bruto:{' '}
                      <strong className="font-mono text-slate-900 dark:text-slate-100">
                        -{formatPts(mgmt.withPartial.partialPlan.stopPts, metrics.effectiveAsset)}
                      </strong>
                      .
                    </>
                  ) : (
                    'Esta mesa permite no máximo 1 contrato, impossibilitando saída parcial.'
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Compact partial protection summary strip */}
        {mgmt.withPartial.available && (
          <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400">1ª saída garante: </span>
              <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                +{formatBRL(mgmt.withPartial.partialPlan.partialCash)} brutos
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Se voltar após a parcial: </span>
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
                ({profile.moveStopToBreakeven ? 'stop no 0×0' : 'stop cheio no restante'})
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Gain médio / Stop bruto: </span>
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {formatPts(mgmt.withPartial.partialPlan.weightedAvgWinPts, metrics.effectiveAsset)} /{' '}
                {formatPts(mgmt.withPartial.partialPlan.stopPts, metrics.effectiveAsset)}
              </strong>
            </div>
          </div>
        )}
      </section>

      {/* 3. KPI Row + Projection Chart */}
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Meta/dia (na tela)</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {formatBRL(mgmt.dailyGainGross)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Líq. {formatBRL(mgmt.dailyGainNet)} · {formatNumber(metrics.daysGain, 1)}d
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Stop/dia (na tela)</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
              {formatBRL(mgmt.dailyLossGross)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Líq. {formatBRL(mgmt.dailyLossNet)} · {formatPct(active.ddRiskPctPerDay, 1)} DD
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Alvo por operação</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatPts(active.ptsPerOpTarget, metrics.effectiveAsset)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {active.contracts} ct · {active.opsPerDay} op/d ({active.healthLabel})
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Fôlego no drawdown</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatNumber(active.folegoDays, 1)} stops
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              DD {formatBRL(metrics.plan.drawdown, false)}
            </div>
          </div>
        </div>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Curva de projeção ({metrics.effectiveDays} dias úteis)
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Expectativa diária: {formatBRL(metrics.expectancyPerDay)} · Emolumentos no período: {formatBRL(active.totalPeriodCost)}
            </span>
          </div>
          <ProjectionChart
            points={curve}
            target={metrics.plan.target}
            drawdown={metrics.plan.drawdown}
          />
        </section>
      </div>

      {/* Scenarios Table: Low Contracts vs Firm Limit */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Cenários: poucos contratos vs. limite da mesa
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Clique em um cenário para testá-lo imediatamente nos indicadores acima.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto table-scroll">
            <table className="w-full text-sm border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-left font-medium">Configuração</th>
                  <th className="py-3 px-4 text-right font-medium">Pts / dia</th>
                  <th className="py-3 px-4 text-right font-medium">Pts / op (gain)</th>
                  <th className="py-3 px-4 text-right font-medium">Pts / op (stop)</th>
                  <th className="py-3 px-4 text-right font-medium">Custos período</th>
                  <th className="py-3 px-4 text-right font-medium">% DD / dia</th>
                  <th className="py-3 px-4 text-left font-medium">Classificação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {scenarios.map((s) => {
                  const isActive = s.contracts === active.contracts && s.opsPerDay === active.opsPerDay;
                  return (
                    <tr
                      key={`${s.contracts}-${s.opsPerDay}`}
                      onClick={() => onUpdateProfile({ preferredContracts: s.contracts, preferredOpsPerDay: s.opsPerDay })}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        isActive ? 'bg-teal-50/60 dark:bg-teal-950/30' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {s.contracts} {s.contracts === 1 ? 'contrato' : 'contratos'} · {s.opsPerDay} op/d
                        {s.contracts === metrics.plan.maxContracts && (
                          <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-400">
                            (Limite da mesa)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatPts(s.ptsPerDayTarget, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatPts(s.ptsPerOpTarget, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatPts(s.ptsPerOpStop, metrics.effectiveAsset)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatBRL(s.totalPeriodCost)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatPct(s.ddRiskPctPerDay, 1)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-medium ${
                            s.healthLabel === 'Sadio'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : s.healthLabel === 'Pesado'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {s.healthLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Health Checklist & Evolution Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Checklist de saúde do plano
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {checklist.map((item) => (
              <li key={item.label} className="py-2.5 flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{item.label}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{item.detail}</div>
                </div>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 shrink-0">
                    {metrics.plan.ddType === 'Trailing Intradiário' && item.label.includes('Drawdown') ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Atenção
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Etapas e metas de evolução
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Referência pós-aprovação para escalar com segurança mantendo o mesmo risco.
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Etapa 1 — Aprovação</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Meta integral da avaliação</div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatBRL(stage1)}
              </div>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Etapa 2 — Consolidação (30%)</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Reserva inicial e validação na conta real</div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatBRL(stage2)}
              </div>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Etapa 3 — Primeiro saque (40%)</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Líquido estimado com repasse de {metrics.plan.payoutPct}%:{' '}
                  {formatBRL(stage3 * (metrics.plan.payoutPct / 100))}
                </div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                {formatBRL(stage3)}
              </div>
            </div>
          </div>
          {metrics.daysToRecoverFee !== null && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              Estimativa para recuperar a taxa do teste ({formatBRL(metrics.plan.fee)}) após aprovado:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatNumber(metrics.daysToRecoverFee, 1)} dias úteis
              </span>
              .
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
