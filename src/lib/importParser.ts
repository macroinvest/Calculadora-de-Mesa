import type { AssetCode, DrawdownType, ExtractedPlanDraft, PropPlan } from '../types';
import { slugifyPlanId } from './format';

export const EXTERNAL_AI_PROMPT = `Analise o print da página de planos/promoção (ou o texto do regulamento) de uma mesa proprietária brasileira e retorne APENAS um JSON válido neste formato (sem texto extra):

{
  "plans": [
    {
      "firm": "Nome da Mesa",
      "name": "Nome do Plano",
      "category": "Ex: Sem Prazo, Direto, Black",
      "asset": "WDO",
      "fee": 330.00,
      "feeFull": 550.00,
      "coupon": "VIRADA40",
      "discountLabel": "40% OFF",
      "promoExpiresAt": "2027-01-31",
      "activationFee": null,
      "cashback": null,
      "target": 1050,
      "drawdown": 1200,
      "ddType": "Estático",
      "dailyStop": null,
      "maxContracts": 10,
      "minDays": null,
      "maxDays": null,
      "consistencyRule": "Ex: 30% ou Sem regra",
      "newsRule": "Ex: Permitido ou Bloqueado 2min antes/depois",
      "overnightRule": "Ex: Não permitido",
      "closeTime": "17:45",
      "payoutPct": 90,
      "payoutNote": "Ex: 100% nos 3 primeiros meses",
      "payoutDays": "Ex: D+5 ou Quinzenal",
      "sourceUrl": "https://...",
      "rulesUrl": "https://...",
      "notes": "Resumo objetivo do plano",
      "redFlags": ["Alertas importantes ou letras miúdas"]
    }
  ]
}

Use "Estático", "EOD (Fim do Dia)", "Trailing Intradiário" ou "A Confirmar" em ddType. Em asset, use "WDO" (para WDO, DOL, Dólar Futuro, Mini-Dólar, B3, Futuros B3 ou planos multiativo WIN/WDO), "WIN" (somente se exclusivo de Mini-Índice/Índice Futuro) ou "CUSTOM". Use null para valores não informados.`;

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeDrawdownType(val: unknown): DrawdownType {
  const s = stripAccents(String(val ?? '').toLowerCase());
  if (s.includes('est') || s.includes('static') || s.includes('fix')) return 'Estático';
  if (s.includes('eod') || s.includes('fim')) return 'EOD (Fim do Dia)';
  if (s.includes('trail') || s.includes('intrad')) return 'Trailing Intradiário';
  return 'A Confirmar';
}

export function normalizeAsset(val: unknown): AssetCode {
  const raw = stripAccents(String(val ?? '')).toUpperCase().trim();
  if (!raw) return 'WDO';

  const hasWdoAlias =
    /\b(WDO|DOL|DOLAR|MINI[-\s]?DOLAR|DOLAR\s*FUTURO|DOLARES)\b/.test(raw);
  const hasWinAlias =
    /\b(WIN|IND|INDICE|INDICES|MINI[-\s]?INDICE|IBOV|IBOVESPA)\b/.test(raw);
  const hasB3Generic =
    /\b(B3|BMF|BM&F|FUTUROS?|FUTUROS?\s*B3|MULTIASSET|MULTI[-\s]?ATIVO)\b/.test(raw);

  // Explicit multi-asset or WDO/B3 futures default to WDO (base reference in MesaLab)
  if (hasWdoAlias && hasWinAlias) return 'WDO';
  if (hasWdoAlias) return 'WDO';
  if (hasWinAlias) return 'WIN';
  if (hasB3Generic) return 'WDO';
  if (/\b(CUSTOM|OUTR\w*|PERSONALIZAD\w*|ACAO|ACOES|CRIPTO|FOREX|FX)\b/.test(raw)) {
    return 'CUSTOM';
  }
  return 'WDO';
}

