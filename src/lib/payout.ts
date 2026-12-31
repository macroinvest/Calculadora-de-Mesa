import type { PlanFormat, PropPlan } from '../types';

export interface PayoutSummary {
  /** Real base/permanent payout percentage, or null if conditional/unconfirmed without club */
  basePct: number | null;
  /** Primary headline text (e.g. "90%", "85%", "100%*") */
  headline: string;
  /** Secondary note clarifying promo exception, club requirement, or optional upgrade */
  exceptionNote: string | null;
  /** True when headline differs from permanent rule due to a temporary promo */
  isPromoException: boolean;
  /** True when payout depends on a club/membership/add-on condition */
  isConditional: boolean;
}

export function parsePayoutSummary(
  plan: Pick<PropPlan, 'payoutPct' | 'payoutNote'>,
): PayoutSummary {
  const note = (plan.payoutNote || '').trim();
  const rawPct =
    typeof plan.payoutPct === 'number' && Number.isFinite(plan.payoutPct)
      ? Math.round(plan.payoutPct)
      : null;

  // Case 1: Temporary promo payout followed by permanent rate (e.g. "100% por 3 meses, depois 90%")
  const laterMatch = note.match(/depois\s*(\d{2,3})\s*%/i);
  if (laterMatch) {
    const permanentPct = Number(laterMatch[1]);
    const promoMatch = note.match(/(\d{2,3})\s*%\s*por\s*([^,;.·]+)/i);
    const exceptionText = promoMatch
      ? `Exceção: ${promoMatch[1]}% por ${promoMatch[2].trim()}`
      : rawPct !== null && rawPct > permanentPct
        ? `Exceção inicial: ${rawPct}% (temporário)`
        : note;
    return {
      basePct: permanentPct,
      headline: `${permanentPct}%`,
      exceptionNote: exceptionText,
      isPromoException: true,
      isConditional: false,
    };
  }

  // Case 2: Club / conditional 100% payout (e.g. "Repasse 100% (WeClub/Mesa Real)")
  if (/weclub|clube|club\b/i.test(note)) {
    return {
      basePct: null,
      headline: rawPct !== null ? `${rawPct}%*` : 'A confirmar',
      exceptionNote: 'Condicional (WeClub / Mesa Real) — confirmar % fora do clube',
      isPromoException: false,
      isConditional: true,
    };
  }

  // Case 3: Base rate with optional paid add-on upgrade (e.g. "85% padrão (até 95% com adicional)")
  const upToMatch = note.match(/at[eé]\s*(\d{2,3})\s*%\s*com\s*adicional/i);
  if (upToMatch && rawPct !== null) {
    return {
      basePct: rawPct,
      headline: `${rawPct}%`,
      exceptionNote: `Opcional até ${upToMatch[1]}% com adicional`,
      isPromoException: false,
      isConditional: true,
    };
  }

  // Case 4: Standard flat rate (clean up redundant "Repasse XX%" prefix if present)
  const cleanNote = note.replace(/^repasse\s+\d{2,3}%\s*[·\-–]?\s*/i, '').trim();
  return {
    basePct: rawPct,
    headline: rawPct !== null ? `${rawPct}%` : 'A confirmar',
    exceptionNote: cleanNote || null,
    isPromoException: false,
    isConditional: false,
  };
}

export function classifyPlanModality(
  plan: Pick<PropPlan, 'name' | 'category' | 'maxDays'>,
): Exclude<PlanFormat, 'avaliacao'> {
  const hay = `${plan.category || ''} ${plan.name || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/fast\s*track|fasttrack|veloz|europass|direto|sem avaliacao|sem exame|remunerado/.test(hay)) {
    return 'direto_remunerado';
  }
  if (plan.maxDays && plan.maxDays > 0) {
    return 'prazo_fixo';
  }
  if (/30\s*dias|60\s*dias|90\s*dias/.test(hay)) {
    return 'prazo_fixo';
  }
  return 'sem_prazo';
}

export const DEFAULT_SIMULADOR_REMUNERADO_DAYS = 45;
export const DEFAULT_SEM_PRAZO_DAYS = 75;

export function getDefaultApprovalDaysForPlan(
  plan: Pick<PropPlan, 'name' | 'category' | 'maxDays'>,
): number {
  if (classifyPlanModality(plan) === 'direto_remunerado') {
    return DEFAULT_SIMULADOR_REMUNERADO_DAYS;
  }
  if (plan.maxDays && plan.maxDays > 0) {
    return Math.max(1, Math.min(365, Math.round(plan.maxDays)));
  }
  return DEFAULT_SEM_PRAZO_DAYS;
}

export function getModalityLabel(format: Exclude<PlanFormat, 'avaliacao'>): string {
  switch (format) {
    case 'direto_remunerado':
      return 'Simulador Remunerado';
    case 'prazo_fixo':
      return 'Prazo Fixo';
    case 'sem_prazo':
    default:
      return 'Sem Prazo';
  }
}
