import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AssetCode,
  DrawdownType,
  IdealPlusClosestResult,
  LeverageRangeRecommendation,
  PlanMetrics,
  ProfileIncoherence,
  PropPlan,
  TraderProfile,
  TraderStage,
  Verdict,
} from '../types';
import { formatBRL, formatNumber, formatPct, formatPts, safeExternalUrl } from '../lib/format';
import { NumericInput } from './NumericInput';

interface ComparatorViewProps {
  metricsList: PlanMetrics[];
  leverageRange: LeverageRangeRecommendation;
  idealPlusClosest: IdealPlusClosestResult;
  profileIncoherence: ProfileIncoherence | null;
  profile: TraderProfile;
  onUpdateProfile: (patch: Partial<TraderProfile>) => void;
  compareIds: string[];
  onToggleCompare: (id: string) => void;
  onReplaceCompare: (ids: string[]) => void;
  onOpenRisk: (id: string) => void;
  onEditPlan: (plan: PropPlan) => void;
  onDeletePlan: (id: string) => void;
  onNewPlan: () => void;
}

type StepKey = 1 | 2 | 3 | 4;
type SortKey = 'score' | 'leverage' | 'costPer1k' | 'targetDd' | 'folego' | 'dailyTarget' | 'fee' | 'payout';

function VerdictText({ verdict }: { verdict: Verdict }) {
  if (verdict === 'Vale a Pena') {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Vale a Pena
      </span>
    );
  }
  if (verdict === 'Arriscado') {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Arriscado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Avaliar
    </span>
  );
}

const STAGE_OPTIONS: Array<{ key: TraderStage; title: string; subtitle: string }> = [
  {
    key: 'estudo',
    title: 'Em estudo / validação',
    subtitle: 'Ainda ajustando o operacional. Planos Sem Prazo evitam pressão e custo alto.',
  },
  {
    key: 'consistente',
    title: 'Consistente',
    subtitle: 'Já segue plano e risco. Equilíbrio entre alavancagem, custo e prazo.',
  },
  {
    key: 'profissional',
    title: 'Profissional e lucrativo',
    subtitle: 'Já gera lucro regular. Simulador Remunerado evita perder tempo na avaliação.',
  },
];

const STEPS: Array<{ key: StepKey; label: string }> = [
  { key: 1, label: '1. Como opera hoje' },
  { key: 2, label: '2. Expectativas' },
  { key: 3, label: '3. Faixa ideal' },
  { key: 4, label: '4. Planos do mercado' },
];