export function getAssetSearchAliases(asset: AssetCode): string {
  if (asset === 'WDO') {
    return 'wdo dol dolar dólar mini-dolar mini dolar dolar futuro dólar futuro b3 futuros b3 bmf bm&f';
  }
  if (asset === 'WIN') {
    return 'win ind indice índice mini-indice mini indice indice futuro índice futuro ibov b3 futuros b3 bmf bm&f';
  }
  return 'custom personalizado outro';
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val)
    .replace(/R\$/gi, '')
    .replace(/\s/g, '')
    .replace(/\.(?=\d{3}(?:,|$))/g, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

export function normalizeDrafts(payload: unknown): ExtractedPlanDraft[] {
  const arr = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { plans?: unknown[] }).plans)
      ? (payload as { plans: unknown[] }).plans
      : payload && typeof payload === 'object'
        ? [payload]
        : [];

  const drafts: ExtractedPlanDraft[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const firm = String(obj.firm ?? '').trim();
    const name = String(obj.name ?? '').trim();
    const target = toNumberOrNull(obj.target);
    const drawdown = toNumberOrNull(obj.drawdown);
    if (!firm || !name || target === null || target <= 0 || drawdown === null || drawdown <= 0) {
      continue;
    }

    const rawFlags = Array.isArray(obj.redFlags)
      ? obj.redFlags.map((f) => String(f).trim()).filter(Boolean)
      : [];

    drafts.push({
      firm,
      name,
      category: obj.category ? String(obj.category).trim() : undefined,
      asset: normalizeAsset(obj.asset),
      fee: toNumberOrNull(obj.fee),
      feeFull: toNumberOrNull(obj.feeFull),
      coupon: obj.coupon ? String(obj.coupon).trim() : undefined,
      discountLabel: obj.discountLabel ? String(obj.discountLabel).trim() : undefined,
      promoExpiresAt:
        typeof obj.promoExpiresAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(obj.promoExpiresAt)
          ? obj.promoExpiresAt.slice(0, 10)
          : undefined,
      activationFee: toNumberOrNull(obj.activationFee),
      cashback: toNumberOrNull(obj.cashback),
      target,
      drawdown,
      ddType: normalizeDrawdownType(obj.ddType),
      dailyStop: toNumberOrNull(obj.dailyStop),
      maxContracts: Math.max(1, Math.round(toNumberOrNull(obj.maxContracts) ?? 10)),
      minDays: toNumberOrNull(obj.minDays),
      maxDays: toNumberOrNull(obj.maxDays),
      consistencyRule: obj.consistencyRule ? String(obj.consistencyRule).trim() : undefined,
      newsRule: obj.newsRule ? String(obj.newsRule).trim() : undefined,
      overnightRule: obj.overnightRule ? String(obj.overnightRule).trim() : undefined,
      closeTime: obj.closeTime ? String(obj.closeTime).trim() : undefined,
      payoutPct: Math.min(100, Math.max(0, toNumberOrNull(obj.payoutPct) ?? 90)),
      payoutNote: obj.payoutNote ? String(obj.payoutNote).trim() : undefined,
      payoutDays: obj.payoutDays ? String(obj.payoutDays).trim() : undefined,
      sourceUrl: obj.sourceUrl ? String(obj.sourceUrl).trim() : undefined,
      rulesUrl: obj.rulesUrl ? String(obj.rulesUrl).trim() : undefined,
      notes: obj.notes ? String(obj.notes).trim() : undefined,
      redFlags: rawFlags,
    });
  }
  return drafts;
}

export function findExistingMatchIndex(existing: PropPlan[], draft: { firm: string; name: string }): number {
  const keyFirm = draft.firm.trim().toLowerCase();
  const keyName = draft.name.trim().toLowerCase();
  return existing.findIndex(
    (p) => p.firm.trim().toLowerCase() === keyFirm && p.name.trim().toLowerCase() === keyName,
  );
}

/**
 * Upserts imported/extracted plans by firm + name (updates existing instead of duplicating).
 */
