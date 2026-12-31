import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type {
  CatalogFile,
  DailySyncStatus,
  ExtractedPlanDraft,
  PropPlan,
  ResearchedFirmSummary,
  SavedFirmSource,
  TraderProfile,
} from '../types';
import { formatBRL, formatDateBR, safeExternalUrl } from '../lib/format';

const FIRM_SOURCES_STORAGE_KEY = 'mesalab_firm_sources_v1';

interface CrawledPageSummary {
  url: string;
  kind: 'plans' | 'rules';
  ok: boolean;
  status: number | null;
  title: string;
  chars: number;
  error?: string;
}

interface CrawlApiResponse {
  plans?: ExtractedPlanDraft[];
  warnings?: string[];
  usedUrlFallback?: boolean;
  effectiveRulesUrl?: string | null;
  crawledPages?: CrawledPageSummary[];
  error?: string;
}

interface CatalogViewProps {
  plans: PropPlan[];
  profile: TraderProfile;
  catalogUpdatedAt: string;
  dailySync: DailySyncStatus | null;
  serverFirmSources: ResearchedFirmSummary[];
  onSyncCatalog: () => Promise<void>;
  onRefreshAllFirms: () => Promise<string>;
  onApplyCrawledPlans: (drafts: ExtractedPlanDraft[]) => void;
  onImportBackup: (data: { plans: PropPlan[]; profile?: Partial<TraderProfile> }) => void;
  onResetCatalog: () => void;
  onOpenImportModal: () => void;
}

function formatShortUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathPart = parsed.pathname === '/' ? '' : parsed.pathname;
    const combined = `${parsed.hostname.replace(/^www\./, '')}${pathPart}`;
    return combined.length > 38 ? `${combined.slice(0, 35)}...` : combined;
  } catch {
    return rawUrl;
  }
}

function loadSavedFirmSources(): SavedFirmSource[] {
  try {
    const raw = localStorage.getItem(FIRM_SOURCES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedFirmSource =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.firm === 'string' &&
          typeof item.plansUrl === 'string',
      )
      .map((item) => ({
        firm: item.firm.trim(),
        plansUrl: item.plansUrl.trim(),
        rulesUrl: typeof item.rulesUrl === 'string' ? item.rulesUrl.trim() : '',
        lastCrawledAt: typeof item.lastCrawledAt === 'string' ? item.lastCrawledAt : undefined,
      }));
  } catch {
    return [];
  }
}

