import type {
  CalculateResponse,
  CatalogApiResponse,
  CrossFirmCompareFilters,
  CrossFirmCompareResponse,
  ExtractedPlanDraft,
  PropPlan,
  TraderProfile,
} from '../types';

export const DEFAULT_TRADER_PROFILE: TraderProfile = {
  winRatePct: 70,
  payoff: 1,
  businessDays: 40,
  holidays: 0,
  approvalDays: 60,
  startDate: null,
  asset: 'WDO',
  customPointValue: 1,
  costPerContractWdo: 2.5,
  costPerContractWin: 0.5,
  costPerContractCustom: 1.0,
  preferredContracts: null,
  preferredOpsPerDay: null,
  currentContracts: null,
  desiredContracts: null,
  monthlyIncomeGoal: null,
  onlySimilarPlans: false,
  currentCapital: null,
  traderStage: 'consistente',
  partialEnabled: true,
  partialPct: 50,
  partialTargetPts: null,
  moveStopToBreakeven: true,
  completedMesaIdeal: false,
};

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

Use "Estático", "EOD (Fim do Dia)", "Trailing Intradiário" ou "A Confirmar" em ddType. Em asset, use "WDO" (WDO, Dólar Futuro, B3 ou WIN/WDO), "WIN" (somente exclusivo Mini-Índice) ou "CUSTOM". Use null para valores não informados.`;

export async function fetchCatalogApi(): Promise<CatalogApiResponse> {
  const res = await fetch('/api/catalog', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Não foi possível carregar o catálogo do servidor.');
  }
  return (await res.json()) as CatalogApiResponse;
}

export async function refreshCatalogApi(): Promise<CatalogApiResponse> {
  const res = await fetch('/api/catalog/refresh', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as CatalogApiResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível executar a atualização diária agora.');
  }
  return data;
}

export const DEFAULT_CROSS_FIRM_FILTERS: CrossFirmCompareFilters = {
  minTarget: null,
  maxTarget: null,
  minPrice: null,
  maxPrice: null,
  minLeverage: null,
  priceBasis: 'current',
  onlyPromo: false,
  firms: [],
  format: 'all',
  sortBy: 'score',
  search: '',
};

export async function compareFirmsApi(
  payload: {
    plans: PropPlan[];
    profile: TraderProfile;
    filters: CrossFirmCompareFilters;
    referenceDateIso: string;
  },
  signal?: AbortSignal,
): Promise<CrossFirmCompareResponse> {
  const res = await fetch('/api/compare-firms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    throw new Error('Falha ao comparar planos das mesas no servidor.');
  }
  return (await res.json()) as CrossFirmCompareResponse;
}

export async function calculateWorkspaceApi(
  payload: {
    plans: PropPlan[];
    profile: TraderProfile;
    selectedPlanId: string | null;
    referenceDateIso: string;
  },
  signal?: AbortSignal,
): Promise<CalculateResponse> {
  const res = await fetch('/api/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) {
    throw new Error('Falha ao calcular métricas no servidor.');
  }
  return (await res.json()) as CalculateResponse;
}

export async function parseImportJsonApi(
  rawText: string,
  existingPlans: PropPlan[],
): Promise<ExtractedPlanDraft[]> {
  const res = await fetch('/api/import/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'parse', rawText, existingPlans }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    drafts?: ExtractedPlanDraft[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.drafts)) {
    throw new Error(data.error || 'Não foi possível interpretar o JSON.');
  }
  return data.drafts;
}

export async function upsertPlansApi(
  existingPlans: PropPlan[],
  drafts: ExtractedPlanDraft[],
): Promise<{ nextPlans: PropPlan[]; addedCount: number; updatedCount: number }> {
  const res = await fetch('/api/import/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'upsert', existingPlans, drafts }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    nextPlans?: PropPlan[];
    addedCount?: number;
    updatedCount?: number;
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.nextPlans)) {
    throw new Error(data.error || 'Não foi possível aplicar os planos.');
  }
  return {
    nextPlans: data.nextPlans,
    addedCount: data.addedCount ?? 0,
    updatedCount: data.updatedCount ?? 0,
  };
}