export function upsertPlans(
  existing: PropPlan[],
  drafts: ExtractedPlanDraft[],
  todayIso: string,
): { nextPlans: PropPlan[]; addedCount: number; updatedCount: number } {
  const nextPlans = [...existing];
  let addedCount = 0;
  let updatedCount = 0;

  for (const draft of drafts) {
    const idx = findExistingMatchIndex(nextPlans, draft);
    if (idx >= 0) {
      const prev = nextPlans[idx];
      nextPlans[idx] = {
        ...prev,
        category: draft.category ?? prev.category,
        asset: draft.asset ?? prev.asset,
        fee: draft.fee !== undefined ? draft.fee : prev.fee,
        feeFull: draft.feeFull !== undefined ? draft.feeFull : prev.feeFull,
        coupon: draft.coupon ?? prev.coupon,
        discountLabel: draft.discountLabel ?? prev.discountLabel,
        promoExpiresAt: draft.promoExpiresAt ?? prev.promoExpiresAt,
        activationFee: draft.activationFee !== undefined ? draft.activationFee : prev.activationFee,
        cashback: draft.cashback !== undefined ? draft.cashback : prev.cashback,
        target: draft.target,
        drawdown: draft.drawdown,
        ddType: draft.ddType && draft.ddType !== 'A Confirmar' ? draft.ddType : prev.ddType,
        dailyStop: draft.dailyStop !== undefined ? draft.dailyStop : prev.dailyStop,
        maxContracts: draft.maxContracts ?? prev.maxContracts,
        minDays: draft.minDays !== undefined ? draft.minDays : prev.minDays,
        maxDays: draft.maxDays !== undefined ? draft.maxDays : prev.maxDays,
        consistencyRule: draft.consistencyRule ?? prev.consistencyRule,
        newsRule: draft.newsRule ?? prev.newsRule,
        overnightRule: draft.overnightRule ?? prev.overnightRule,
        closeTime: draft.closeTime ?? prev.closeTime,
        payoutPct: draft.payoutPct ?? prev.payoutPct,
        payoutNote: draft.payoutNote ?? prev.payoutNote,
        payoutDays: draft.payoutDays ?? prev.payoutDays,
        sourceUrl: draft.sourceUrl ?? prev.sourceUrl,
        rulesUrl: draft.rulesUrl ?? prev.rulesUrl,
        notes: draft.notes ?? prev.notes,
        redFlags: draft.redFlags && draft.redFlags.length > 0 ? draft.redFlags : prev.redFlags,
        reviewedAt: todayIso,
        isEstimate: false,
      };
      updatedCount += 1;
    } else {
      const baseId = slugifyPlanId(draft.firm, draft.name);
      const uniqueId = nextPlans.some((p) => p.id === baseId) ? `${baseId}-${Date.now()}` : baseId;
      nextPlans.push({
        id: uniqueId,
        firm: draft.firm,
        name: draft.name,
        category: draft.category,
        asset: draft.asset ?? 'WDO',
        fee: draft.fee ?? null,
        feeFull: draft.feeFull ?? null,
        coupon: draft.coupon,
        discountLabel: draft.discountLabel,
        promoExpiresAt: draft.promoExpiresAt,
        activationFee: draft.activationFee ?? null,
        cashback: draft.cashback ?? null,
        target: draft.target,
        drawdown: draft.drawdown,
        ddType: draft.ddType ?? 'A Confirmar',
        dailyStop: draft.dailyStop ?? null,
        maxContracts: draft.maxContracts ?? 10,
        minDays: draft.minDays ?? null,
        maxDays: draft.maxDays ?? null,
        consistencyRule: draft.consistencyRule,
        newsRule: draft.newsRule,
        overnightRule: draft.overnightRule,
        closeTime: draft.closeTime,
        payoutPct: draft.payoutPct ?? 90,
        payoutNote: draft.payoutNote,
        payoutDays: draft.payoutDays,
        sourceUrl: draft.sourceUrl,
        rulesUrl: draft.rulesUrl,
        reviewedAt: todayIso,
        notes: draft.notes,
        redFlags: draft.redFlags ?? [],
        isEstimate: false,
      });
      addedCount += 1;
    }
  }

  return { nextPlans, addedCount, updatedCount };
}