export function ComparatorView({
  metricsList,
  leverageRange,
  idealPlusClosest: curated,
  profileIncoherence: incoherence,
  profile,
  onUpdateProfile,
  compareIds,
  onToggleCompare,
  onReplaceCompare,
  onOpenRisk,
  onEditPlan,
  onDeletePlan,
  onNewPlan,
}: ComparatorViewProps) {
  const [step, setStep] = useState<StepKey>(1);
  const [rangeFilterMode, setRangeFilterMode] = useState<'curated' | 'range' | 'all'>('curated');
  const [search, setSearch] = useState('');
  const [firmFilter, setFirmFilter] = useState('ALL');
  const [ddFilter, setDdFilter] = useState<'ALL' | DrawdownType>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('score');
  const [onlyPriced, setOnlyPriced] = useState(false);

  const firms = useMemo(
    () => Array.from(new Set(metricsList.map((m) => m.plan.firm))).sort(),
    [metricsList],
  );

  const inRangeList = useMemo(
    () =>
      metricsList
        .filter(
          (m) =>
            m.plan.drawdown >= leverageRange.minDrawdown &&
            m.plan.drawdown <= leverageRange.maxDrawdown,
        )
        .sort((a, b) => b.mesaLabScore - a.mesaLabScore),
    [metricsList, leverageRange],
  );

  const curatedIdSet = useMemo(
    () => new Set(curated.combined.map((m) => m.plan.id)),
    [curated],
  );

  const closestFeeDiffById = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const entry of curated.closestByFee) {
      map.set(entry.metrics.plan.id, entry.feeDiff);
    }
    return map;
  }, [curated]);

  const formatFeeDelta = (diff: number | null): string => {
    if (diff === null) return 'valor próximo';
    if (Math.abs(diff) < 0.01) return 'mesmo valor';
    return diff > 0 ? `+${formatBRL(diff)}` : `-${formatBRL(Math.abs(diff))}`;
  };

  const belowRangeCount = useMemo(
    () => metricsList.filter((m) => m.plan.drawdown < leverageRange.minDrawdown).length,
    [metricsList, leverageRange],
  );

  const aboveRangeCount = useMemo(
    () => metricsList.filter((m) => m.plan.drawdown > leverageRange.maxDrawdown).length,
    [metricsList, leverageRange],
  );

  const getRangeTag = (plan: PropPlan): { label: string; tone: 'ideal' | 'low' | 'high' | 'extreme' } => {
    if (profile.currentCapital && profile.currentCapital > 0 && plan.drawdown > profile.currentCapital * 8) {
      return { label: 'Salto excessivo', tone: 'extreme' };
    }
    if (plan.drawdown >= leverageRange.minDrawdown && plan.drawdown <= leverageRange.maxDrawdown) {
      return { label: 'Na faixa ideal', tone: 'ideal' };
    }
    if (plan.drawdown < leverageRange.minDrawdown) {
      return { label: 'Abaixo da faixa', tone: 'low' };
    }
    return { label: 'Acima da faixa', tone: 'high' };
  };

  const hiddenByRange = useMemo(() => {
    if (rangeFilterMode !== 'range') return [];
    const counts = new Map<string, number>();
    for (const m of metricsList) {
      const outside =
        m.plan.drawdown < leverageRange.minDrawdown || m.plan.drawdown > leverageRange.maxDrawdown;
      if (outside) {
        counts.set(m.plan.firm, (counts.get(m.plan.firm) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [metricsList, rangeFilterMode, leverageRange]);

  const recommendation = curated.ideal;

  const filtered = useMemo(() => {
    const normalizeText = (s: string) =>
      s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = normalizeText(search.trim());
    const list = metricsList.filter((m) => {
      if (rangeFilterMode === 'curated') {
        if (!curatedIdSet.has(m.plan.id)) return false;
      } else if (rangeFilterMode === 'range') {
        const inside =
          m.plan.drawdown >= leverageRange.minDrawdown &&
          m.plan.drawdown <= leverageRange.maxDrawdown;
        if (!inside) return false;
      }
      if (firmFilter !== 'ALL' && m.plan.firm !== firmFilter) return false;
      if (ddFilter !== 'ALL' && m.plan.ddType !== ddFilter) return false;
      if (onlyPriced && (m.plan.fee === null || m.plan.fee === undefined)) return false;
      if (q) {
        const hay = normalizeText(
          `${m.plan.firm} ${m.plan.name} ${m.plan.category ?? ''} ${m.plan.coupon ?? ''} ${m.plan.asset}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const idealId = curated.ideal?.plan.id;

    return list.sort((a, b) => {
      if (rangeFilterMode === 'curated' && sortBy === 'score' && idealId) {
        if (a.plan.id === idealId) return -1;
        if (b.plan.id === idealId) return 1;
      }
      switch (sortBy) {
        case 'leverage':
          return (b.leverageMultiple ?? -1) - (a.leverageMultiple ?? -1);
        case 'costPer1k':
          return (a.costPer1kDd ?? Infinity) - (b.costPer1kDd ?? Infinity);
        case 'targetDd':
          return a.targetToDdRatio - b.targetToDdRatio;
        case 'folego':
          return b.setup.folegoDays - a.setup.folegoDays;
        case 'dailyTarget':
          return a.exactDailyTarget - b.exactDailyTarget;
        case 'fee':
          return (a.totalFee ?? a.plan.fee ?? Infinity) - (b.totalFee ?? b.plan.fee ?? Infinity);
        case 'payout':
          return b.plan.payoutPct - a.plan.payoutPct;
        case 'score':
        default:
          return b.mesaLabScore - a.mesaLabScore;
      }
    });
  }, [metricsList, rangeFilterMode, curatedIdSet, curated.ideal, leverageRange, search, firmFilter, ddFilter, sortBy, onlyPriced]);

  const compared = useMemo(
    () =>
      compareIds
        .map((id) => metricsList.find((m) => m.plan.id === id))
        .filter((m): m is PlanMetrics => Boolean(m))
        .slice(0, 4),
    [compareIds, metricsList],
  );

  const bestLeverage = Math.max(...compared.map((c) => c.leverageMultiple ?? -1));
  const bestCostPer1k = Math.min(...compared.map((c) => c.costPer1kDd ?? Infinity));
  const bestTargetDd = Math.min(...compared.map((c) => c.targetToDdRatio));
  const bestFolego = Math.max(...compared.map((c) => c.setup.folegoDays));
  const bestPayout = Math.max(...compared.map((c) => c.plan.payoutPct));
  const bestRecover = Math.min(...compared.map((c) => c.daysToRecoverFee ?? Infinity));
  const bestFee = Math.min(...compared.map((c) => c.totalFee ?? c.plan.fee ?? Infinity));

  const markMesaIdealVisited = () => {
    if (!profile.completedMesaIdeal) {
      onUpdateProfile({ completedMesaIdeal: true });
    }
  };

  const goToPlans = (mode: 'curated' | 'range' | 'all') => {
    markMesaIdealVisited();
    setRangeFilterMode(mode);
    let pool: string[];
    if (mode === 'curated' && curated.combined.length > 0) {
      pool = curated.combined.map((m) => m.plan.id);
    } else if (mode === 'range' && inRangeList.length > 0) {
      pool = inRangeList.slice(0, 4).map((m) => m.plan.id);
    } else {
      pool = [...metricsList]
        .sort((a, b) => b.mesaLabScore - a.mesaLabScore)
        .slice(0, 4)
        .map((m) => m.plan.id);
    }
    if (pool.length > 0) onReplaceCompare(pool);
    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Scale helper for the visual range bar in Step 3 (0 to max catalog DD)
  const scaleMax = Math.max(25000, ...metricsList.map((m) => m.plan.drawdown));
  const pctPos = (value: number) => Math.max(0, Math.min(100, (value / scaleMax) * 100));

  const stageLabel =
    profile.traderStage === 'estudo'
      ? 'Em estudo'
      : profile.traderStage === 'profissional'
        ? 'Profissional'
        : 'Consistente';

  return (
    <div className="space-y-6">
      {/* Guided 4-Step Progress Bar */}
      <nav
        aria-label="Etapas do diagnóstico"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          {STEPS.map((s) => {
            const active = step === s.key;
            const done = step > s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  if (s.key === 4) {
                    goToPlans('curated');
                  } else {
                    if (s.key === 3) markMesaIdealVisited();
                    setStep(s.key);
                  }
                }}
                aria-current={active ? 'step' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : done
                      ? 'bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {done && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                {s.label}
              </button>
            );
          })}
        </div>

        {step < 4 && (
          <button
            type="button"
            onClick={() => goToPlans('all')}
            className="text-xs font-medium text-slate-500 hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap"
          >
            Ir direto aos planos →
          </button>
        )}
      </nav>

      {/* STEP 1 — Trader Today */}
      {step === 1 && (
        <section
          aria-label="Passo 1: Como você opera hoje"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-8"
        >
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              Passo 1 de 4 · Diagnóstico atual
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Como você opera hoje?
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Antes de olhar qualquer mesa, precisamos entender sua realidade atual para recomendar uma alavancagem saudável (regra dos 3×) e o formato ideal para o seu momento.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Margem / capital que opera hoje (R$)
              </span>
              <input
                type="number"
                min={100}
                step={500}
                placeholder="Ex: 1000"
                value={profile.currentCapital ?? ''}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  onUpdateProfile({ currentCapital: v && v > 0 ? v : null });
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1">
                Usado para calcular seu salto seguro (ideal ~3×).
              </span>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Contratos que opera hoje
              </span>
              <input
                type="number"
                min={1}
                max={100}
                placeholder="Ex: 1"
                value={profile.currentContracts ?? ''}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  onUpdateProfile({
                    currentContracts: v && v > 0 ? Math.min(100, Math.round(v)) : null,
                  });
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Ativo que você opera
              </span>
              <select
                value={profile.asset}
                onChange={(e) => onUpdateProfile({ asset: e.target.value as AssetCode })}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                <option value="WDO">WDO · Dólar / B3 (R$ 10/pt)</option>
                <option value="WIN">WIN · Índice / B3 (R$ 0,20/pt)</option>
                <option value="CUSTOM">Personalizado</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Sua assertividade atual (%)
              </span>
              <NumericInput
                min={10}
                max={95}
                step={1}
                integer
                value={profile.winRatePct}
                onChange={(v) => onUpdateProfile({ winRatePct: v })}
                aria-label="Assertividade em porcentagem"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Seu payoff médio (Gain : 1)
              </span>
              <NumericInput
                min={0.5}
                max={5}
                step={0.1}
                value={profile.payoff}
                onChange={(v) => onUpdateProfile({ payoff: v })}
                aria-label="Payoff Gain para Risco"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>
          </div>

          <div className="space-y-3">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Qual seu comportamento e momento operacional hoje?
            </span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {STAGE_OPTIONS.map((opt) => {
                const active = profile.traderStage === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onUpdateProfile({ traderStage: opt.key, completedMesaIdeal: true })}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'border-teal-700 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          active ? 'text-teal-900 dark:text-teal-200' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {opt.title}
                      </span>
                      {active && <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                      {opt.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              Continuar para expectativas
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 2 — Expectations & Goals */}
      {step === 2 && (
        <section
          aria-label="Passo 2: Suas expectativas e objetivos"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-8"
        >
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              Passo 2 de 4 · Expectativas e vontades
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              O que você busca na mesa proprietária?
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Defina seu prazo confortável, quantos contratos pretende operar e o retorno mensal desejado. Validamos automaticamente se os números fazem sentido juntos.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Prazo p/ aprovação (dias úteis)
              </span>
              <NumericInput
                min={5}
                max={60}
                step={1}
                integer
                value={profile.businessDays}
                onChange={(v) => onUpdateProfile({ businessDays: v })}
                aria-label="Dias úteis para avaliação"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-1">
                Ex.: 22 dias úteis ≈ 1 mês de pregões.
              </span>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Contratos que gostaria de operar
              </span>
              <input
                type="number"
                min={1}
                max={100}
                placeholder="Ex: 3"
                value={profile.desiredContracts ?? ''}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  onUpdateProfile({
                    desiredContracts: v && v > 0 ? Math.min(100, Math.round(v)) : null,
                  });
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Rendimento mensal desejado (R$)
              </span>
              <input
                type="number"
                min={500}
                step={500}
                placeholder="Ex: 3000"
                value={profile.monthlyIncomeGoal ?? ''}
                onChange={(e) => {
                  const v = e.target.value ? Number(e.target.value) : null;
                  onUpdateProfile({ monthlyIncomeGoal: v && v > 0 ? v : null });
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Atalhos rápidos:</span>
            {[
              { label: 'Iniciante (1–2 ct · R$ 1.500/mês)', cur: 1, des: 2, inc: 1500 },
              { label: 'Intermediário (2–4 ct · R$ 4.000/mês)', cur: 2, des: 4, inc: 4000 },
              { label: 'Avançado (5–10 ct · R$ 10.000/mês)', cur: 5, des: 10, inc: 10000 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  onUpdateProfile({
                    currentContracts: profile.currentContracts ?? preset.cur,
                    desiredContracts: preset.des,
                    monthlyIncomeGoal: preset.inc,
                  })
                }
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {incoherence && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/30 px-4 py-3 text-xs text-red-800 dark:text-red-300"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                <p className="leading-relaxed">{incoherence.message}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onUpdateProfile({ monthlyIncomeGoal: incoherence.suggestedIncome })}
                  className="px-2.5 py-1.5 rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 font-medium hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer whitespace-nowrap"
                >
                  Ajustar meta p/ {formatBRL(incoherence.suggestedIncome, false)}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProfile({
                      desiredContracts: incoherence.suggestedContracts,
                      currentContracts: Math.min(profile.currentContracts ?? incoherence.suggestedContracts, incoherence.suggestedContracts),
                    })
                  }
                  className="px-2.5 py-1.5 rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-800 dark:text-red-200 font-medium hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer whitespace-nowrap"
                >
                  Ajustar p/ {incoherence.suggestedContracts} ct
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Voltar
            </button>
            <button
              type="button"
              onClick={() => {
                markMesaIdealVisited();
                setStep(3);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              Calcular minha faixa ideal
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 3 — Recommended Leverage Range (BEFORE showing market plans!) */}
      {step === 3 && (
        <section
          aria-label="Passo 3: Faixa ideal de alavancagem"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-8"
        >
          <div className="space-y-2 max-w-3xl">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              Passo 3 de 4 · Diagnóstico de alavancagem (olhando para o Stop Máximo da mesa)
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-slate-50">
              {formatBRL(leverageRange.minDrawdown, false)} a {formatBRL(leverageRange.maxDrawdown, false)}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {leverageRange.basisLabel} · <strong>{leverageRange.multiplierLabel}</strong> · Alvo central:{' '}
              <span className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                {formatBRL(leverageRange.idealDrawdown, false)}
              </span>{' '}
              de Stop Máximo (Drawdown).
            </p>
          </div>

          {/* Visual Range Position vs Market Catalog */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span className="whitespace-nowrap shrink-0">R$ 1.000</span>
              <span className="text-center text-teal-700 dark:text-teal-400 font-sans font-medium">
                Sua faixa saudável ({inRangeList.length} {inRangeList.length === 1 ? 'plano' : 'planos'} no catálogo)
              </span>
              <span className="whitespace-nowrap shrink-0">{formatBRL(scaleMax, false)}</span>
            </div>
            <div className="relative h-6 rounded-lg bg-slate-100 dark:bg-slate-800">
              {/* Coordinate frame inset keeps edge markers and band aligned without clipping */}
              <div className="absolute inset-y-0 left-2 right-2">
                {/* Highlighted ideal range */}
                <div
                  className="absolute inset-y-0 bg-teal-600/25 dark:bg-teal-400/25 border-x-2 border-teal-700 dark:border-teal-400"
                  style={{
                    left: `${pctPos(leverageRange.minDrawdown)}%`,
                    width: `${Math.max(4, pctPos(leverageRange.maxDrawdown) - pctPos(leverageRange.minDrawdown))}%`,
                  }}
                />
                {/* Market plan markers */}
                {metricsList.map((m) => {
                  const inside =
                    m.plan.drawdown >= leverageRange.minDrawdown &&
                    m.plan.drawdown <= leverageRange.maxDrawdown;
                  return (
                    <span
                      key={m.plan.id}
                      title={`${m.plan.firm} — ${m.plan.name} (DD ${formatBRL(m.plan.drawdown, false)})`}
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full ${
                        inside
                          ? 'w-3 h-3 bg-teal-700 dark:bg-teal-300 ring-2 ring-white dark:ring-slate-900 z-10'
                          : 'w-2 h-2 bg-slate-400/70 dark:bg-slate-500/70'
                      }`}
                      style={{ left: `${pctPos(m.plan.drawdown)}%` }}
                    />
                  );
                })}
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cada ponto representa uma mesa do catálogo: <strong className="text-slate-700 dark:text-slate-300">{inRangeList.length} dentro da faixa</strong>, {belowRangeCount} abaixo e {aboveRangeCount} acima (evitando saltos excessivos).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Por que essa faixa?
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {leverageRange.explanation}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Formato recomendado
              </div>
              <div className="text-sm font-semibold text-teal-800 dark:text-teal-300">
                {leverageRange.recommendedFormatLabel}
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {leverageRange.formatExplanation}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Critério de ordenação
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                No próximo passo mostramos os planos <strong>do melhor para o pior</strong>, priorizando quanto de <strong>margem você recebe por cada R$ 1 pago</strong>, risco diário saudável e aderência ao seu momento.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Ajustar expectativas
            </button>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => goToPlans('all')}
                className="px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Ver todo o mercado ({metricsList.length})
              </button>
              <button
                type="button"
                onClick={() => goToPlans('curated')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
              >
                {curated.closestByFee.length > 0
                  ? `Ver ideal + ${curated.closestByFee.length} por valor (${curated.combined.length})`
                  : `Ver planos na faixa (${inRangeList.length})`}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* STEP 4 — Ranked Market Plans (Best to Worst) */}
      {step === 4 && (
        <div className="space-y-8">
          {/* Compact Diagnostic Summary Strip */}
          <section
            aria-label="Resumo do seu perfil"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-600 dark:text-slate-400">
              <span>
                Faixa ideal:{' '}
                <strong className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {formatBRL(leverageRange.minDrawdown, false)} – {formatBRL(leverageRange.maxDrawdown, false)}
                </strong>
              </span>
              <span>
                Momento: <strong className="text-slate-900 dark:text-slate-100">{stageLabel}</strong>
              </span>
              <span>
                Operacional:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPct(profile.winRatePct, 0)} · {formatNumber(profile.payoff, 1)}:1 · {profile.businessDays}d
                </strong>
              </span>
              {profile.currentCapital && (
                <span>
                  Margem atual:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBRL(profile.currentCapital, false)}
                  </strong>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Refazer perguntas
            </button>
          </section>

          {/* Best Plan Hero */}
          {recommendation && (
            <section
              aria-label="Melhor plano encontrado"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6"
            >
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                <div className="space-y-2 max-w-2xl">
                  <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                    #1 Melhor escolha {inRangeList.length > 0 ? 'na sua faixa de alavancagem' : 'no catálogo'} · {recommendation.planFormatLabel}
                  </p>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                    {recommendation.plan.firm} — {recommendation.plan.name}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {recommendation.verdictReasons.join(' · ')}. Confira sempre as letras miúdas do regulamento oficial antes de concluir a compra.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-6 shrink-0">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 text-left">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {recommendation.activationFee > 0 ? 'Total c/ ativação' : 'Taxa atual'}
                      </div>
                      <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatBRL(recommendation.totalFee ?? recommendation.plan.fee)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Alavancagem</div>
                      <div className="text-lg font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                        {recommendation.leverageMultiple !== null
                          ? `${formatNumber(recommendation.leverageMultiple, 1)}x`
                          : 'N/I'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Stop Máx. (DD)</div>
                      <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatBRL(recommendation.plan.drawdown, false)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Plano sadio</div>
                      <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {recommendation.setup.contracts} ct · {recommendation.setup.opsPerDay} op/d
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenRisk(recommendation.plan.id)}
                    className="px-4 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Abrir gestão
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Side-by-Side Comparison Matrix */}
          <section aria-label="Comparação lado a lado" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Comparação lado a lado ({compared.length}/4 planos)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Marque até 4 planos na tabela abaixo para destacar o vencedor em cada critério.
                </p>
              </div>
            </div>

            {compared.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Selecione até 4 planos na tabela abaixo usando a caixa de comparação.
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="md:hidden px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                  Deslize lateralmente para comparar os planos →
                </div>
                <div className="overflow-x-auto table-scroll">
                  <table className="w-full text-sm border-collapse min-w-[680px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                        <th className="text-left py-3 px-4 font-medium text-xs text-slate-500 dark:text-slate-400 w-52">
                          Critério de decisão
                        </th>
                        {compared.map((c) => {
                          const isIdealCol = c.plan.id === curated.ideal?.plan.id;
                          const closestDiff = closestFeeDiffById.get(c.plan.id);
                          const isClosestCol = closestFeeDiffById.has(c.plan.id);
                          return (
                            <th key={c.plan.id} className="text-left py-3 px-4 align-top">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="text-xs font-normal text-slate-500 dark:text-slate-400">
                                    {c.plan.firm}
                                  </div>
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {c.plan.name}
                                  </div>
                                  {isIdealCol && (
                                    <div className="text-[11px] font-medium text-teal-700 dark:text-teal-400 mt-0.5">
                                      Plano ideal
                                    </div>
                                  )}
                                  {!isIdealCol && isClosestCol && (
                                    <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-400 mt-0.5">
                                      Valor próximo ({formatFeeDelta(closestDiff ?? null)})
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onToggleCompare(c.plan.id)}
                                  aria-label={`Remover ${c.plan.firm} ${c.plan.name} da comparação`}
                                  className="text-xs text-slate-400 hover:text-red-600 dark:hover:text-red-400 px-1.5 py-0.5 cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Veredicto</td>
                        {compared.map((c) => (
                          <td key={c.plan.id} className="py-2.5 px-4">
                            <VerdictText verdict={c.verdict} />
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Taxa do teste</td>
                        {compared.map((c) => {
                          const total = c.totalFee ?? c.plan.fee;
                          const win = total !== null && total === bestFee;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {formatBRL(total)}
                              {c.plan.coupon && (
                                <span className="ml-2 text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                                  ({c.plan.coupon})
                                </span>
                              )}
                              {c.activationFee > 0 && (
                                <span className="block text-[11px] font-sans font-normal text-amber-700 dark:text-amber-400">
                                  incl. ativação {formatBRL(c.activationFee, false)}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Alavancagem (Margem / Taxa)</td>
                        {compared.map((c) => {
                          const win =
                            c.leverageMultiple !== null &&
                            Math.abs(c.leverageMultiple - bestLeverage) < 0.05;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {c.leverageMultiple !== null
                                ? `${formatNumber(c.leverageMultiple, 1)}x`
                                : 'N/I'}
                              <span className="block text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                                {c.fit.capitalRatio !== null
                                  ? `${formatNumber(c.fit.capitalRatio, 1)}x do seu capital`
                                  : `DD ${formatBRL(c.plan.drawdown, false)}`}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Custo / R$ 1.000 de DD</td>
                        {compared.map((c) => {
                          const win = c.costPer1kDd !== null && Math.abs(c.costPer1kDd - bestCostPer1k) < 0.01;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {formatBRL(c.costPer1kDd)}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Formato</td>
                        {compared.map((c) => (
                          <td key={c.plan.id} className="py-2.5 px-4 text-slate-900 dark:text-slate-100 text-xs font-medium">
                            {c.planFormatLabel}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Meta / Drawdown</td>
                        {compared.map((c) => {
                          const win = Math.abs(c.targetToDdRatio - bestTargetDd) < 0.005;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {formatNumber(c.targetToDdRatio, 2)}x
                              <span className="block text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                                {formatBRL(c.plan.target, false)} / {formatBRL(c.plan.drawdown, false)}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Gestão sugerida</td>
                        {compared.map((c) => (
                          <td key={c.plan.id} className="py-2.5 px-4 font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {c.setup.contracts} ct · {c.setup.opsPerDay} op/d
                            <span className="block text-xs font-sans text-slate-500 dark:text-slate-400">
                              {formatPts(c.setup.ptsPerOpTarget, c.effectiveAsset)}/op · limite {c.plan.maxContracts} ct
                            </span>
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Stop diário / Fôlego</td>
                        {compared.map((c) => {
                          const win = Math.abs(c.setup.folegoDays - bestFolego) < 0.05;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {formatBRL(c.exactDailyStop)}
                              <span className="block text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                                {formatNumber(c.setup.folegoDays, 1)} stops ({formatPct(c.setup.ddRiskPctPerDay, 1)} DD/dia)
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Dias p/ recuperar taxa (após aprovado)</td>
                        {compared.map((c) => {
                          const win = c.daysToRecoverFee !== null && Math.abs(c.daysToRecoverFee - bestRecover) < 0.05;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {c.daysToRecoverFee !== null ? `${formatNumber(c.daysToRecoverFee, 1)} dias` : 'N/I'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Repasse / Tipo DD</td>
                        {compared.map((c) => {
                          const win = c.plan.payoutPct === bestPayout;
                          return (
                            <td
                              key={c.plan.id}
                              className={`py-2.5 px-4 font-mono tabular-nums ${win ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-900 dark:text-slate-100'}`}
                            >
                              {c.plan.payoutPct}%
                              <span className="block text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                                {c.plan.ddType}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* Ranked Market Table */}
          <section aria-label="Ranking completo de planos" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800/60 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setRangeFilterMode('curated');
                    if (curated.combined.length > 0) {
                      onReplaceCompare(curated.combined.map((m) => m.plan.id));
                    }
                  }}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    rangeFilterMode === 'curated'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Ideal + {curated.closestByFee.length} por valor ({curated.combined.length})
                </button>
                {inRangeList.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRangeFilterMode('range')}
                    className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      rangeFilterMode === 'range'
                        ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Na faixa ideal ({inRangeList.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRangeFilterMode('all')}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    rangeFilterMode === 'all'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Todos do mercado ({metricsList.length})
                </button>
              </div>

              <button
                type="button"
                onClick={onNewPlan}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Novo plano
              </button>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar mesa, ativo (Dólar, B3) ou cupom..."
                    aria-label="Buscar mesa, plano, ativo ou cupom"
                    className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-64 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <select
                  value={firmFilter}
                  onChange={(e) => setFirmFilter(e.target.value)}
                  aria-label="Filtrar por mesa"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="ALL">Todas as mesas</option>
                  {firms.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>

                <select
                  value={ddFilter}
                  onChange={(e) => setDdFilter(e.target.value as 'ALL' | DrawdownType)}
                  aria-label="Filtrar por tipo de drawdown"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="ALL">Todo Drawdown</option>
                  <option value="Estático">Estático</option>
                  <option value="EOD (Fim do Dia)">EOD (Fim do Dia)</option>
                  <option value="Trailing Intradiário">Trailing Intradiário</option>
                  <option value="A Confirmar">A Confirmar</option>
                </select>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pl-1 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={onlyPriced}
                    onChange={(e) => setOnlyPriced(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Só com preço informado
                </label>
              </div>

              <div className="flex items-center gap-2">
                <ArrowUpDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  aria-label="Ordenar planos"
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="score">Ordenar: Melhor ao pior (Índice)</option>
                  <option value="leverage">Maior Alavancagem (DD / Taxa)</option>
                  <option value="costPer1k">Menor Custo / R$ 1k DD</option>
                  <option value="targetDd">Menor Meta / DD</option>
                  <option value="folego">Maior Fôlego (stops)</option>
                  <option value="dailyTarget">Menor Meta Diária</option>
                  <option value="fee">Menor Taxa</option>
                  <option value="payout">Maior Repasse</option>
                </select>
              </div>
            </div>

            {rangeFilterMode === 'curated' && curated.ideal && metricsList.length > curated.combined.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg border border-teal-200 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/25 text-xs text-teal-950 dark:text-teal-200">
                <span>
                  <strong>Seleção focada:</strong> seu plano ideal ({formatBRL(curated.ideal.totalFee ?? curated.ideal.plan.fee)}) + os{' '}
                  {curated.closestByFee.length} planos com valor de investimento mais próximo para comparar direto.
                </span>
                <button
                  type="button"
                  onClick={() => setRangeFilterMode('all')}
                  className="font-semibold underline underline-offset-2 text-teal-800 dark:text-teal-300 hover:text-teal-600 dark:hover:text-teal-200 cursor-pointer whitespace-nowrap"
                >
                  Ver todos do mercado ({metricsList.length})
                </button>
              </div>
            )}

            {hiddenByRange.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-300">
                <span>
                  <strong>Fora da faixa ({formatBRL(leverageRange.minDrawdown, false)}–{formatBRL(leverageRange.maxDrawdown, false)}):</strong>{' '}
                  {hiddenByRange.map(([firm, count]) => `${firm} (${count})`).join(', ')}
                </span>
                <button
                  type="button"
                  onClick={() => setRangeFilterMode('all')}
                  className="font-semibold underline underline-offset-2 hover:text-amber-700 dark:hover:text-amber-200 cursor-pointer whitespace-nowrap"
                >
                  Mostrar todos os planos
                </button>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {filtered.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Nenhum plano encontrado exatamente nessa faixa com esses filtros.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setFirmFilter('ALL');
                      setDdFilter('ALL');
                      setOnlyPriced(false);
                      setRangeFilterMode('all');
                    }}
                    className="px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Mostrar todos os planos do mercado
                  </button>
                </div>
              ) : (
                <>
                  <div className="lg:hidden px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                    Deslize lateralmente para ver todas as colunas →
                  </div>
                  <div className="overflow-x-auto table-scroll">
                    <table className="w-full text-sm border-collapse min-w-[1040px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-2 text-center w-11">Comp.</th>
                        <th className="py-3 px-2.5 text-left font-medium min-w-[220px]">Mesa / Plano</th>
                        <th className="py-3 px-2.5 text-left font-medium">Veredicto</th>
                        <th className="py-3 px-2.5 text-right font-medium">Taxa</th>
                        <th className="py-3 px-2.5 text-right font-medium">Alavancagem</th>
                        <th className="py-3 px-2.5 text-right font-medium">Meta / DD</th>
                        <th className="py-3 px-2.5 text-right font-medium">Plano sadio</th>
                        <th className="py-3 px-2.5 text-right font-medium">Stop / dia</th>
                        <th className="py-3 px-2.5 text-right font-medium">Pts / op</th>
                        <th className="py-3 px-2.5 text-right font-medium">Fôlego</th>
                        <th className="py-3 px-2.5 text-right font-medium">Repasse</th>
                        <th className="py-3 px-2 text-right font-medium w-24">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filtered.map((m, idx) => {
                        const checked = compareIds.includes(m.plan.id);
                        const disableCheck = !checked && compareIds.length >= 4;
                        const siteUrl = safeExternalUrl(m.plan.sourceUrl);
                        const rangeTag = getRangeTag(m.plan);
                        const isIdealRow = m.plan.id === curated.ideal?.plan.id;
                        const isClosestRow = !isIdealRow && closestFeeDiffById.has(m.plan.id);
                        const closestDiff = closestFeeDiffById.get(m.plan.id) ?? null;
                        return (
                          <tr
                            key={m.plan.id}
                            className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors ${
                              checked ? 'bg-teal-50/40 dark:bg-teal-950/20' : ''
                            }`}
                          >
                            <td className="py-3 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disableCheck}
                                onChange={() => onToggleCompare(m.plan.id)}
                                aria-label={`Comparar ${m.plan.firm} ${m.plan.name}`}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer disabled:opacity-40"
                              />
                            </td>
                            <td className="py-3 px-2 max-w-[250px]">
                              <button
                                type="button"
                                onClick={() => onOpenRisk(m.plan.id)}
                                className="text-left group cursor-pointer"
                              >
                                <div className="flex items-baseline gap-1.5 font-semibold text-slate-900 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-400">
                                  <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                                    #{idx + 1}
                                  </span>
                                  <span>{m.plan.firm} — {m.plan.name}</span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 pl-6">
                                  {[
                                    m.planFormatLabel,
                                    m.plan.coupon ? `Cupom ${m.plan.coupon}` : m.plan.discountLabel,
                                    m.plan.ddType,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                                <div className="text-[11px] pl-6 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                  {isIdealRow ? (
                                    <span className="font-medium text-teal-700 dark:text-teal-400">
                                      Plano ideal
                                    </span>
                                  ) : isClosestRow ? (
                                    <span className="font-medium text-indigo-700 dark:text-indigo-400">
                                      Valor próximo ({formatFeeDelta(closestDiff)})
                                    </span>
                                  ) : null}
                                  {!isIdealRow && (
                                    <span
                                      className={`font-medium ${
                                        rangeTag.tone === 'ideal'
                                          ? 'text-teal-700 dark:text-teal-400'
                                          : rangeTag.tone === 'extreme'
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-slate-400'
                                      }`}
                                    >
                                      {isClosestRow ? `· ${rangeTag.label}` : rangeTag.label}
                                    </span>
                                  )}
                                  {m.isPromoExpired && (
                                    <span className="text-red-600 dark:text-red-400">· Promo vencida</span>
                                  )}
                                </div>
                              </button>
                            </td>
                            <td className="py-3 px-2">
                              <VerdictText verdict={m.verdict} />
                              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                Índice {m.mesaLabScore}/100
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {formatBRL(m.totalFee ?? m.plan.fee)}
                              </div>
                              {m.activationFee > 0 && (
                                <div className="text-[11px] font-sans text-amber-700 dark:text-amber-400">
                                  incl. ativ. {formatBRL(m.activationFee, false)}
                                </div>
                              )}
                              {m.plan.feeFull && m.plan.fee !== null && m.plan.feeFull > m.plan.fee && (
                                <div className="text-xs text-slate-400 line-through">
                                  {formatBRL(m.plan.feeFull + m.activationFee)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                              <div className="font-semibold text-teal-700 dark:text-teal-400">
                                {m.leverageMultiple !== null ? `${formatNumber(m.leverageMultiple, 1)}x` : 'N/I'}
                              </div>
                              <div
                                className={`text-xs font-sans ${
                                  rangeTag.tone === 'extreme'
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {m.fit.capitalRatio !== null
                                  ? `${formatNumber(m.fit.capitalRatio, 1)}x capital`
                                  : formatBRL(m.costPer1kDd)}
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-slate-900 dark:text-slate-100">
                                {formatNumber(m.targetToDdRatio, 2)}x
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {formatBRL(m.plan.target, false)} / {formatBRL(m.plan.drawdown, false)}
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-slate-900 dark:text-slate-100">
                                {m.setup.contracts} ct · {m.setup.opsPerDay} op/d
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {m.setup.healthLabel}
                              </div>
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                              {formatBRL(m.exactDailyStop)}
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                              {formatPts(m.setup.ptsPerOpTarget, m.effectiveAsset)}
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                              {formatNumber(m.setup.folegoDays, 1)}d
                            </td>
                            <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                              {m.plan.payoutPct}%
                            </td>
                            <td className="py-3 px-2 text-right">
                              <div className="inline-flex items-center gap-1">
                                {siteUrl && (
                                  <a
                                    href={siteUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Abrir site oficial de ${m.plan.firm}`}
                                    className="p-1.5 rounded-md text-slate-500 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-teal-400"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditPlan(m.plan)}
                                  aria-label={`Editar ${m.plan.firm} ${m.plan.name}`}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeletePlan(m.plan.id)}
                                  aria-label={`Excluir ${m.plan.firm} ${m.plan.name}`}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