function persistSavedFirmSources(sources: SavedFirmSource[]): void {
  try {
    localStorage.setItem(FIRM_SOURCES_STORAGE_KEY, JSON.stringify(sources.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function CatalogView({
  plans,
  profile,
  catalogUpdatedAt,
  dailySync,
  serverFirmSources,
  onSyncCatalog,
  onRefreshAllFirms,
  onApplyCrawledPlans,
  onImportBackup,
  onResetCatalog,
  onOpenImportModal,
}: CatalogViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const robotSectionRef = useRef<HTMLElement | null>(null);
  const plansUrlInputRef = useRef<HTMLInputElement | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [savedSources, setSavedSources] = useState<SavedFirmSource[]>(() => loadSavedFirmSources());
  const [plansUrl, setPlansUrl] = useState('');
  const [rulesUrl, setRulesUrl] = useState('');
  const [firmName, setFirmName] = useState('');
  const [crawling, setCrawling] = useState(false);
  const [crawlingFirm, setCrawlingFirm] = useState<string | null>(null);
  const [crawlError, setCrawlError] = useState<string | null>(null);
  const [crawlWarnings, setCrawlWarnings] = useState<string[]>([]);
  const [crawledPages, setCrawledPages] = useState<CrawledPageSummary[]>([]);
  const [crawledDrafts, setCrawledDrafts] = useState<ExtractedPlanDraft[]>([]);
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set());

  const researchedFirms = useMemo(() => {
    const countByFirmKey = new Map<string, number>();
    for (const plan of plans) {
      const key = plan.firm.trim().toLowerCase();
      if (!key) continue;
      countByFirmKey.set(key, (countByFirmKey.get(key) ?? 0) + 1);
    }

    const byKey = new Map<string, ResearchedFirmSummary>();
    for (const src of serverFirmSources) {
      byKey.set(src.firm.toLowerCase(), { ...src });
    }
    for (const plan of plans) {
      const key = plan.firm.trim().toLowerCase();
      if (!key || byKey.has(key)) continue;
      byKey.set(key, {
        firm: plan.firm.trim(),
        plansUrl: plan.sourceUrl?.trim() || '',
        rulesUrl: plan.rulesUrl?.trim() || '',
        planCount: countByFirmKey.get(key) ?? 1,
        lastUpdatedAt: plan.reviewedAt?.slice(0, 10),
      });
    }
    for (const saved of savedSources) {
      const key = saved.firm.trim().toLowerCase();
      if (!key) continue;
      const existing = byKey.get(key);
      byKey.set(key, {
        firm: existing?.firm || saved.firm,
        plansUrl: saved.plansUrl || existing?.plansUrl || '',
        rulesUrl: saved.rulesUrl || existing?.rulesUrl || '',
        planCount: existing?.planCount ?? 0,
        lastCrawledAt: saved.lastCrawledAt || existing?.lastCrawledAt,
        lastUpdatedAt: existing?.lastUpdatedAt || saved.lastCrawledAt,
      });
    }
    return Array.from(byKey.values()).sort((a, b) => a.firm.localeCompare(b.firm, 'pt-BR'));
  }, [plans, serverFirmSources, savedSources]);

  const handleDailyRefreshNow = async () => {
    setRefreshingAll(true);
    setStatusMessage(null);
    try {
      const msg = await onRefreshAllFirms();
      setStatusMessage({
        type: 'ok',
        text: msg || 'Varredura diária executada no servidor com sucesso.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível executar a varredura diária.',
      });
    } finally {
      setRefreshingAll(false);
    }
  };

  const executeCrawl = async (params: {
    targetPlansUrl: string;
    targetRulesUrl?: string;
    targetFirmName?: string;
  }) => {
    const cleanPlansUrl = params.targetPlansUrl.trim();
    const cleanRulesUrl = (params.targetRulesUrl ?? '').trim();
    const cleanFirmName = (params.targetFirmName ?? '').trim();

    if (!cleanPlansUrl) {
      setCrawlError('Informe a URL dos planos (URL 1) para iniciar o robô.');
      return;
    }

    setCrawling(true);
    setCrawlingFirm(cleanFirmName || null);
    setCrawlError(null);
    setCrawlWarnings([]);
    setCrawledPages([]);
    setCrawledDrafts([]);
    setSelectedIndexes(new Set());
    setStatusMessage(null);

    try {
      const res = await fetch('/api/crawl-firm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plansUrl: cleanPlansUrl,
          rulesUrl: cleanRulesUrl || undefined,
          firmName: cleanFirmName || undefined,
          existingPlans: plans,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as CrawlApiResponse;
      if (!res.ok) {
        setCrawlError(
          data.error || 'Não foi possível concluir a leitura automática dessas páginas.',
        );
        return;
      }

      const pages = Array.isArray(data.crawledPages) ? data.crawledPages : [];
      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      const normalized = Array.isArray(data.plans) ? data.plans : [];

      setCrawledPages(pages);
      setCrawlWarnings(warnings);
      setCrawledDrafts(normalized);
      setSelectedIndexes(new Set(normalized.map((_, idx) => idx)));

      if (normalized.length === 0) {
        setCrawlError(
          'O robô acessou o endereço, mas não encontrou valores explícitos de meta e drawdown para estruturar planos. Se o site carregar preços apenas após clique ou login, use "Importar por print / texto".',
        );
      } else {
        const resolvedFirm = cleanFirmName || normalized[0].firm;
        const resolvedRulesUrl = cleanRulesUrl || data.effectiveRulesUrl || '';
        if (resolvedFirm) {
          const today = new Date().toISOString().slice(0, 10);
          setSavedSources((prev) => {
            const filtered = prev.filter(
              (s) => s.firm.toLowerCase() !== resolvedFirm.toLowerCase(),
            );
            const next = [
              {
                firm: resolvedFirm,
                plansUrl: cleanPlansUrl,
                rulesUrl: resolvedRulesUrl,
                lastCrawledAt: today,
              },
              ...filtered,
            ];
            persistSavedFirmSources(next);
            return next;
          });
        }
      }
    } catch {
      setCrawlError('Falha de conexão com o servidor ao executar o robô.');
    } finally {
      setCrawling(false);
      setCrawlingFirm(null);
    }
  };

  const handleRunCrawler = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeCrawl({
      targetPlansUrl: plansUrl,
      targetRulesUrl: rulesUrl,
      targetFirmName: firmName,
    });
  };

  const handleEditFirmUrls = (source: ResearchedFirmSummary) => {
    setFirmName(source.firm);
    setPlansUrl(source.plansUrl);
    setRulesUrl(source.rulesUrl);
    setCrawlError(null);
    robotSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => plansUrlInputRef.current?.focus(), 250);
  };

  const handleUpdateFirmNow = async (source: ResearchedFirmSummary) => {
    setFirmName(source.firm);
    setPlansUrl(source.plansUrl);
    setRulesUrl(source.rulesUrl);
    robotSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    await executeCrawl({
      targetPlansUrl: source.plansUrl,
      targetRulesUrl: source.rulesUrl,
      targetFirmName: source.firm,
    });
  };

  const toggleDraftSelection = (idx: number) => {
    setSelectedIndexes((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleApplySelectedDrafts = () => {
    const chosen = crawledDrafts.filter((_, idx) => selectedIndexes.has(idx));
    if (chosen.length === 0) return;
    onApplyCrawledPlans(chosen);
    setStatusMessage({
      type: 'ok',
      text: `${chosen.length} plano(s) coletado(s) pelo robô aplicados ao catálogo (planos existentes atualizados sem duplicar).`,
    });
    setCrawledDrafts([]);
    setSelectedIndexes(new Set());
  };

  const handleSync = async () => {
    setSyncing(true);
    setStatusMessage(null);
    try {
      await onSyncCatalog();
      setStatusMessage({
        type: 'ok',
        text: 'Catálogo central sincronizado. Sua assertividade, payoff e preferências foram mantidos.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao sincronizar catálogo.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const downloadJson = (filename: string, obj: unknown) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportCatalog = () => {
    const payload: CatalogFile = {
      schemaVersion: 3,
      updatedAt: new Date().toISOString().slice(0, 10),
      sourceNote: 'Exportado da Calculadora de Mesa. Substitua public/planos.json no seu repositório para atualizar todos os usuários.',
      plans,
    };
    downloadJson('planos.json', payload);
    setStatusMessage({
      type: 'ok',
      text: 'Arquivo planos.json exportado com todos os planos atuais.',
    });
  };

  const handleExportBackup = () => {
    downloadJson(`calculadora-de-mesa-backup-${new Date().toISOString().slice(0, 10)}.json`, {
      exportedAt: new Date().toISOString(),
      profile,
      plans,
    });
    setStatusMessage({
      type: 'ok',
      text: 'Backup pessoal exportado (planos + parâmetros de assertividade e payoff).',
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.plans)) {
          setStatusMessage({
            type: 'error',
            text: 'Arquivo JSON inválido. Esperado um objeto com a lista "plans".',
          });
          return;
        }
        onImportBackup({ plans: parsed.plans, profile: parsed.profile });
        setStatusMessage({
          type: 'ok',
          text: `Backup restaurado com ${parsed.plans.length} planos.`,
        });
      } catch {
        setStatusMessage({
          type: 'error',
          text: 'Não foi possível ler o arquivo JSON.',
        });
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Catálogo central e robô de atualização
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Acompanhe as mesas já pesquisadas, atualize preços e regulamentos em 1 clique ou cadastre uma nova mesa usando apenas 2 links.
        </p>
      </div>

      {statusMessage && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg text-sm border ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* Atualização Diária Automática no Servidor */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Atualização diária automática ({dailySync?.intervalHours ?? 24}h)
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {dailySync?.lastMessage ||
                'O servidor agenda automaticamente a revisão diária dos planos e regulamentos cadastrados.'}
            </p>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
              <span>Última revisão: {formatDateBR(dailySync?.lastRunAt?.slice(0, 10) || catalogUpdatedAt)}</span>
              {dailySync?.nextRunAt && (
                <span>Próxima rotina: {formatDateBR(dailySync.nextRunAt.slice(0, 10))}</span>
              )}
              <span>{researchedFirms.length} mesas monitoradas</span>
            </div>
          </div>
          {dailySync && !dailySync.aiConfigured ? (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {syncing ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{syncing ? 'Sincronizando...' : 'Recarregar catálogo central'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={refreshingAll || dailySync?.running}
              onClick={() => void handleDailyRefreshNow()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {refreshingAll || dailySync?.running ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {refreshingAll || dailySync?.running
                  ? 'Atualizando mesas...'
                  : 'Atualizar todas as mesas agora'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Mesas já pesquisadas */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Mesas já pesquisadas ({researchedFirms.length})
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Clique em <span className="font-medium text-slate-800 dark:text-slate-200">Atualizar</span> para o robô revisitar os links da mesa e buscar novos preços, cupons e regras.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {plans.length} planos no catálogo
          </span>
        </div>

        {researchedFirms.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
            Nenhuma mesa cadastrada ainda. Informe os 2 links abaixo para iniciar sua primeira pesquisa.
          </div>
        ) : (
          <>
            {/* Mobile card list (visible < md, zero horizontal scroll) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {researchedFirms.map((src) => {
                const safePlans = safeExternalUrl(src.plansUrl);
                const safeRules = safeExternalUrl(src.rulesUrl);
                const isUpdatingThis =
                  crawling && crawlingFirm?.toLowerCase() === src.firm.toLowerCase();
                const hasSameRulesUrl =
                  Boolean(src.rulesUrl) && src.rulesUrl.trim() === src.plansUrl.trim();

                return (
                  <div key={src.firm} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {src.firm}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {src.planCount}{' '}
                          {src.planCount === 1 ? 'plano cadastrado' : 'planos cadastrados'}
                        </div>
                      </div>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {formatDateBR(src.lastUpdatedAt)}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-slate-400 shrink-0">Planos:</span>
                        {safePlans ? (
                          <a
                            href={safePlans}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline font-mono truncate"
                          >
                            <span className="truncate">{formatShortUrl(safePlans)}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-slate-400">Não informada</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-slate-400 shrink-0">Regras:</span>
                        {safeRules && !hasSameRulesUrl ? (
                          <a
                            href={safeRules}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline font-mono truncate"
                          >
                            <span className="truncate">{formatShortUrl(safeRules)}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">
                            Busca automática no site
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={crawling}
                        onClick={() => handleEditFirmUrls(src)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        Editar URLs
                      </button>
                      {safePlans ? (
                        <button
                          type="button"
                          disabled={crawling}
                          onClick={() => handleUpdateFirmNow(src)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isUpdatingThis ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          {isUpdatingThis ? 'Atualizando...' : 'Atualizar'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={crawling}
                          onClick={() => handleEditFirmUrls(src)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 cursor-pointer"
                        >
                          Informar URLs
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table (visible >= md) */}
            <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Mesa</th>
                    <th className="py-2.5 px-4 font-semibold">1) URL dos planos</th>
                    <th className="py-2.5 px-4 font-semibold">2) URL dos regulamentos</th>
                    <th className="py-2.5 px-4 font-semibold">Última revisão</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {researchedFirms.map((src) => {
                    const safePlans = safeExternalUrl(src.plansUrl);
                    const safeRules = safeExternalUrl(src.rulesUrl);
                    const isUpdatingThis =
                      crawling && crawlingFirm?.toLowerCase() === src.firm.toLowerCase();
                    const hasSameRulesUrl =
                      Boolean(src.rulesUrl) &&
                      src.rulesUrl.trim() === src.plansUrl.trim();

                    return (
                      <tr
                        key={src.firm}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 align-middle">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {src.firm}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {src.planCount}{' '}
                            {src.planCount === 1 ? 'plano cadastrado' : 'planos cadastrados'}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-middle text-xs">
                          {safePlans ? (
                            <a
                              href={safePlans}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline font-mono"
                            >
                              <span>{formatShortUrl(safePlans)}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">
                              Não informada
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle text-xs">
                          {safeRules ? (
                            hasSameRulesUrl ? (
                              <span className="text-slate-500 dark:text-slate-400">
                                Busca automática no site
                              </span>
                            ) : (
                              <a
                                href={safeRules}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline font-mono"
                              >
                                <span>{formatShortUrl(safeRules)}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                              </a>
                            )
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              Busca automática no site
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatDateBR(src.lastUpdatedAt)}
                        </td>
                        <td className="py-3 px-4 align-middle">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={crawling}
                              onClick={() => handleEditFirmUrls(src)}
                              aria-label={`Editar URLs de ${src.firm}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              Editar URLs
                            </button>
                            {safePlans ? (
                              <button
                                type="button"
                                disabled={crawling}
                                onClick={() => handleUpdateFirmNow(src)}
                                aria-label={`Atualizar ${src.firm}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${isUpdatingThis ? 'animate-spin' : ''}`}
                                  aria-hidden="true"
                                />
                                {isUpdatingThis ? 'Atualizando...' : 'Atualizar'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={crawling}
                                onClick={() => handleEditFirmUrls(src)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 cursor-pointer whitespace-nowrap"
                              >
                                Informar URLs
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
      </section>

      {/* Robô coletor de 2 URLs */}
      <section
        ref={robotSectionRef}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-teal-800 dark:text-teal-300 font-semibold text-base">
              <Bot className="w-5 h-5" aria-hidden="true" />
              <h2>Robô coletor da mesa (2 URLs)</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Pesquise uma nova mesa ou ajuste os 2 endereços antes de atualizar. Quando a URL 2 é um hub de regulamentos (ex.: <span className="font-mono text-xs">/regulamento</span>), o robô segue até 2 sub-regulamentos automaticamente (como Avaliação e FastTrack). Sites com abas em JavaScript podem não expor todos os preços no HTML — se faltar alguma aba, use <strong>Importar por print ou texto</strong>.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {(plansUrl || rulesUrl || firmName) && (
              <button
                type="button"
                onClick={() => {
                  setPlansUrl('');
                  setRulesUrl('');
                  setFirmName('');
                  setCrawlError(null);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
              >
                Limpar campos
              </button>
            )}
            <button
              type="button"
              onClick={onOpenImportModal}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 underline underline-offset-4 cursor-pointer"
            >
              Site bloqueado? Importar por print ou texto
            </button>
          </div>
        </div>

        <form onSubmit={handleRunCrawler} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="crawler-plans-url"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                1) URL dos planos <span className="text-red-600 dark:text-red-400">*</span>
              </label>
              <input
                ref={plansUrlInputRef}
                id="crawler-plans-url"
                type="url"
                required
                value={plansUrl}
                onChange={(e) => setPlansUrl(e.target.value)}
                placeholder="https://site-da-mesa.com.br/planos"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Página com os planos, preços, cupons, meta de ganho e stop máximo.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="crawler-rules-url"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                2) URL dos regulamentos
              </label>
              <input
                id="crawler-rules-url"
                type="url"
                value={rulesUrl}
                onChange={(e) => setRulesUrl(e.target.value)}
                placeholder="https://site-da-mesa.com.br/regulamento"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Regras, drawdown, consistência, notícias e saque (se vazio, o robô tenta localizar no site).
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="w-full sm:max-w-xs space-y-1.5">
              <label
                htmlFor="crawler-firm-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Nome da mesa (opcional)
              </label>
              <input
                id="crawler-firm-name"
                type="text"
                maxLength={80}
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                placeholder="Ex: LVL Trading, MIDE, Euroinvest..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <button
              type="submit"
              disabled={crawling || !plansUrl.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {crawling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Navegando e extraindo...
                </>
              ) : (
                <>
                  <Globe className="w-4 h-4" aria-hidden="true" />
                  Rodar robô e coletar dados
                </>
              )}
            </button>
          </div>
        </form>

        {crawling && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-300 flex items-center gap-3">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <span>
              Acessando os links oficiais, seguindo páginas internas de planos/regras e estruturando os valores encontrados. Isso costuma levar de 5 a 20 segundos.
            </span>
          </div>
        )}

        {crawlError && (
          <div
            role="alert"
            className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{crawlError}</span>
            </div>
            <button
              type="button"
              onClick={onOpenImportModal}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Importar por print / texto
            </button>
          </div>
        )}

        {/* Páginas lidas + avisos */}
        {crawledPages.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Páginas visitadas pelo robô ({crawledPages.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {crawledPages.map((page, idx) => {
                const href = safeExternalUrl(page.url);
                return (
                  <div
                    key={`${page.url}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      {page.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                        {page.kind === 'plans' ? 'Planos' : 'Regras'}
                      </span>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate text-teal-700 dark:text-teal-300 hover:underline inline-flex items-center gap-1"
                        >
                          <span className="truncate">{page.title || page.url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="truncate text-slate-600 dark:text-slate-400">
                          {page.url}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {page.ok
                        ? `${Math.max(1, Math.round(page.chars / 1000))}k car.`
                        : 'Fallback IA'}
                    </span>
                  </div>
                );
              })}
            </div>

            {crawlWarnings.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-semibold">Observações da coleta:</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {crawlWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Revisão dos planos coletados */}
        {crawledDrafts.length > 0 && (
          <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Revisar planos encontrados ({crawledDrafts.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Marque os planos que deseja gravar. Planos já existentes no catálogo serão atualizados sem duplicar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIndexes(
                      selectedIndexes.size === crawledDrafts.length
                        ? new Set()
                        : new Set(crawledDrafts.map((_, i) => i)),
                    )
                  }
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  {selectedIndexes.size === crawledDrafts.length
                    ? 'Desmarcar todos'
                    : 'Marcar todos'}
                </button>
                <button
                  type="button"
                  disabled={selectedIndexes.size === 0}
                  onClick={handleApplySelectedDrafts}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 cursor-pointer"
                >
                  Aplicar {selectedIndexes.size} plano(s) ao catálogo
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 w-10">
                      <span className="sr-only">Selecionar</span>
                    </th>
                    <th className="py-2.5 px-3 font-semibold">Mesa / Plano</th>
                    <th className="py-2.5 px-3 font-semibold">Investimento</th>
                    <th className="py-2.5 px-3 font-semibold">Meta / Stop Máx.</th>
                    <th className="py-2.5 px-3 font-semibold">Drawdown / Contratos</th>
                    <th className="py-2.5 px-3 font-semibold">Regras coletadas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {crawledDrafts.map((draft, idx) => {
                    const checked = selectedIndexes.has(idx);
                    const isExisting = Boolean(draft.isExistingMatch);
                    const rulesSummary = [
                      draft.consistencyRule ? `Consist.: ${draft.consistencyRule}` : null,
                      draft.closeTime ? `Zeragem: ${draft.closeTime}` : null,
                      draft.payoutDays ? `Saque: ${draft.payoutDays}` : null,
                      draft.newsRule ? `Notícias: ${draft.newsRule}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <tr
                        key={`${draft.firm}-${draft.name}-${idx}`}
                        className={
                          checked
                            ? 'bg-white dark:bg-slate-900'
                            : 'bg-slate-50/70 dark:bg-slate-950/60 opacity-60'
                        }
                      >
                        <td className="py-3 px-3 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDraftSelection(idx)}
                            aria-label={`Selecionar ${draft.firm} ${draft.name}`}
                            className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {draft.firm} — {draft.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span
                              className={
                                isExisting
                                  ? 'text-teal-700 dark:text-teal-300 font-medium'
                                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
                              }
                            >
                              {isExisting ? 'Atualiza existente' : 'Novo plano'}
                            </span>
                            {draft.category && <span>· {draft.category}</span>}
                            <span>· {draft.asset ?? 'WDO'}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top font-mono">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatBRL(draft.fee)}
                          </div>
                          {draft.feeFull && draft.fee && draft.feeFull > draft.fee && (
                            <div className="text-[11px] line-through text-slate-400">
                              {formatBRL(draft.feeFull)}
                            </div>
                          )}
                          {draft.coupon && (
                            <div className="text-[11px] text-teal-700 dark:text-teal-300">
                              Cupom: {draft.coupon}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top font-mono">
                          <div className="text-slate-900 dark:text-slate-100">
                            Meta {formatBRL(draft.target, false)}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            DD {formatBRL(draft.drawdown, false)}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top">
                          <div className="text-slate-800 dark:text-slate-200">
                            {draft.ddType ?? 'A Confirmar'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            Até {draft.maxContracts ?? 10} ct · Repasse {draft.payoutPct ?? 90}%
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top max-w-xs">
                          <div className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {rulesSummary || 'Regras básicas preenchidas'}
                          </div>
                          {draft.redFlags && draft.redFlags.length > 0 && (
                            <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                              Alertas: {draft.redFlags.slice(0, 2).join('; ')}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Atualizar do catálogo online
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Busca as últimas promoções e regras publicadas em <span className="font-mono text-xs">planos.json</span> (atualizado em{' '}
              <span className="font-mono text-xs">{formatDateBR(catalogUpdatedAt)}</span>). Atualiza planos existentes sem apagar sua assertividade.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {syncing ? 'Sincronizando...' : 'Sincronizar planos.json'}
            </button>
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Importar por print / texto / URL
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Backup pessoal e publicação
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Exporte <span className="font-mono text-xs">planos.json</span> após rodar o robô para publicar no seu repositório, ou salve um backup completo com suas configurações.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportCatalog}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Exportar planos.json
            </button>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Backup completo
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              Importar backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </section>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Fluxo recomendado para manter promoções sempre em dia
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sem precisar reescrever o app quando uma mesa altera cupom ou regulamento.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetCatalog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Restaurar catálogo padrão
          </button>
        </div>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2 text-sm">
          <li className="space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">01. Robô de 2 links</div>
            <p className="text-slate-600 dark:text-slate-400 text-xs leading-relaxed">
              Cole apenas a URL dos planos e a URL dos regulamentos (ou clique numa mesa já salva) para o robô coletar preços, cupons e regras.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">02. Revisão sem duplicar</div>
            <p className="text-slate-600 dark:text-slate-400 text-xs leading-relaxed">
              Confira os planos extraídos e aplique ao catálogo: planos existentes são atualizados com a nova data de revisão preservando seu perfil.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">03. Publicação em 1 clique</div>
            <p className="text-slate-600 dark:text-slate-400 text-xs leading-relaxed">
              Baixe o <span className="font-mono">planos.json</span> atualizado para compartilhar o catálogo renovado com todos os usuários.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
