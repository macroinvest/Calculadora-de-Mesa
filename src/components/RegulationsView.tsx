import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { PlanFormat, PropPlan } from '../types';
import { formatBRL, formatDateBR, getTodayLocalIso, safeExternalUrl } from '../lib/format';
import { isLvlPlan } from '../lib/access';
import { classifyPlanModality, getModalityLabel, parsePayoutSummary } from '../lib/payout';
import {
  COMMON_FIRM_RULES,
  FIRM_RULE_PROFILES,
  getFirmPhaseRule,
  getFirmRuleProfile,
  getPlanContractBreakdown,
  getPlanTraps,
  getRegulationPlanPrice,
  matchesRegulationRange,
  pickDistinctFirmPlanIds,
  type DailyLossConsequence,
  type PhaseVerificationStatus,
  type RegulationPriceBasis,
  type RegulationRangeFilter,
} from '../lib/regulationRules';

interface RegulationsViewProps {
  allPlans: PropPlan[];
  canEdit?: boolean;
  onlyLvlActive?: boolean;
  onEditPlan: (plan: PropPlan) => void;
  onOpenRisk?: (planId: string) => void;
}

type ModalityFilter = 'all' | Exclude<PlanFormat, 'avaliacao'>;

interface ComparisonRow {
  key: string;
  section: 'aprovacao' | 'fases' | 'eliminacao';
  label: string;
  renderValue: (plan: PropPlan) => React.ReactNode;
  compareKey: (plan: PropPlan) => string;
}

function getVerificationBadge(status: PhaseVerificationStatus): {
  label: string;
  className: string;
} {
  if (status === 'confirmado') {
    return {
      label: 'Confirmado',
      className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    };
  }
  if (status === 'parcial') {
    return {
      label: 'Parcial',
      className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    };
  }
  return {
    label: 'Confirmar no termo',
    className: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  };
}

