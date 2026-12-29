import type { AssetCode, DrawdownType, ExtractedPlanDraft, PropPlan } from '../src/types';
import { validatePublicHttpUrl } from './crawler';

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function slugifyPlanId(firm: string, name: string): string {
  return stripAccents(`${firm}-${name}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function sanitizeOptionalUrl(val: unknown): string | undefined {
  if (typeof val !== 'string' || !val.trim()) return undefined;
  const check = validatePublicHttpUrl(val.trim());
  return check.ok ? check.url.toString() : undefined;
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

  const hasWdo = /\b(WDO|DOL|DOLAR|MINI[-\s]?DOLAR|DOLAR\s*FUTURO|DOLARES)\b/.test(raw);
  const hasWin = /\b(WIN|IND|INDICE|INDICES|MINI[-\s]?INDICE|IBOV|IBOVESPA)\b/.test(raw);
  const hasB3 = /\b(B3|BMF|BM&F|FUTUROS?|FUTUROS?\s*B3|MULTIASSET|MULTI[-\s]?ATIVO)\b/.test(raw);

  if (hasWdo || (hasWdo && hasWin)) return 'WDO';
  if (hasWin) return 'WIN';
  if (hasB3) return 'WDO';
  if (/\b(CUSTOM|OUTR\w*|PERSONALIZAD\w*|ACAO|ACOES|CRIPTO|FOREX|FX)\b/.test(raw)) return 'CUSTOM';
  return 'WDO';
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
  return JSON.parse(fenced ? fenced[1].trim() : trimmed);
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
  for (const item of arr.slice(0, 150)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const firm = String(obj.firm ?? '').trim().slice(0, 80);
    const name = String(obj.name ?? '').trim().slice(0, 120);
    const target = toNumberOrNull(obj.target);
    const drawdown = toNumberOrNull(obj.drawdown);
    if (!firm || !name || target === null || target <= 0 || drawdown === null || drawdown <= 0) {
      continue;
    }

    const rawFlags = Array.isArray(obj.redFlags)
      ? obj.redFlags.map((f) => String(f).trim().slice(0, 160)).filter(Boolean).slice(0, 8)
      : [];

    drafts.push({
      firm,
      name,
      category: obj.category ? String(obj.category).trim().slice(0, 80) : undefined,
      asset: normalizeAsset(obj.asset),
      fee: toNumberOrNull(obj.fee),
      feeFull: toNumberOrNull(obj.feeFull),
      coupon: obj.coupon ? String(obj.coupon).trim().slice(0, 40) : undefined,
      discountLabel: obj.discountLabel ? String(obj.discountLabel).trim().slice(0, 40) : undefined,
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
      maxContracts: Math.max(1, Math.min(1000, Math.round(toNumberOrNull(obj.maxContracts) ?? 10))),
      minDays: toNumberOrNull(obj.minDays),
      maxDays: toNumberOrNull(obj.maxDays),
      consistencyRule: obj.consistencyRule ? String(obj.consistencyRule).trim().slice(0, 120) : undefined,
      newsRule: obj.newsRule ? String(obj.newsRule).trim().slice(0, 120) : undefined,
      overnightRule: obj.overnightRule ? String(obj.overnightRule).trim().slice(0, 80) : undefined,
      closeTime: obj.closeTime ? String(obj.closeTime).trim().slice(0, 30) : undefined,
      payoutPct: Math.min(100, Math.max(0, toNumberOrNull(obj.payoutPct) ?? 90)),
      payoutNote: obj.payoutNote ? String(obj.payoutNote).trim().slice(0, 160) : undefined,
      payoutDays: obj.payoutDays ? String(obj.payoutDays).trim().slice(0, 80) : undefined,
      sourceUrl: sanitizeOptionalUrl(obj.sourceUrl),
      rulesUrl: sanitizeOptionalUrl(obj.rulesUrl),
      notes: obj.notes ? String(obj.notes).trim().slice(0, 400) : undefined,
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
        fee: draft.fee !== undefined && draft.fee !== null ? draft.fee : prev.fee,
        feeFull: draft.feeFull !== undefined && draft.feeFull !== null ? draft.feeFull : prev.feeFull,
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
