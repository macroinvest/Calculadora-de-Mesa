import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CrossFirmCompareFilters,
  CrossFirmCompareResponse,
  CrossFirmPlanItem,
  CrossFirmSortKey,
  PlanFormat,
  PropPlan,
  TraderProfile,
  Verdict,
} from '../types';
import { compareFirmsApi, DEFAULT_CROSS_FIRM_FILTERS } from '../lib/api';
import { formatBRL, formatNumber, formatPct, formatPts, safeExternalUrl } from '../lib/format';
import { isLvlPlan } from '../lib/access';
import { parsePayoutSummary } from '../lib/payout';
import { InfoTip } from './InfoTip';

interface CrossFirmCompareViewProps {
  allPlans: PropPlan[];
  profile: TraderProfile;
  todayIso: string;
  onlyLvlActive: boolean;
  onOpenRisk: (planId: string) => void;
}

const TARGET_PRESETS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: 'Todas', min: null, max: null },
  { label: 'Até R$ 2k', min: null, max: 2000 },
  { label: 'R$ 2k – 5k', min: 2000, max: 5000 },
  { label: 'R$ 5k – 10k', min: 5000, max: 10000 },
  { label: 'R$ 10k – 25k', min: 10000, max: 25000 },
  { label: 'R$ 25k+', min: 25000, max: null },
];

const PRICE_PRESETS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: 'Todos', min: null, max: null },
  { label: 'Até R$ 300', min: null, max: 300 },
  { label: 'R$ 300 – 600', min: 300, max: 600 },
  { label: 'R$ 600 – 1.200', min: 600, max: 1200 },
  { label: 'R$ 1.200+', min: 1200, max: null },
];

const LEVERAGE_PRESETS: Array<{ label: string; value: number | null }> = [
  { label: 'Todas', value: null },
  { label: '≥ 5x', value: 5 },
  { label: '≥ 8x', value: 8 },
  { label: '≥ 10x', value: 10 },
  { label: '≥ 15x', value: 15 },
];

function VerdictLabel({ verdict }: { verdict: Verdict }) {
  if (verdict === 'Vale a Pena') {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Vale a Pena
      </span>
    );
  }
  if (verdict === 'Arriscado') {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Arriscado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Avaliar
    </span>
  );
}

function parseOptionalInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function CrossFirmCompareView({
  allPlans,
  profile,
  todayIso,
  onlyLvlActive,
  onOpenRisk,
}: CrossFirmCompareViewProps) {
  const [filters, setFilters] = useState<CrossFirmCompareFilters>(DEFAULT_CROSS_FIRM_FILTERS);
  const [data, setData] = useState<CrossFirmCompareResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const hasLoadedOnce = useRef(false);

  useEffect(() => {
    if (allPlans.length === 0) return;
    const controller = new AbortController();
    const delayMs = hasLoadedOnce.current ? 120 : 0;

    const timer = window.setTimeout(() => {
      if (!hasLoadedOnce.current) setLoading(true);
      compareFirmsApi(
        {
          plans: allPlans,
          profile,
          filters,
          referenceDateIso: todayIso,
        },
        controller.signal,
      )
        .then((res) => {
          hasLoadedOnce.current = true;
          setData(res);
          setError(null);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'Erro ao comparar mesas.');
        })
        .finally(() => {
          setLoading(false);
        });
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [allPlans, profile, filters, todayIso, retryToken]);

  const matchedPlans = data?.matchedPlans ?? [];
  const bestByFirm = data?.bestByFirm ?? [];
  const availableFirms = data?.availableFirms ?? [];
  const summary = data?.summary ?? null;

  const hasActiveFilters = useMemo(
    () =>
      filters.minTarget !== null ||
      filters.maxTarget !== null ||
      filters.minPrice !== null ||
      filters.maxPrice !== null ||
      filters.minLeverage !== null ||
      filters.priceBasis !== 'current' ||
      filters.onlyPromo ||
      filters.firms.length > 0 ||
      filters.format !== 'all' ||
      filters.search.trim().length > 0,
    [filters],
  );

  // Side-by-side matrix shows custom checked plans (up to 5) or defaults to 1 champion per distinct firm
  const matrixItems: CrossFirmPlanItem[] = useMemo(() => {
    if (selectedIds.length > 0) {
      const byId = new Map(matchedPlans.map((i) => [i.metrics.plan.id, i]));
      const custom = selectedIds
        .map((id) => byId.get(id))
        .filter((i): i is CrossFirmPlanItem => Boolean(i))
        .slice(0, 5);
      if (custom.length > 0) return custom;
    }
    return bestByFirm.slice(0, 5);
  }, [selectedIds, matchedPlans, bestByFirm]);

  const isCustomMatrix = useMemo(() => {
    if (selectedIds.length === 0) return false;
    const matchedIdSet = new Set(matchedPlans.map((i) => i.metrics.plan.id));
    return selectedIds.some((id) => matchedIdSet.has(id));
  }, [selectedIds, matchedPlans]);

  const matrixWinners = useMemo(() => {
    if (matrixItems.length < 2) {
      return {
        minPrice: null as number | null,
        maxLeverage: null as number | null,
        minTargetDd: null as number | null,
        maxContracts: null as number | null,
        maxPayout: null as number | null,
      };
    }
    const prices = matrixItems
      .map((i) => i.effectivePrice)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const leverages = matrixItems
      .map((i) => i.effectiveLeverage)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const basePayouts = matrixItems
      .map((i) => parsePayoutSummary(i.metrics.plan).basePct)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return {
      minPrice: prices.length > 0 ? Math.min(...prices) : null,
      maxLeverage: leverages.length > 0 ? Math.max(...leverages) : null,
      minTargetDd: Math.min(...matrixItems.map((i) => i.metrics.targetToDdRatio)),
      maxContracts: Math.max(...matrixItems.map((i) => i.metrics.plan.maxContracts)),
      maxPayout: basePayouts.length > 0 ? Math.max(...basePayouts) : null,
    };
  }, [matrixItems]);

  const toggleFirm = (firm: string) => {
    setFilters((prev) => {
      const exists = prev.firms.includes(firm);
      return {
        ...prev,
        firms: exists ? prev.firms.filter((f) => f !== firm) : [...prev.firms, firm],
      };
    });
  };

  const toggleCompareSelection = (planId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(planId)) return prev.filter((id) => id !== planId);
      if (prev.length >= 5) return [...prev.slice(1), planId];
      return [...prev, planId];
    });
  };

  const resetAllFilters = () => {
    setFilters(DEFAULT_CROSS_FIRM_FILTERS);
    setSelectedIds([]);
  };

  const lowestPriceItem = useMemo(
    () =>
      summary?.lowestPricePlanId
        ? matchedPlans.find((i) => i.metrics.plan.id === summary.lowestPricePlanId) ?? null
        : null,
    [summary, matchedPlans],
  );

  const highestLeverageItem = useMemo(
    () =>
      summary?.highestLeveragePlanId
        ? matchedPlans.find((i) => i.metrics.plan.id === summary.highestLeveragePlanId) ?? null
        : null,
    [summary, matchedPlans],
  );

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Comparar mesas distintas
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Cruze planos de todas as mesas cadastradas filtrando pelo tamanho da meta e/ou valor de compra atual (já considerando preços promocionais e cupons vigentes).
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Limpar filtros
          </button>
        )}
      </section>

      {/* Primary Filter Workbench: Target Size + Current/Promo Purchase Price + Min Leverage */}
      <section
        aria-label="Filtros por meta, valor de compra e alavancagem"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-6"
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Column 1: Target Size Filter */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tamanho da meta (R$)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Faixa de meta geral do plano
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Meta mínima (R$)
                </span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  placeholder="Ex: 2000"
                  value={filters.minTarget ?? ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      minTarget: parseOptionalInput(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </label>

              <label className="block">
                <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Meta máxima (R$)
                </span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  placeholder="Ex: 5000"
                  value={filters.maxTarget ?? ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      maxTarget: parseOptionalInput(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {TARGET_PRESETS.map((preset) => {
                const active =
                  filters.minTarget === preset.min && filters.maxTarget === preset.max;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        minTarget: preset.min,
                        maxTarget: preset.max,
                      }))
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Column 2: Purchase Price Filter (Promo vs Full) */}
          <div className="space-y-3 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Valor de compra no momento (R$)
              </h2>
              <div
                role="group"
                aria-label="Base de preço para o filtro"
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, priceBasis: 'current' }))}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    filters.priceBasis === 'current'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Preço atual (promo)
                </button>
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, priceBasis: 'full' }))}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    filters.priceBasis === 'full'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Preço cheio
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Preço mínimo (R$)
                </span>
                <input
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Ex: 150"
                  value={filters.minPrice ?? ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      minPrice: parseOptionalInput(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </label>

              <label className="block">
                <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Preço máximo (R$)
                </span>
                <input
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Ex: 500"
                  value={filters.maxPrice ?? ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      maxPrice: parseOptionalInput(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {PRICE_PRESETS.map((preset) => {
                  const active =
                    filters.minPrice === preset.min && filters.maxPrice === preset.max;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          minPrice: preset.min,
                          maxPrice: preset.max,
                        }))
                      }
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-teal-700 text-white dark:bg-teal-600'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={filters.onlyPromo}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, onlyPromo: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600"
                />
                Somente promocionais
              </label>
            </div>
          </div>

          {/* Column 3: Minimum Leverage Filter (DD ÷ Price >= X) */}
          <div className="space-y-3 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alavancagem (DD ÷ Preço)
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Mínimo ≥ X
              </span>
            </div>

            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Alavancagem mínima (≥ x)
              </span>
              <input
                type="number"
                min={0}
                step={0.5}
                placeholder="Ex: 8"
                aria-label="Alavancagem mínima DD dividido por Preço"
                value={filters.minLeverage ?? ''}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    minLeverage: parseOptionalInput(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {LEVERAGE_PRESETS.map((preset) => {
                const active = filters.minLeverage === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({ ...prev, minLeverage: preset.value }))
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Ex.: ≥ 10x exige Stop Máx. (DD) pelo menos 10 vezes maior que o valor pago.
            </p>
          </div>
        </div>

        {/* Secondary Bar: Distinct Firms Toggle + Format + Sort + Search */}
        <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              Mesas:
            </span>
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, firms: [] }))}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filters.firms.length === 0
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Todas ({availableFirms.length})
            </button>
            {availableFirms.map((f) => {
              const selected = filters.firms.includes(f.firm);
              return (
                <button
                  key={f.firm}
                  type="button"
                  onClick={() => toggleFirm(f.firm)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    selected
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : f.matchedCount === 0
                        ? 'bg-slate-50 text-slate-400 dark:bg-slate-950 dark:text-slate-600 border border-slate-200 dark:border-slate-800'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {selected && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  <span>{f.firm}</span>
                  <span className="font-mono tabular-nums opacity-75">({f.matchedCount})</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="relative block">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={filters.search}
                onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                placeholder="Buscar plano, cupom ou categoria..."
                aria-label="Buscar plano, cupom ou categoria"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </label>

            <select
              aria-label="Filtrar por modalidade"
              value={filters.format}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, format: e.target.value as 'all' | PlanFormat }))
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">Todas as modalidades</option>
              <option value="sem_prazo">Sem Prazo</option>
              <option value="prazo_fixo">Prazo Fixo (30d / 60d)</option>
              <option value="direto_remunerado">Simulador Remunerado</option>
            </select>

            <select
              aria-label="Ordenar resultados"
              value={filters.sortBy}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, sortBy: e.target.value as CrossFirmSortKey }))
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="score">Ordenar: Melhor custo-benefício</option>
              <option value="price_asc">Ordenar: Menor valor de compra</option>
              <option value="leverage_desc">Ordenar: Maior alavancagem (DD ÷ Preço)</option>
              <option value="target_asc">Ordenar: Menor meta</option>
              <option value="target_desc">Ordenar: Maior meta</option>
              <option value="target_dd_asc">Ordenar: Menor relação Meta / Stop Máx.</option>
              <option value="folego_desc">Ordenar: Maior fôlego (stops)</option>
              <option value="payout_desc">Ordenar: Maior repasse (%)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Error / Loading / Empty / Data */}
      {error ? (
        <section className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          <button
            type="button"
            onClick={() => setRetryToken((t) => t + 1)}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap cursor-pointer"
          >
            Tentar novamente
          </button>
        </section>
      ) : loading && !data ? (
        <div className="space-y-4 animate-pulse" aria-busy="true">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      ) : matchedPlans.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nenhum plano encontrado nessa combinação de filtros
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Amplie a faixa de meta ou o valor de compra máximo para comparar mais opções entre as mesas disponíveis.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            Limpar filtros e ver todas as mesas
          </button>
        </section>
      ) : (
        <>
          {/* Compact 3-Metric Summary Strip */}
          {summary && (
            <section
              aria-label="Resumo do comparativo entre mesas"
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Planos e mesas no filtro
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {summary.matchedCount} planos · {summary.firmsRepresented} {summary.firmsRepresented === 1 ? 'mesa' : 'mesas'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {summary.promoCount} com desconto ou cupom ativo · base {filters.priceBasis === 'current' ? 'preço atual' : 'preço cheio'}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Menor valor de compra no filtro
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {lowestPriceItem ? formatBRL(lowestPriceItem.effectivePrice) : 'N/I'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {lowestPriceItem
                    ? `${lowestPriceItem.metrics.plan.firm} — ${lowestPriceItem.metrics.plan.name}`
                    : 'Sem preço informado'}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Maior alavancagem (Stop Máx. ÷ Preço)
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {highestLeverageItem?.effectiveLeverage !== null &&
                  highestLeverageItem?.effectiveLeverage !== undefined
                    ? `${formatNumber(highestLeverageItem.effectiveLeverage, 1)}x`
                    : 'N/I'}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {highestLeverageItem
                    ? `${highestLeverageItem.metrics.plan.firm} — ${highestLeverageItem.metrics.plan.name}`
                    : 'Sem cálculo disponível'}
                </div>
              </div>
            </section>
          )}

          {/* Side-by-Side Cross-Firm Matrix (Best per Firm or Custom Selection) */}
          <section aria-label="Comparativo lado a lado entre mesas" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {isCustomMatrix
                    ? `Comparação personalizada (${matrixItems.length}/5 planos)`
                    : `Melhor plano de cada mesa no filtro (${matrixItems.length} ${matrixItems.length === 1 ? 'mesa' : 'mesas'})`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isCustomMatrix
                    ? 'Você escolheu planos manualmente na lista abaixo. Valores em destaque verde indicam o melhor desempenho na linha.'
                    : 'Destaca automaticamente o plano mais competitivo de cada mesa dentro do filtro. Marque caixas na tabela abaixo para montar outra combinação.'}
                </p>
              </div>
              {isCustomMatrix && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Voltar ao melhor de cada mesa
                </button>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="md:hidden px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                Deslize lateralmente para comparar as mesas →
              </div>
              <div className="overflow-x-auto table-scroll">
                <table className="w-full text-sm border-collapse min-w-[720px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                      <th className="text-left py-3 px-4 font-medium text-xs text-slate-500 dark:text-slate-400 w-48">
                        Critério
                      </th>
                      {matrixItems.map((item) => {
                        const { plan, planFormatLabel } = item.metrics;
                        return (
                          <th key={plan.id} className="text-left py-3 px-4 align-top min-w-[175px]">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                                  {plan.firm}
                                </div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                  {plan.name}
                                </div>
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                                  {planFormatLabel}
                                </div>
                              </div>
                              {isCustomMatrix && (
                                <button
                                  type="button"
                                  onClick={() => toggleCompareSelection(plan.id)}
                                  aria-label={`Remover ${plan.firm} ${plan.name}`}
                                  className="text-xs text-slate-400 hover:text-red-600 dark:hover:text-red-400 px-1 cursor-pointer"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        {filters.priceBasis === 'current' ? 'Valor atual (compra)' : 'Preço cheio (tabela)'}
                      </td>
                      {matrixItems.map((item) => {
                        const { plan } = item.metrics;
                        const isBest =
                          matrixWinners.minPrice !== null &&
                          item.effectivePrice !== null &&
                          Math.abs(item.effectivePrice - matrixWinners.minPrice) < 0.01;
                        return (
                          <td key={plan.id} className="py-2.5 px-4 font-mono tabular-nums align-top">
                            <div
                              className={
                                isBest
                                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                  : 'font-semibold text-slate-900 dark:text-slate-100'
                              }
                            >
                              {formatBRL(item.effectivePrice)}
                            </div>
                            {item.activationFee > 0 && (
                              <div className="text-[11px] font-sans text-amber-700 dark:text-amber-400 mt-0.5">
                                incl. ativação {formatBRL(item.activationFee, false)}
                              </div>
                            )}
                            {item.hasPromo && item.fullPrice !== null && item.savingsPct !== null && (
                              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400 mt-0.5">
                                <span className="line-through font-mono">
                                  {formatBRL(item.fullPrice)}
                                </span>{' '}
                                · -{Math.round(item.savingsPct)}%
                                {plan.coupon ? ` · ${plan.coupon}` : ''}
                              </div>
                            )}
                            {item.hasPromo && item.savingsPct === null && plan.coupon && (
                              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400 mt-0.5">
                                Cupom {plan.coupon}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Meta do plano</td>
                      {matrixItems.map((item) => (
                        <td
                          key={item.metrics.plan.id}
                          className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100"
                        >
                          {formatBRL(item.metrics.plan.target, false)}
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        Stop Máx. (DD)
                      </td>
                      {matrixItems.map((item) => (
                        <td key={item.metrics.plan.id} className="py-2.5 px-4 align-top">
                          <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatBRL(item.metrics.plan.drawdown, false)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {item.metrics.plan.ddType}
                          </div>
                        </td>
                      ))}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        Limite de contratos
                      </td>
                      {matrixItems.map((item) => {
                        const isBest =
                          matrixWinners.maxContracts !== null &&
                          item.metrics.plan.maxContracts === matrixWinners.maxContracts;
                        return (
                          <td
                            key={item.metrics.plan.id}
                            className={`py-2.5 px-4 font-mono tabular-nums ${
                              isBest
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {item.metrics.plan.maxContracts} ct
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        Alavancagem (DD ÷ Preço)
                      </td>
                      {matrixItems.map((item) => {
                        const isBest =
                          matrixWinners.maxLeverage !== null &&
                          item.effectiveLeverage !== null &&
                          Math.abs(item.effectiveLeverage - matrixWinners.maxLeverage) < 0.05;
                        return (
                          <td
                            key={item.metrics.plan.id}
                            className={`py-2.5 px-4 font-mono tabular-nums ${
                              isBest
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {item.effectiveLeverage !== null
                              ? `${formatNumber(item.effectiveLeverage, 1)}x`
                              : 'N/I'}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          Relação Meta / Stop Máx.
                          <InfoTip label="Explicar Relação Meta / Stop Máx.">
                            <div className="space-y-1">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Meta ÷ Stop Máx. (DD)
                              </div>
                              <p>
                                Mostra quanto você precisa ganhar para cada R$ 1,00 de limite de perda.
                              </p>
                              <p>
                                <strong className="text-emerald-700 dark:text-emerald-400">&lt; 1,00x</strong>: stop maior que a meta (mais folga para aprovar).
                              </p>
                              <p>
                                <strong className="text-amber-700 dark:text-amber-400">&gt; 1,00x</strong>: meta maior que o stop (mais exigente).
                              </p>
                            </div>
                          </InfoTip>
                        </span>
                      </td>
                      {matrixItems.map((item) => {
                        const isBest =
                          matrixWinners.minTargetDd !== null &&
                          Math.abs(item.metrics.targetToDdRatio - matrixWinners.minTargetDd) < 0.01;
                        return (
                          <td
                            key={item.metrics.plan.id}
                            className={`py-2.5 px-4 font-mono tabular-nums ${
                              isBest
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {formatNumber(item.metrics.targetToDdRatio, 2)}x
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">Repasse</td>
                      {matrixItems.map((item) => {
                        const payout = parsePayoutSummary(item.metrics.plan);
                        const isBest =
                          matrixWinners.maxPayout !== null &&
                          payout.basePct !== null &&
                          payout.basePct === matrixWinners.maxPayout;
                        return (
                          <td key={item.metrics.plan.id} className="py-2.5 px-4 align-top">
                            <div
                              className={`font-mono tabular-nums ${
                                isBest
                                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {payout.headline}
                            </div>
                            {payout.exceptionNote && (
                              <div
                                className={`text-[11px] leading-snug mt-0.5 ${
                                  payout.isPromoException || payout.isConditional
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {payout.exceptionNote}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>

                    <tr>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          Veredicto & Links
                          <InfoTip label="Como o veredito é calculado">
                            <div className="space-y-1">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Critério do veredito (nota 0–100)
                              </div>
                              <p>
                                Avalia alavancagem (DD ÷ preço), relação Meta/Stop, compatibilidade com seu capital e perfil, fôlego de stops, saúde da gestão, tipo de drawdown, repasse, prazo, consistência e taxa de ativação.
                              </p>
                              <p>
                                <strong className="text-emerald-700 dark:text-emerald-400">Vale a Pena</strong>: nota ≥ 72, sem Trailing Intradiário e gestão não pesada.
                              </p>
                              <p>
                                <strong className="text-amber-700 dark:text-amber-400">Avaliar</strong>: nota entre 50 e 71 (ou preço pendente).
                              </p>
                              <p>
                                <strong className="text-red-700 dark:text-red-400">Arriscado</strong>: nota &lt; 50, Trailing Intradiário ou gestão pesada.
                              </p>
                            </div>
                          </InfoTip>
                        </span>
                      </td>
                      {matrixItems.map((item) => {
                        const { plan } = item.metrics;
                        const sourceLink = safeExternalUrl(plan.sourceUrl);
                        const rulesLink = safeExternalUrl(plan.rulesUrl);
                        return (
                          <td key={plan.id} className="py-2.5 px-4 align-top space-y-1">
                            <div>
                              <VerdictLabel verdict={item.metrics.verdict} />
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {sourceLink && (
                                <a
                                  href={sourceLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline"
                                >
                                  Site
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              )}
                              {rulesLink && (
                                <a
                                  href={rulesLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-slate-600 dark:text-slate-400 hover:underline"
                                >
                                  Regulamento
                                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Full Ranked Cross-Firm Table */}
          <section aria-label="Lista completa de planos compatíveis" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Todos os planos compatíveis ({matchedPlans.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Marque até 5 planos para personalizar a matriz acima ou clique em Detalhes para ver regras e gestão diária.
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="lg:hidden px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                Deslize lateralmente para ver todas as colunas →
              </div>
              <div className="overflow-x-auto table-scroll">
                <table className="w-full text-sm border-collapse min-w-[920px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-3 text-center w-10">
                        <span className="sr-only">Comparar</span>
                      </th>
                      <th className="py-3 px-3 text-left font-medium">Mesa / Plano</th>
                      <th className="py-3 px-3 text-right font-medium">
                        {filters.priceBasis === 'current' ? 'Valor atual' : 'Preço cheio'}
                      </th>
                      <th className="py-3 px-3 text-right font-medium">Meta</th>
                      <th className="py-3 px-3 text-right font-medium">Stop Máx. (DD)</th>
                      <th className="py-3 px-3 text-right font-medium">DD ÷ Preço</th>
                      <th className="py-3 px-3 text-right font-medium">Contratos / Prazo</th>
                      <th className="py-3 px-3 text-right font-medium">Repasse</th>
                      <th className="py-3 px-3 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {matchedPlans.map((item) => {
                      const { plan, setup, effectiveAsset, planFormatLabel, verdict } = item.metrics;
                      const isChecked = selectedIds.includes(plan.id);
                      const isExpanded = expandedId === plan.id;
                      const canOpenInRisk = !onlyLvlActive || isLvlPlan(plan);
                      const sourceLink = safeExternalUrl(plan.sourceUrl);
                      const rulesLink = safeExternalUrl(plan.rulesUrl);

                      return (
                        <Fragment key={plan.id}>
                          <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleCompareSelection(plan.id)}
                                aria-label={`Comparar ${plan.firm} ${plan.name}`}
                                className="rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600 cursor-pointer"
                              />
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex flex-wrap items-baseline gap-x-1.5">
                                <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                                  {plan.firm}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {plan.name}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {planFormatLabel} · {plan.ddType} · até {plan.maxContracts} ct
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums align-top">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {formatBRL(item.effectivePrice)}
                              </div>
                              {item.activationFee > 0 && (
                                <div className="text-[11px] font-sans text-amber-700 dark:text-amber-400">
                                  incl. ativação {formatBRL(item.activationFee, false)}
                                </div>
                              )}
                              {item.hasPromo && (
                                <div className="text-[11px] font-sans text-emerald-700 dark:text-emerald-400">
                                  {item.fullPrice !== null && item.savingsPct !== null ? (
                                    <>
                                      <span className="line-through text-slate-400 font-mono">
                                        {formatBRL(item.fullPrice)}
                                      </span>{' '}
                                      -{Math.round(item.savingsPct)}%
                                    </>
                                  ) : (
                                    plan.discountLabel || 'Promo'
                                  )}
                                  {plan.coupon ? ` · ${plan.coupon}` : ''}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                              {formatBRL(plan.target, false)}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              <div className="text-slate-900 dark:text-slate-100">
                                {formatBRL(plan.drawdown, false)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Meta/DD {formatNumber(item.metrics.targetToDdRatio, 2)}x
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
                              {item.effectiveLeverage !== null
                                ? `${formatNumber(item.effectiveLeverage, 1)}x`
                                : 'N/I'}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              <div className="text-slate-900 dark:text-slate-100">
                                até {plan.maxContracts} ct
                              </div>
                              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                                {plan.maxDays ? `Prazo ${plan.maxDays}d` : 'Sem prazo'}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              {(() => {
                                const payout = parsePayoutSummary(plan);
                                return (
                                  <>
                                    <div className="text-slate-900 dark:text-slate-100">
                                      {payout.headline}
                                    </div>
                                    {(payout.isPromoException || payout.isConditional) && (
                                      <div className="text-[10px] font-sans text-amber-700 dark:text-amber-400">
                                        {payout.isPromoException ? 'exceção promo' : 'condicional'}
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                              <div className="text-[11px] font-sans">
                                <VerdictLabel verdict={verdict} />
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => setExpandedId(isExpanded ? null : plan.id)}
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                              >
                                Detalhes
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                              <td colSpan={9} className="px-5 py-4">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                                  <div className="space-y-1.5">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                                      Gestão calculada ({item.metrics.effectiveDays}d úteis · folga 10%)
                                    </div>
                                    <div className="text-slate-600 dark:text-slate-300 font-mono tabular-nums space-y-1">
                                      <div>
                                        Meta diária (líq.): {formatBRL(item.metrics.exactDailyTarget)} · Stop diário: {formatBRL(item.metrics.exactDailyStop)}
                                      </div>
                                      <div>
                                        Mão ideal: {setup.contracts} ct · {setup.opsPerDay} op/dia · Alvo {formatPts(setup.ptsPerOpTarget, effectiveAsset)} / Stop {formatPts(setup.ptsPerOpStop, effectiveAsset)}
                                      </div>
                                      <div>
                                        Risco diário: {formatPct(setup.ddRiskPctPerDay, 1)} do DD · Custos B3: {formatBRL(setup.dailyCostRt)}/dia
                                      </div>
                                    </div>
                                  </div>

                                  <div className="space-y-1.5">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                                      Regras e condições da mesa
                                    </div>
                                    <div className="text-slate-600 dark:text-slate-300 space-y-1 leading-relaxed">
                                      <div>
                                        Prazo: {plan.maxDays ? `${plan.maxDays} dias corridos` : 'Sem prazo'}
                                        {plan.minDays ? ` · Mín. ${plan.minDays} dias operados` : ''}
                                        {plan.dailyStop ? ` · Stop diário mesa ${formatBRL(plan.dailyStop, false)}` : ''}
                                      </div>
                                      {plan.consistencyRule && <div>Consistência: {plan.consistencyRule}</div>}
                                      {(() => {
                                        const payout = parsePayoutSummary(plan);
                                        return (
                                          <div>
                                            Repasse: {payout.headline}
                                            {payout.exceptionNote ? ` · ${payout.exceptionNote}` : ''}
                                          </div>
                                        );
                                      })()}
                                      {plan.notes && <div>{plan.notes}</div>}
                                      {plan.redFlags && plan.redFlags.length > 0 && (
                                        <div className="text-amber-700 dark:text-amber-400">
                                          Alertas: {plan.redFlags.join(' · ')}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex flex-col justify-between gap-3">
                                    <div className="space-y-1">
                                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                                        Preço e verificação oficial
                                      </div>
                                      <div className="text-slate-600 dark:text-slate-300">
                                        {item.hasPromo && item.savingsAmount !== null
                                          ? `Economia atual de ${formatBRL(item.savingsAmount)} sobre a tabela (${formatBRL(item.fullPrice)}).`
                                          : 'Valor de tabela vigente sem cupom extra informado.'}
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      {canOpenInRisk && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenRisk(plan.id)}
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 text-white hover:bg-teal-800 font-medium cursor-pointer whitespace-nowrap"
                                        >
                                          Abrir na Gestão
                                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                      {sourceLink && (
                                        <a
                                          href={sourceLink}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                                        >
                                          Ver no site
                                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                        </a>
                                      )}
                                      {rulesLink && (
                                        <a
                                          href={rulesLink}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                                        >
                                          Regulamento
                                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