function getDailyLossConsequenceBadge(kind: DailyLossConsequence): {
  label: string;
  className: string;
} {
  if (kind === 'nao_ha') {
    return {
      label: 'Sem stop diário',
      className: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (kind === 'bloqueia_dia') {
    return {
      label: 'Bloqueia o dia (não elimina)',
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  if (kind === 'elimina') {
    return {
      label: 'Elimina a conta',
      className: 'text-red-700 dark:text-red-400',
    };
  }
  return {
    label: 'Definido no termo individual',
    className: 'text-slate-600 dark:text-slate-400',
  };
}

function normalizeCmp(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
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

const DEFAULT_RANGE: RegulationRangeFilter = {
  minPrice: null,
  maxPrice: null,
  minTarget: null,
  maxTarget: null,
  minLeverage: null,
  priceBasis: 'current',
};

function parseOptionalInput(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function RegulationsView({
  allPlans,
  canEdit = false,
  onlyLvlActive = false,
  onEditPlan,
  onOpenRisk,
}: RegulationsViewProps) {
  const todayIso = useMemo(() => getTodayLocalIso(), []);
  const [modalityFilter, setModalityFilter] = useState<ModalityFilter>('sem_prazo');
  const [compareFirmFilter, setCompareFirmFilter] = useState<string>('ALL');
  const [range, setRange] = useState<RegulationRangeFilter>(DEFAULT_RANGE);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    pickDistinctFirmPlanIds(allPlans, 'sem_prazo', 5),
  );

  // Firm matrix filter
  const [selectedFirmTab, setSelectedFirmTab] = useState<string>('ALL');

  // Catalog table filters
  const [firmFilter, setFirmFilter] = useState('ALL');
  const [tableModalityFilter, setTableModalityFilter] = useState<ModalityFilter>('all');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [search, setSearch] = useState('');

  const firms = useMemo(
    () => Array.from(new Set(allPlans.map((p) => p.firm))).sort((a, b) => a.localeCompare(b)),
    [allPlans],
  );

  const plansById = useMemo(() => new Map(allPlans.map((p) => [p.id, p])), [allPlans]);

  const hasRangeFilter =
    range.minPrice !== null ||
    range.maxPrice !== null ||
    range.minTarget !== null ||
    range.maxTarget !== null ||
    range.minLeverage !== null ||
    range.priceBasis !== 'current';

  const rangeMatchedPlans = useMemo(
    () => allPlans.filter((p) => matchesRegulationRange(p, range, todayIso)),
    [allPlans, range, todayIso],
  );

  const selectablePlans = useMemo(() => {
    return rangeMatchedPlans
      .filter((p) => {
        if (modalityFilter !== 'all' && classifyPlanModality(p) !== modalityFilter) return false;
        if (compareFirmFilter !== 'ALL' && p.firm !== compareFirmFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const firmCmp = a.firm.localeCompare(b.firm);
        if (firmCmp !== 0) return firmCmp;
        return a.target - b.target;
      });
  }, [rangeMatchedPlans, modalityFilter, compareFirmFilter]);

  const selectableFirmsCount = useMemo(
    () => new Set(selectablePlans.map((p) => p.firm)).size,
    [selectablePlans],
  );

  // Keep comparator populated with up to 5 firms when allPlans loads asynchronously
  useEffect(() => {
    if (allPlans.length === 0) return;
    setCompareIds((prev) => {
      const valid = prev.filter((id) => plansById.has(id));
      if (valid.length >= 2) return valid;
      return pickDistinctFirmPlanIds(allPlans, modalityFilter, 5);
    });
  }, [allPlans, plansById, modalityFilter]);

  const comparedPlans = useMemo(
    () =>
      compareIds
        .map((id) => plansById.get(id))
        .filter((p): p is PropPlan => Boolean(p))
        .slice(0, 5),
    [compareIds, plansById],
  );

  const applyAutoCompare = (
    nextRange: RegulationRangeFilter,
    nextModality: ModalityFilter,
    nextFirmFilter = compareFirmFilter,
  ) => {
    const pool = allPlans.filter((p) => {
      if (!matchesRegulationRange(p, nextRange, todayIso)) return false;
      if (nextFirmFilter !== 'ALL' && p.firm !== nextFirmFilter) return false;
      return true;
    });
    setCompareIds(pickDistinctFirmPlanIds(pool, nextModality, 5));
  };

  const updateRange = (patch: Partial<RegulationRangeFilter>) => {
    setRange((prev) => {
      const next: RegulationRangeFilter = { ...prev, ...patch };
      applyAutoCompare(next, modalityFilter);
      return next;
    });
  };

  const handleChangeModality = (next: ModalityFilter) => {
    setModalityFilter(next);
    setCompareFirmFilter('ALL');
    applyAutoCompare(range, next, 'ALL');
  };

  const handleResetFilters = () => {
    setRange(DEFAULT_RANGE);
    setCompareFirmFilter('ALL');
    setModalityFilter('sem_prazo');
    setCompareIds(pickDistinctFirmPlanIds(allPlans, 'sem_prazo', 5));
  };

  const toggleComparePlan = (planId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(planId)) return prev.filter((id) => id !== planId);
      if (prev.length >= 5) return [...prev.slice(1), planId];
      return [...prev, planId];
    });
  };

  const replaceCompareSlot = (index: number, nextId: string) => {
    setCompareIds((prev) => {
      const next = [...prev];
      if (next.includes(nextId) && next[index] !== nextId) return prev;
      next[index] = nextId;
      return next;
    });
  };

  const addCompareSlot = () => {
    if (compareIds.length >= 5) return;
    const candidate =
      selectablePlans.find((p) => !compareIds.includes(p.id)) ??
      rangeMatchedPlans.find((p) => !compareIds.includes(p.id)) ??
      allPlans.find((p) => !compareIds.includes(p.id));
    if (candidate) setCompareIds((prev) => [...prev, candidate.id]);
  };

  const comparisonRows: ComparisonRow[] = useMemo(
    () => [
      {
        key: 'price',
        section: 'aprovacao',
        label: range.priceBasis === 'full' ? 'Preço cheio (tabela)' : 'Valor de compra atual',
        renderValue: (p) => {
          const { effectivePrice, fullPrice, activationFee, hasPromo } = getRegulationPlanPrice(
            p,
            range.priceBasis,
            todayIso,
          );
          return (
            <div className="space-y-0.5">
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatBRL(effectivePrice)}
              </div>
              {activationFee > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                  incl. ativação {formatBRL(activationFee, false)}
                </div>
              )}
              {hasPromo && range.priceBasis === 'current' && fullPrice !== null && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  <span className="line-through text-slate-400 font-mono">
                    {formatBRL(fullPrice)}
                  </span>
                  {p.coupon ? ` · ${p.coupon}` : p.discountLabel ? ` · ${p.discountLabel}` : ''}
                </div>
              )}
            </div>
          );
        },
        compareKey: (p) => {
          const { effectivePrice } = getRegulationPlanPrice(p, range.priceBasis, todayIso);
          return effectivePrice !== null ? String(Math.round(effectivePrice)) : 'ni';
        },
      },
      {
        key: 'modality',
        section: 'aprovacao',
        label: 'Modalidade',
        renderValue: (p) => getModalityLabel(classifyPlanModality(p)),
        compareKey: (p) => classifyPlanModality(p),
      },
      {
        key: 'target',
        section: 'aprovacao',
        label: 'Meta para aprovar',
        renderValue: (p) => (
          <span className="font-mono tabular-nums font-medium">{formatBRL(p.target, false)}</span>
        ),
        compareKey: (p) => String(Math.round(p.target)),
      },
      {
        key: 'maxDays',
        section: 'aprovacao',
        label: 'Prazo máximo',
        renderValue: (p) => (p.maxDays ? `${p.maxDays} dias corridos` : 'Sem prazo'),
        compareKey: (p) => (p.maxDays ? String(p.maxDays) : 'sem_prazo'),
      },
      {
        key: 'minDays',
        section: 'aprovacao',
        label: 'Dias mínimos operados',
        renderValue: (p) => (p.minDays ? `${p.minDays} dias` : 'Não informado / N/A'),
        compareKey: (p) => (p.minDays ? String(p.minDays) : 'ni'),
      },
      {
        key: 'consistency',
        section: 'aprovacao',
        label: 'Consistência',
        renderValue: (p) => p.consistencyRule || 'Confirmar no site oficial',
        compareKey: (p) => normalizeCmp(p.consistencyRule || 'confirmar'),
      },
      {
        key: 'payout',
        section: 'aprovacao',
        label: 'Repasse (base e exceção)',
        renderValue: (p) => {
          const payout = parsePayoutSummary(p);
          return (
            <div className="space-y-0.5">
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {payout.headline}
              </div>
              {payout.exceptionNote && (
                <div
                  className={`text-xs leading-snug ${
                    payout.isPromoException || payout.isConditional
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {payout.exceptionNote}
                </div>
              )}
            </div>
          );
        },
        compareKey: (p) => {
          const payout = parsePayoutSummary(p);
          return `${payout.headline}|${normalizeCmp(payout.exceptionNote || '')}`;
        },
      },
      {
        key: 'payoutDays',
        section: 'aprovacao',
        label: 'Prazo / janela de saque',
        renderValue: (p) => p.payoutDays || 'Confirmar no regulamento',
        compareKey: (p) => normalizeCmp(p.payoutDays || 'confirmar'),
      },
      {
        key: 'activationCashback',
        section: 'aprovacao',
        label: 'Ativação / cashback',
        renderValue: (p) => {
          const parts: string[] = [];
          if (p.activationFee) parts.push(`Ativação: ${formatBRL(p.activationFee, false)}`);
          if (p.cashback) parts.push(`Cashback: ${formatBRL(p.cashback, false)}`);
          return parts.length > 0 ? parts.join(' · ') : 'Sem taxa / cashback informado';
        },
        compareKey: (p) => `${p.activationFee ?? 0}|${p.cashback ?? 0}`,
      },
      {
        key: 'phase1Daily',
        section: 'fases',
        label: 'Perda diária · Fase 1 (Avaliação)',
        renderValue: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'avaliacao');
          if (!ph) return 'Confirmar';
          const badge = getDailyLossConsequenceBadge(ph.dailyLossConsequence);
          return (
            <div className="space-y-0.5 text-xs">
              <div className={`font-semibold ${badge.className}`}>{badge.label}</div>
              <div className="text-slate-600 dark:text-slate-400 leading-snug">{ph.dailyLoss}</div>
            </div>
          );
        },
        compareKey: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'avaliacao');
          return ph ? `${ph.dailyLossConsequence}|${normalizeCmp(ph.dailyLoss)}` : 'ni';
        },
      },
      {
        key: 'phase2Daily',
        section: 'fases',
        label: 'Perda diária · Fase 2 (Simulador / Incubadora)',
        renderValue: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'simulador_remunerado');
          if (!ph) return 'Confirmar';
          const badge = getDailyLossConsequenceBadge(ph.dailyLossConsequence);
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-slate-900 dark:text-slate-100">{ph.name}</div>
              <div className={`font-semibold ${badge.className}`}>{badge.label}</div>
              <div className="text-slate-600 dark:text-slate-400 leading-snug">{ph.dailyLoss}</div>
            </div>
          );
        },
        compareKey: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'simulador_remunerado');
          return ph ? `${ph.dailyLossConsequence}|${normalizeCmp(ph.dailyLoss)}` : 'ni';
        },
      },
      {
        key: 'phase3Daily',
        section: 'fases',
        label: 'Perda diária · Fase 3 (Conta Real)',
        renderValue: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'conta_real');
          if (!ph) return 'Confirmar';
          const badge = getDailyLossConsequenceBadge(ph.dailyLossConsequence);
          return (
            <div className="space-y-0.5 text-xs">
              <div className={`font-semibold ${badge.className}`}>{badge.label}</div>
              <div className="text-slate-600 dark:text-slate-400 leading-snug">{ph.dailyLoss}</div>
            </div>
          );
        },
        compareKey: (p) => {
          const ph = getFirmPhaseRule(p.firm, 'conta_real');
          return ph ? `${ph.dailyLossConsequence}|${normalizeCmp(ph.dailyLoss)}` : 'ni';
        },
      },
      {
        key: 'inactivity',
        section: 'fases',
        label: 'Inatividade',
        renderValue: (p) =>
          getFirmRuleProfile(p.firm)?.inactivityRule || 'Confirmar no regulamento oficial',
        compareKey: (p) => normalizeCmp(getFirmRuleProfile(p.firm)?.inactivityRule || 'ni'),
      },
      {
        key: 'activationDeadline',
        section: 'fases',
        label: 'Prazo para ativar',
        renderValue: (p) =>
          getFirmRuleProfile(p.firm)?.activationDeadline || 'Confirmar no regulamento oficial',
        compareKey: (p) => normalizeCmp(getFirmRuleProfile(p.firm)?.activationDeadline || 'ni'),
      },
      {
        key: 'taxNote',
        section: 'fases',
        label: 'Imposto / retenções',
        renderValue: (p) =>
          getFirmRuleProfile(p.firm)?.taxNote || 'Confirmar no contrato vigente',
        compareKey: (p) => normalizeCmp(getFirmRuleProfile(p.firm)?.taxNote || 'ni'),
      },
      {
        key: 'drawdown',
        section: 'eliminacao',
        label: 'Drawdown / Stop Máx.',
        renderValue: (p) => (
          <div>
            <div
              className={`font-medium ${
                p.ddType === 'Trailing Intradiário'
                  ? 'text-red-700 dark:text-red-400'
                  : p.ddType === 'Estático'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : p.ddType === 'A Confirmar'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {p.ddType}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {formatBRL(p.drawdown, false)}
            </div>
          </div>
        ),
        compareKey: (p) => `${p.ddType}|${Math.round(p.drawdown)}`,
      },
      {
        key: 'dailyStop',
        section: 'eliminacao',
        label: 'Stop diário cadastrado',
        renderValue: (p) => {
          const varies = getFirmRuleProfile(p.firm)?.dailyLossVariesByPhase;
          return (
            <div className="space-y-0.5">
              {p.dailyStop ? (
                <div className="font-mono tabular-nums font-medium text-amber-800 dark:text-amber-300">
                  {formatBRL(p.dailyStop, false)}
                </div>
              ) : (
                <div>Sem limite fixo na Fase 1</div>
              )}
              {varies && (
                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                  varia conforme a fase (veja acima)
                </div>
              )}
            </div>
          );
        },
        compareKey: (p) => (p.dailyStop ? String(Math.round(p.dailyStop)) : 'none'),
      },
      {
        key: 'maxContracts',
        section: 'eliminacao',
        label: 'Limite de contratos',
        renderValue: (p) => (
          <span className="font-mono tabular-nums font-medium">
            {getPlanContractBreakdown(p)}
          </span>
        ),
        compareKey: (p) => getPlanContractBreakdown(p),
      },
      {
        key: 'closeTime',
        section: 'eliminacao',
        label: 'Horário de zeragem',
        renderValue: (p) => p.closeTime || 'Confirmar',
        compareKey: (p) => normalizeCmp(p.closeTime || 'confirmar'),
      },
      {
        key: 'newsRule',
        section: 'eliminacao',
        label: 'Notícias / Copy',
        renderValue: (p) => p.newsRule || 'Confirmar no regulamento',
        compareKey: (p) => normalizeCmp(p.newsRule || 'confirmar'),
      },
      {
        key: 'overnightRule',
        section: 'eliminacao',
        label: 'Overnight / Swing',
        renderValue: (p) => p.overnightRule || 'Confirmar no regulamento',
        compareKey: (p) => normalizeCmp(p.overnightRule || 'confirmar'),
      },
      {
        key: 'platformRule',
        section: 'eliminacao',
        label: 'Plataforma / mensalidade',
        renderValue: (p) =>
          getFirmRuleProfile(p.firm)?.platformRule || 'Manter plataforma ativa na conta financiada.',
        compareKey: (p) =>
          normalizeCmp(getFirmRuleProfile(p.firm)?.platformRule || 'padrao'),
      },
      {
        key: 'traps',
        section: 'eliminacao',
        label: 'Pegadinhas e exceções',
        renderValue: (p) => {
          const traps = getPlanTraps(p);
          if (traps.length === 0) {
            return (
              <span className="text-xs text-emerald-700 dark:text-emerald-400">
                Sem alertas específicos
              </span>
            );
          }
          return (
            <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-300 leading-snug">
              {traps.map((trap, i) => (
                <li key={i} className="flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{trap}</span>
                </li>
              ))}
            </ul>
          );
        },
        compareKey: (p) => normalizeCmp(getPlanTraps(p).join('|')),
      },
    ],
    [range.priceBasis, todayIso],
  );

  const annotatedRows = useMemo(() => {
    return comparisonRows.map((row) => {
      const keys = comparedPlans.map((p) => row.compareKey(p));
      const allEqual = comparedPlans.length >= 2 && new Set(keys).size === 1;
      return { row, allEqual };
    });
  }, [comparisonRows, comparedPlans]);

  const visibleComparisonRows = useMemo(
    () => (onlyDifferences ? annotatedRows.filter((item) => !item.allEqual) : annotatedRows),
    [annotatedRows, onlyDifferences],
  );

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rangeMatchedPlans
      .filter((p) => {
        if (firmFilter !== 'ALL' && p.firm !== firmFilter) return false;
        if (tableModalityFilter !== 'all' && classifyPlanModality(p) !== tableModalityFilter) {
          return false;
        }
        if (onlyAlerts) {
          const hasAlert =
            p.ddType === 'Trailing Intradiário' ||
            p.ddType === 'A Confirmar' ||
            getPlanTraps(p).length > 0;
          if (!hasAlert) return false;
        }
        if (q) {
          const hay = `${p.firm} ${p.name} ${p.category} ${p.consistencyRule || ''} ${(p.redFlags || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const firmCmp = a.firm.localeCompare(b.firm);
        if (firmCmp !== 0) return firmCmp;
        return a.target - b.target;
      });
  }, [rangeMatchedPlans, firmFilter, tableModalityFilter, onlyAlerts, search]);

  const approvalRows = visibleComparisonRows.filter((i) => i.row.section === 'aprovacao');
  const phaseRows = visibleComparisonRows.filter((i) => i.row.section === 'fases');
  const eliminationRows = visibleComparisonRows.filter((i) => i.row.section === 'eliminacao');
  const visibleProfiles = useMemo(
    () =>
      selectedFirmTab === 'ALL'
        ? FIRM_RULE_PROFILES
        : FIRM_RULE_PROFILES.filter((p) => p.firm === selectedFirmTab),
    [selectedFirmTab],
  );

  const renderSectionRows = (
    title: string,
    subtitle: string,
    items: typeof visibleComparisonRows,
    colSpan: number,
  ) => {
    if (items.length === 0) return null;
    return (
      <>
        <tr className="bg-slate-100/80 dark:bg-slate-800/70">
          <td colSpan={colSpan} className="py-2 px-4">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</div>
          </td>
        </tr>
        {items.map(({ row, allEqual }) => (
          <tr
            key={row.key}
            className={
              allEqual
                ? 'bg-emerald-50/35 dark:bg-emerald-950/15'
                : 'bg-white dark:bg-slate-900'
            }
          >
            <td className="py-2.5 px-4 align-top text-slate-700 dark:text-slate-300 font-medium">
              <div className="flex flex-col gap-1">
                <span>{row.label}</span>
                {comparedPlans.length >= 2 && (
                  <span
                    className={`inline-flex w-fit items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      allEqual
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                    }`}
                  >
                    {allEqual ? 'Igual' : 'Difere'}
                  </span>
                )}
              </div>
            </td>
            {comparedPlans.map((plan) => (
              <td
                key={plan.id}
                className="py-2.5 px-4 align-top text-slate-800 dark:text-slate-200 leading-snug"
              >
                {row.renderValue(plan)}
              </td>
            ))}
          </tr>
        ))}
      </>
    );
  };

  return (
    <div className="space-y-10">
      {/* Header */}
      <section className="space-y-1.5 max-w-3xl">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Regulamentos de todas as mesas ({firms.length} mesas · {allPlans.length} planos)
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Entenda primeiro o que vale para todas as mesas, compare lado a lado exatamente o que é igual e o que muda entre planos de empresas distintas e confira as pegadinhas antes de comprar.
        </p>
      </section>

      {/* 1. Regras comuns a todas as mesas */}
      <section aria-label="Regras comuns a todas as mesas" className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            1. Regras comuns a todas as mesas
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Condições básicas que se repetem praticamente em qualquer mesa proprietária — atenção especial ao que elimina sua conta mesmo estando positivo.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {COMMON_FIRM_RULES.map((rule) => {
            const isElimination = rule.kind === 'eliminacao';
            return (
              <div
                key={rule.title}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {rule.title}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap shrink-0 ${
                      isElimination
                        ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                    }`}
                  >
                    {isElimination ? (
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    )}
                    {isElimination ? 'Elimina' : 'Aprovação / saque'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {rule.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Comparador lado a lado de regulamentos */}
      <section aria-label="Comparador lado a lado de regulamentos" className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              2. Comparador lado a lado de regulamentos ({comparedPlans.length}/5 planos)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compare até 5 planos lado a lado (1 por mesa por padrão) filtrando por preço de compra, meta de aprovação, alavancagem (DD ÷ Preço) e modalidade. Linhas verdes são iguais; linhas âmbar mostram o que muda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { value: 'sem_prazo', label: 'Sem Prazo' },
                { value: 'prazo_fixo', label: 'Prazo Fixo' },
                { value: 'direto_remunerado', label: 'Simulador Remunerado' },
                { value: 'all', label: 'Todas' },
              ] as Array<{ value: ModalityFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => handleChangeModality(opt.value)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  modalityFilter === opt.value
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          {/* Range Filters: Purchase Price + Approval Target + Min Leverage */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Purchase Price Range */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Faixa de preço de compra (R$)
                </span>
                <div
                  role="group"
                  aria-label="Base de preço para filtro"
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]"
                >
                  {(
                    [
                      { value: 'current', label: 'Preço atual (promo)' },
                      { value: 'full', label: 'Preço cheio' },
                    ] as Array<{ value: RegulationPriceBasis; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateRange({ priceBasis: opt.value })}
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        range.priceBasis === opt.value
                          ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Mínimo (ex: 150)"
                  aria-label="Preço de compra mínimo"
                  value={range.minPrice ?? ''}
                  onChange={(e) => updateRange({ minPrice: parseOptionalInput(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <input
                  type="number"
                  min={0}
                  step={50}
                  placeholder="Máximo (ex: 500)"
                  aria-label="Preço de compra máximo"
                  value={range.maxPrice ?? ''}
                  onChange={(e) => updateRange({ maxPrice: parseOptionalInput(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {PRICE_PRESETS.map((preset) => {
                  const active = range.minPrice === preset.min && range.maxPrice === preset.max;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updateRange({ minPrice: preset.min, maxPrice: preset.max })}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

            {/* Approval Target Range */}
            <div className="space-y-2.5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-6">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Faixa de meta de aprovação (R$)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectablePlans.length} planos · {selectableFirmsCount}{' '}
                  {selectableFirmsCount === 1 ? 'mesa' : 'mesas'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="number"
                  min={0}
                  step={500}
                  placeholder="Mínima (ex: 2000)"
                  aria-label="Meta de aprovação mínima"
                  value={range.minTarget ?? ''}
                  onChange={(e) => updateRange({ minTarget: parseOptionalInput(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <input
                  type="number"
                  min={0}
                  step={500}
                  placeholder="Máxima (ex: 5000)"
                  aria-label="Meta de aprovação máxima"
                  value={range.maxTarget ?? ''}
                  onChange={(e) => updateRange({ maxTarget: parseOptionalInput(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {TARGET_PRESETS.map((preset) => {
                  const active = range.minTarget === preset.min && range.maxTarget === preset.max;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updateRange({ minTarget: preset.min, maxTarget: preset.max })}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

            {/* Minimum Leverage Filter (DD ÷ Price >= X) */}
            <div className="space-y-2.5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Alavancagem (DD ÷ Preço)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mínimo ≥ X
                </span>
              </div>

              <input
                type="number"
                min={0}
                step={0.5}
                placeholder="Mínima ≥ x (ex: 8)"
                aria-label="Alavancagem mínima DD dividido por Preço"
                value={range.minLeverage ?? ''}
                onChange={(e) => updateRange({ minLeverage: parseOptionalInput(e.target.value) })}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                {LEVERAGE_PRESETS.map((preset) => {
                  const active = range.minLeverage === preset.value;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => updateRange({ minLeverage: preset.value })}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
          </div>

          {/* Secondary comparator controls */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={compareFirmFilter}
                onChange={(e) => setCompareFirmFilter(e.target.value)}
                aria-label="Filtrar planos disponíveis para seleção no comparador"
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">Todas as mesas nos seletores</option>
                {firms.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyDifferences}
                  onChange={(e) => setOnlyDifferences(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600"
                />
                Mostrar apenas o que difere
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(hasRangeFilter || compareFirmFilter !== 'ALL' || modalityFilter !== 'sem_prazo') && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Limpar filtros
                </button>
              )}

              {compareIds.length < 5 && (
                <button
                  type="button"
                  onClick={addCompareSlot}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-teal-700/30 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Adicionar plano ({compareIds.length}/5)
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {comparedPlans.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum plano encontrado nessa faixa de compra e meta. Ajuste os filtros acima ou clique em &ldquo;Limpar filtros&rdquo;.
            </div>
          ) : (
            <>
              <div className="lg:hidden px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                Deslize lateralmente para comparar os planos →
              </div>
              <div className="overflow-x-auto table-scroll">
                <table className="w-full text-sm border-collapse min-w-[1060px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50">
                    <th className="py-3 px-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 w-44 align-top">
                      Regra / Critério
                    </th>
                    {comparedPlans.map((plan, idx) => {
                      const options = selectablePlans.some((p) => p.id === plan.id)
                        ? selectablePlans
                        : [plan, ...selectablePlans];
                      return (
                        <th
                          key={plan.id}
                          className="py-3 px-3 text-left align-top min-w-[180px]"
                        >
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                              {plan.firm}
                            </span>
                            {comparedPlans.length > 2 && (
                              <button
                                type="button"
                                onClick={() => toggleComparePlan(plan.id)}
                                aria-label={`Remover ${plan.firm} ${plan.name}`}
                                className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          <select
                            aria-label={`Escolher plano ${idx + 1} para comparar`}
                            value={plan.id}
                            onChange={(e) => replaceCompareSlot(idx, e.target.value)}
                            className="w-full px-2 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          >
                            {options.map((opt) => {
                              const { effectivePrice } = getRegulationPlanPrice(
                                opt,
                                range.priceBasis,
                                todayIso,
                              );
                              return (
                                <option
                                  key={opt.id}
                                  value={opt.id}
                                  disabled={opt.id !== plan.id && compareIds.includes(opt.id)}
                                >
                                  {opt.firm} — {opt.name} ·{' '}
                                  {effectivePrice !== null ? formatBRL(effectivePrice, false) : 'N/I'}{' '}
                                  | Meta {formatBRL(opt.target, false)}
                                </option>
                              );
                            })}
                          </select>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-[13px]">
                  {renderSectionRows(
                    'Para aprovar e sacar',
                    'Meta, prazo, dias mínimos, consistência, repasse e condições de retirada.',
                    approvalRows,
                    comparedPlans.length + 1,
                  )}
                  {renderSectionRows(
                    'Regras por fase (Avaliação → Simulador / Incubadora → Conta Real)',
                    'O limite de perda diário, a consistência e o direito a saque mudam de acordo com a etapa em que você está.',
                    phaseRows,
                    comparedPlans.length + 1,
                  )}
                  {renderSectionRows(
                    'Regras que eliminam e pegadinhas',
                    'Limites de perda, contratos (WIN/WDO), zeragem, plataforma e exceções importantes de cada plano.',
                    eliminationRows,
                    comparedPlans.length + 1,
                  )}
                  {visibleComparisonRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={comparedPlans.length + 1}
                        className="py-8 px-4 text-center text-sm text-emerald-700 dark:text-emerald-400"
                      >
                        Os planos selecionados possuem regras idênticas nos campos cadastrados. Desmarque “Mostrar apenas o que difere” para ver tudo.
                      </td>
                    </tr>
                  )}
                </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>

      {/* 3. Matriz completa por fase de cada mesa (5 mesas) */}
      <section aria-label="Matriz completa de regulamentos por fase" className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              3. Matriz completa por fase de cada mesa ({FIRM_RULE_PROFILES.length} mesas)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cada etapa (Avaliação → Simulador Remunerado / Incubadora → Conta Real) detalhada com o que está confirmado na página oficial e o que exige leitura do termo individual. Revisado em <strong>29/12/2026</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar matriz por mesa">
            <button
              type="button"
              role="tab"
              aria-selected={selectedFirmTab === 'ALL'}
              onClick={() => setSelectedFirmTab('ALL')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                selectedFirmTab === 'ALL'
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              Todas ({FIRM_RULE_PROFILES.length})
            </button>
            {FIRM_RULE_PROFILES.map((profile) => (
              <button
                key={profile.firm}
                type="button"
                role="tab"
                aria-selected={selectedFirmTab === profile.firm}
                onClick={() => setSelectedFirmTab(profile.firm)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedFirmTab === profile.firm
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {profile.firm}
              </button>
            ))}
          </div>
        </div>

        {/* Verification legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-300">Status de auditoria:</span>
          <span className="inline-flex items-center gap-1">
            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 font-medium">
              Confirmado
            </span>
            verificado na página oficial
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 font-medium">
              Parcial
            </span>
            há variações por linha/plano
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-medium">
              Confirmar no termo
            </span>
            valor individual no contrato/PDF
          </span>
        </div>

        <div className="space-y-5">
          {visibleProfiles.map((profile) => {
            const firmCount = allPlans.filter((p) =>
              p.firm.toLowerCase().includes(profile.firm.toLowerCase()),
            ).length;
            return (
              <article
                key={profile.firm}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                        {profile.firm}
                      </h3>
                      {profile.dailyLossVariesByPhase && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          Perda diária muda por fase
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {firmCount} planos · Zeragem {profile.closeTime} · {profile.drawdownDefault} · Auditado em {formatDateBR(profile.auditedAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {profile.sources.map((src) => {
                      const safeUrl = safeExternalUrl(src.url);
                      if (!safeUrl) return null;
                      return (
                        <a
                          key={src.url}
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                        >
                          {src.label}
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      );
                    })}
                  </div>
                </div>

                {/* Phase shift summary banner */}
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>Resumo da transição de fases:</strong> {profile.phaseSummaryHeadline}
                </div>

                {/* 3-phase breakdown — mobile stacked cards */}
                <div className="md:hidden space-y-2.5">
                  {profile.phases.map((ph) => {
                    const vBadge = getVerificationBadge(ph.verification);
                    const dBadge = getDailyLossConsequenceBadge(ph.dailyLossConsequence);
                    return (
                      <div
                        key={ph.stage}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {ph.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {ph.environment}
                            </div>
                          </div>
                          <span
                            className={`inline-flex shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap ${vBadge.className}`}
                          >
                            {vBadge.label}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className={`font-semibold text-[11px] ${dBadge.className}`}>
                            Perda diária: {dBadge.label}
                          </div>
                          <p className="text-slate-700 dark:text-slate-300 leading-snug">
                            {ph.dailyLoss}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-medium">
                              Perda total / corte
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.maxLoss}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-medium">
                              Consistência
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.consistency}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-medium">
                              Contratos
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.contracts}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-medium">
                              Ciclo / dias mín.
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.minDaysAndCycle}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block font-medium">
                              Repasse / saque
                            </span>
                            <span className="text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.payoutAndWithdraw}
                            </span>
                          </div>
                        </div>

                        {ph.sourceNote && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug pt-1 border-t border-slate-100 dark:border-slate-800">
                            {ph.sourceNote}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 3-phase breakdown table — desktop */}
                <div className="hidden md:block overflow-x-auto table-scroll rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs border-collapse min-w-[920px]">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-left text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-3 font-semibold w-[17%]">Fase / Ambiente</th>
                        <th className="py-2.5 px-3 font-semibold w-[22%]">Perda diária (e efeito)</th>
                        <th className="py-2.5 px-3 font-semibold w-[17%]">Perda total / corte</th>
                        <th className="py-2.5 px-3 font-semibold w-[20%]">Consistência, contratos e ciclo</th>
                        <th className="py-2.5 px-3 font-semibold w-[16%]">Repasse / saque</th>
                        <th className="py-2.5 px-3 font-semibold w-[8%]">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {profile.phases.map((ph) => {
                        const vBadge = getVerificationBadge(ph.verification);
                        const dBadge = getDailyLossConsequenceBadge(ph.dailyLossConsequence);
                        return (
                          <tr key={ph.stage} className="align-top bg-white dark:bg-slate-900">
                            <td className="py-3 px-3 space-y-0.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {ph.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ph.environment}
                              </div>
                            </td>
                            <td className="py-3 px-3 space-y-1 leading-snug">
                              <div className={`font-semibold text-[11px] ${dBadge.className}`}>
                                {dBadge.label}
                              </div>
                              <div className="text-slate-700 dark:text-slate-300">{ph.dailyLoss}</div>
                            </td>
                            <td className="py-3 px-3 text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.maxLoss}
                            </td>
                            <td className="py-3 px-3 space-y-1 text-slate-700 dark:text-slate-300 leading-snug">
                              <div><strong>Consistência:</strong> {ph.consistency}</div>
                              <div><strong>Contratos:</strong> {ph.contracts}</div>
                              <div><strong>Ciclo:</strong> {ph.minDaysAndCycle}</div>
                            </td>
                            <td className="py-3 px-3 text-slate-700 dark:text-slate-300 leading-snug">
                              {ph.payoutAndWithdraw}
                            </td>
                            <td className="py-3 px-3 space-y-1">
                              <span
                                className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap ${vBadge.className}`}
                              >
                                {vBadge.label}
                              </span>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                                {ph.sourceNote}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Operational & fiscal strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-950/60 rounded-lg p-3 border border-slate-100 dark:border-slate-800/80">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Repasse padrão / exceção</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 block">{profile.basePayout}</span>
                    <span className="text-[11px] text-amber-700 dark:text-amber-400">{profile.payoutException}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Inatividade</span>
                    <span className="text-slate-800 dark:text-slate-200 leading-snug">{profile.inactivityRule}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Ativação & CPF</span>
                    <span className="text-slate-800 dark:text-slate-200 block leading-snug">{profile.activationDeadline}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{profile.maxAccountsPerCpf}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Imposto / Nota Fiscal</span>
                    <span className="text-slate-800 dark:text-slate-200 leading-snug">{profile.taxNote}</span>
                  </div>
                </div>

                {/* Key traps + prohibitions */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs pt-1">
                  <div className="lg:col-span-2 space-y-1.5">
                    <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Principais pegadinhas e exceções
                    </div>
                    <ul className="space-y-1 text-slate-700 dark:text-slate-300 leading-snug list-disc list-inside">
                      {profile.keyTraps.map((trap) => (
                        <li key={trap}>{trap}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-semibold text-red-700 dark:text-red-400">
                      Proibições críticas
                    </div>
                    <ul className="space-y-1 text-slate-700 dark:text-slate-300 leading-snug list-disc list-inside">
                      {profile.prohibitions.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      Plataforma: {profile.platformRule}
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Aviso de transparência: regulamentos de mesas proprietárias mudam com frequência (especialmente em Conta Real e campanhas promocionais). Sempre confira o PDF/termo oficial vigente antes de comprar ou ativar sua conta.
        </p>
      </section>

      {/* 4. Todos os planos e alertas */}
      <section aria-label="Lista completa de regulamentos por plano" className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              4. Todos os planos e alertas ({filteredPlans.length} de {allPlans.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Marque as caixas para enviar até 5 planos para o comparador lado a lado acima.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative block">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar plano ou regra..."
                aria-label="Buscar plano ou regra"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </label>

            <select
              value={firmFilter}
              onChange={(e) => setFirmFilter(e.target.value)}
              aria-label="Filtrar regulamentos por mesa"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">Todas as mesas ({firms.length})</option>
              {firms.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>

            <select
              value={tableModalityFilter}
              onChange={(e) => setTableModalityFilter(e.target.value as ModalityFilter)}
              aria-label="Filtrar regulamentos por modalidade"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todas as modalidades</option>
              <option value="sem_prazo">Sem Prazo</option>
              <option value="prazo_fixo">Prazo Fixo</option>
              <option value="direto_remunerado">Simulador Remunerado</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyAlerts}
                onChange={(e) => setOnlyAlerts(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600"
              />
              Só com alertas ou pegadinhas
            </label>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredPlans.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum regulamento corresponde aos filtros selecionados.
            </div>
          ) : (
            <>
              {/* Mobile card list */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredPlans.map((p) => {
                  const siteUrl = safeExternalUrl(p.sourceUrl);
                  const rulesUrl = safeExternalUrl(p.rulesUrl);
                  const isTrailing = p.ddType === 'Trailing Intradiário';
                  const isChecked = compareIds.includes(p.id);
                  const payout = parsePayoutSummary(p);
                  const traps = getPlanTraps(p);
                  const canOpenRisk = onOpenRisk && (!onlyLvlActive || isLvlPlan(p));
                  const { effectivePrice, activationFee } = getRegulationPlanPrice(
                    p,
                    range.priceBasis,
                    todayIso,
                  );

                  return (
                    <div key={p.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleComparePlan(p.id)}
                          aria-label={`Comparar regulamento de ${p.firm} ${p.name}`}
                          className="mt-1 rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                            {p.firm} — {p.name}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            Compra {formatBRL(effectivePrice)}
                            {activationFee > 0 ? ` (ativ. ${formatBRL(activationFee, false)})` : ''} · Meta {formatBRL(p.target, false)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {getModalityLabel(classifyPlanModality(p))} · {getPlanContractBreakdown(p)}
                            {p.closeTime ? ` · Zeragem ${p.closeTime}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2.5 border border-slate-100 dark:border-slate-800/80">
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Drawdown</span>
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              isTrailing
                                ? 'text-red-700 dark:text-red-400'
                                : p.ddType === 'Estático'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : p.ddType === 'A Confirmar'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {isTrailing && <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />}
                            {p.ddType}
                          </span>
                          <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatBRL(p.drawdown, false)}
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Stop diário</span>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {p.dailyStop ? formatBRL(p.dailyStop, false) : 'S/ fixo F1'}
                          </div>
                          {getFirmRuleProfile(p.firm)?.dailyLossVariesByPhase && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400">
                              varia p/ fase
                            </div>
                          )}
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Prazo / Mín.</span>
                          <div className="text-slate-800 dark:text-slate-200">
                            {p.maxDays ? `Até ${p.maxDays}d` : 'Sem prazo'} · Mín. {p.minDays ? `${p.minDays}d` : 'N/I'}
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Repasse</span>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {payout.headline}
                          </div>
                        </div>
                        <div className="col-span-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Consistência</span>
                          <div className="text-slate-700 dark:text-slate-300 leading-snug">
                            {p.consistencyRule || 'Confirmar'}
                          </div>
                        </div>
                      </div>

                      {traps.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                          {traps.slice(0, 3).map((flag, i) => (
                            <li key={i} className="flex items-start gap-1">
                              <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                              <span>{flag}</span>
                            </li>
                          ))}
                          {traps.length > 3 && (
                            <li className="text-slate-500 dark:text-slate-400">
                              +{traps.length - 3} alerta(s) — marque para comparar acima
                            </li>
                          )}
                        </ul>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-1 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          Rev. {formatDateBR(p.reviewedAt)}
                        </span>
                        {siteUrl && (
                          <a
                            href={siteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                          >
                            Site <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                        {rulesUrl && (
                          <a
                            href={rulesUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap"
                          >
                            Regulamento <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                        {canOpenRisk && (
                          <button
                            type="button"
                            onClick={() => onOpenRisk(p.id)}
                            className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Gestão <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onEditPlan(p)}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            Editar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block overflow-x-auto table-scroll">
                <table className="w-full text-sm border-collapse min-w-[1120px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-3 text-center w-10">
                      <span className="sr-only">Comparar</span>
                    </th>
                    <th className="py-3 px-3 text-left font-medium">Mesa / Plano</th>
                    <th className="py-3 px-3 text-left font-medium">Drawdown</th>
                    <th className="py-3 px-3 text-right font-medium">Stop diário</th>
                    <th className="py-3 px-3 text-left font-medium">Consistência</th>
                    <th className="py-3 px-3 text-left font-medium">Prazo / Dias mín.</th>
                    <th className="py-3 px-3 text-left font-medium">Repasse (base / exceção)</th>
                    <th className="py-3 px-3 text-left font-medium">Pegadinhas & Revisão</th>
                    <th className="py-3 px-3 text-right font-medium">Fontes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredPlans.map((p) => {
                    const siteUrl = safeExternalUrl(p.sourceUrl);
                    const rulesUrl = safeExternalUrl(p.rulesUrl);
                    const isTrailing = p.ddType === 'Trailing Intradiário';
                    const isChecked = compareIds.includes(p.id);
                    const payout = parsePayoutSummary(p);
                    const traps = getPlanTraps(p);
                    const canOpenRisk = onOpenRisk && (!onlyLvlActive || isLvlPlan(p));

                    return (
                      <tr
                        key={p.id}
                        className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/35"
                      >
                        <td className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleComparePlan(p.id)}
                            aria-label={`Comparar regulamento de ${p.firm} ${p.name}`}
                            className="rounded border-slate-300 dark:border-slate-700 text-teal-700 focus:ring-teal-600 cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                            {p.firm} — {p.name}
                          </div>
                          {(() => {
                            const { effectivePrice, activationFee } = getRegulationPlanPrice(
                              p,
                              range.priceBasis,
                              todayIso,
                            );
                            return (
                              <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums mt-0.5">
                                Compra {formatBRL(effectivePrice)}
                                {activationFee > 0 ? ` (incl. ativ. ${formatBRL(activationFee, false)})` : ''} · Meta {formatBRL(p.target, false)}
                              </div>
                            );
                          })()}
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {getModalityLabel(classifyPlanModality(p))} · Limite {getPlanContractBreakdown(p)}
                            {p.closeTime ? ` · Zeragem ${p.closeTime}` : ''}
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                              isTrailing
                                ? 'text-red-700 dark:text-red-400'
                                : p.ddType === 'Estático'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : p.ddType === 'A Confirmar'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {isTrailing && <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                            {p.ddType}
                          </span>
                          <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatBRL(p.drawdown, false)}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          <div>{p.dailyStop ? formatBRL(p.dailyStop, false) : 'S/ fixo F1'}</div>
                          {getFirmRuleProfile(p.firm)?.dailyLossVariesByPhase && (
                            <div className="text-[10px] font-sans text-amber-700 dark:text-amber-400 whitespace-nowrap">
                              varia p/ fase
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-[160px]">
                          {p.consistencyRule || 'Confirmar'}
                        </td>

                        <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                          <div>{p.maxDays ? `Até ${p.maxDays} dias` : 'Sem prazo'}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Mín.: {p.minDays ? `${p.minDays} dias` : 'N/I'}
                          </div>
                        </td>

                        <td className="py-3 px-3 max-w-[190px]">
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {payout.headline}
                          </div>
                          {payout.exceptionNote && (
                            <div
                              className={`text-[11px] leading-snug ${
                                payout.isPromoException || payout.isConditional
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {payout.exceptionNote}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {p.payoutDays || 'Prazo saque N/I'}
                          </div>
                        </td>

                        <td className="py-3 px-3 max-w-[270px] space-y-1">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Revisado em {formatDateBR(p.reviewedAt)}
                          </div>
                          {traps.length > 0 ? (
                            <ul className="space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                              {traps.slice(0, 4).map((flag, i) => (
                                <li key={i} className="flex items-start gap-1">
                                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                                  <span>{flag}</span>
                                </li>
                              ))}
                              {traps.length > 4 && (
                                <li className="text-slate-500 dark:text-slate-400">
                                  +{traps.length - 4} alerta(s) — marque para comparar acima
                                </li>
                              )}
                            </ul>
                          ) : (
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              Sem alertas específicos
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right">
                          <div className="flex flex-col items-end gap-1">
                            {siteUrl && (
                              <a
                                href={siteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                              >
                                Site <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {rulesUrl && (
                              <a
                                href={rulesUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap"
                              >
                                Regulamento <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {canOpenRisk && (
                              <button
                                type="button"
                                onClick={() => onOpenRisk(p.id)}
                                className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                              >
                                Gestão <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onEditPlan(p)}
                                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 mt-0.5 cursor-pointer whitespace-nowrap"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                                Editar
                              </button>
                            )}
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
  );
}
