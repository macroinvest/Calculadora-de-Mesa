import fs from 'fs';
import path from 'path';
import type {
  CatalogApiResponse,
  CatalogFile,
  DailyFirmSyncResult,
  DailySyncStatus,
  ExtractedPlanDraft,
  ResearchedFirmSummary,
} from '../src/types';
import { mergeFirmSources } from './crawler';
import { upsertPlans } from './importParser';

export const DAILY_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANUAL_COOLDOWN_MS = 2 * 60 * 1000;

interface DailyCacheSnapshot {
  schemaVersion: number;
  updatedAt: string;
  lastRunAt: string;
  plans: CatalogFile['plans'];
  firmResults: DailyFirmSyncResult[];
}

export type FirmCrawlExecutor = (firm: ResearchedFirmSummary) => Promise<{
  ok: boolean;
  drafts: ExtractedPlanDraft[];
  message: string;
}>;

export class DailyCatalogService {
  private readonly baseCatalogPath: string;
  private readonly fallbackCatalogPath: string;
  private readonly cacheDir: string;
  private readonly cacheFilePath: string;

  private activeCatalog: CatalogFile;
  private status: DailySyncStatus;
  private inFlightRefresh: Promise<DailySyncStatus> | null = null;
  private lastManualTriggerMs = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(options: {
    baseCatalogPath: string;
    fallbackCatalogPath: string;
    cacheDir: string;
    aiConfigured: boolean;
  }) {
    this.baseCatalogPath = options.baseCatalogPath;
    this.fallbackCatalogPath = options.fallbackCatalogPath;
    this.cacheDir = path.resolve(options.cacheDir);
    const resolvedCache = path.resolve(this.cacheDir, 'daily-catalog-cache.json');
    if (!resolvedCache.startsWith(this.cacheDir + path.sep)) {
      throw new Error('Caminho de cache inválido.');
    }
    this.cacheFilePath = resolvedCache;

    this.activeCatalog = this.loadCatalogWithCache();
    const firms = mergeFirmSources(this.activeCatalog.plans);
    const cachedMeta = this.readCacheSnapshot();
    const lastRunAt = cachedMeta?.lastRunAt ?? null;

    this.status = {
      enabled: true,
      aiConfigured: options.aiConfigured,
      intervalHours: 24,
      running: false,
      lastRunAt,
      nextRunAt: lastRunAt
        ? new Date(new Date(lastRunAt).getTime() + DAILY_REFRESH_INTERVAL_MS).toISOString()
        : new Date(Date.now() + DAILY_REFRESH_INTERVAL_MS).toISOString(),
      firmsTotal: firms.length,
      firmsUpdated: cachedMeta?.firmResults.filter((r) => r.ok).length ?? 0,
      plansUpdated:
        cachedMeta?.firmResults.reduce((acc, r) => acc + r.added + r.updated, 0) ?? 0,
      lastMessage: lastRunAt
        ? 'Catálogo sincronizado automaticamente no servidor.'
        : options.aiConfigured
          ? 'Sincronização diária automática agendada (a cada 24h).'
          : 'Catálogo central ativo. Configure GEMINI_API_KEY no servidor para habilitar varredura diária automática dos sites.',
      firmResults: cachedMeta?.firmResults ?? [],
    };
  }

  private readBaseCatalog(): CatalogFile {
    const targetPath = fs.existsSync(this.baseCatalogPath)
      ? this.baseCatalogPath
      : this.fallbackCatalogPath;
    const raw = fs.readFileSync(targetPath, 'utf-8');
    return JSON.parse(raw) as CatalogFile;
  }

  private readCacheSnapshot(): DailyCacheSnapshot | null {
    try {
      if (!fs.existsSync(this.cacheFilePath)) return null;
      const parsed = JSON.parse(fs.readFileSync(this.cacheFilePath, 'utf-8')) as DailyCacheSnapshot;
      if (!parsed || !Array.isArray(parsed.plans)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private writeCacheSnapshot(snapshot: DailyCacheSnapshot): void {
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      fs.writeFileSync(this.cacheFilePath, JSON.stringify(snapshot, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Não foi possível gravar cache diário do catálogo:', err);
    }
  }

  private loadCatalogWithCache(): CatalogFile {
    const base = this.readBaseCatalog();
    const cached = this.readCacheSnapshot();
    if (!cached || cached.schemaVersion < base.schemaVersion) {
      return base;
    }
    return {
      ...base,
      updatedAt: cached.updatedAt || base.updatedAt,
      plans: cached.plans.length >= base.plans.length ? cached.plans : base.plans,
    };
  }

  public getCatalogResponse(): CatalogApiResponse {
    const firmSources = mergeFirmSources(this.activeCatalog.plans);
    return {
      ...this.activeCatalog,
      dailySync: {
        ...this.status,
        firmsTotal: firmSources.length,
      },
      firmSources,
    };
  }

  public getStatus(): DailySyncStatus {
    return { ...this.status };
  }

  public startDailyScheduler(executor: FirmCrawlExecutor): void {
    if (this.timer) return;

    const lastMs = this.status.lastRunAt ? new Date(this.status.lastRunAt).getTime() : 0;
    const isStale = !lastMs || Date.now() - lastMs >= DAILY_REFRESH_INTERVAL_MS;

    if (this.status.aiConfigured && isStale) {
      // Run first daily check shortly after boot without blocking server startup
      const bootTimer = setTimeout(() => {
        void this.refreshAllFirms(executor, { manual: false });
      }, 15_000);
      bootTimer.unref();
    }

    this.timer = setInterval(() => {
      if (this.status.aiConfigured) {
        void this.refreshAllFirms(executor, { manual: false });
      }
    }, DAILY_REFRESH_INTERVAL_MS);
    this.timer.unref();
  }

  public async refreshAllFirms(
    executor: FirmCrawlExecutor,
    options: { manual?: boolean } = {},
  ): Promise<DailySyncStatus> {
    if (this.inFlightRefresh) {
      return this.inFlightRefresh;
    }

    const nowMs = Date.now();
    if (options.manual && this.lastManualTriggerMs > 0 && nowMs - this.lastManualTriggerMs < MANUAL_COOLDOWN_MS) {
      const waitSec = Math.ceil((MANUAL_COOLDOWN_MS - (nowMs - this.lastManualTriggerMs)) / 1000);
      return {
        ...this.status,
        lastMessage: `Aguarde ${waitSec}s antes de iniciar outra varredura completa das mesas.`,
      };
    }

    if (options.manual) {
      this.lastManualTriggerMs = nowMs;
    }

    const run = async (): Promise<DailySyncStatus> => {
      const startedAtIso = new Date().toISOString();
      const todayIso = startedAtIso.slice(0, 10);
      const firms = mergeFirmSources(this.activeCatalog.plans).filter((f) => Boolean(f.plansUrl));

      this.status = {
        ...this.status,
        running: true,
        firmsTotal: firms.length,
        lastMessage: `Verificando ${firms.length} mesas cadastradas...`,
      };

      const firmResults: DailyFirmSyncResult[] = [];
      let workingPlans = [...this.activeCatalog.plans];
      let totalTouched = 0;
      let okCount = 0;

      for (const firm of firms) {
        const checkedAt = new Date().toISOString();
        try {
          const outcome = await executor(firm);
          if (outcome.ok && outcome.drafts.length > 0) {
            const merged = upsertPlans(workingPlans, outcome.drafts, todayIso);
            workingPlans = merged.nextPlans;
            totalTouched += merged.addedCount + merged.updatedCount;
            okCount += 1;
            firmResults.push({
              firm: firm.firm,
              ok: true,
              plansFound: outcome.drafts.length,
              added: merged.addedCount,
              updated: merged.updatedCount,
              message: outcome.message,
              checkedAt,
            });
          } else {
            firmResults.push({
              firm: firm.firm,
              ok: false,
              plansFound: 0,
              added: 0,
              updated: 0,
              message: outcome.message,
              checkedAt,
            });
          }
        } catch (err) {
          firmResults.push({
            firm: firm.firm,
            ok: false,
            plansFound: 0,
            added: 0,
            updated: 0,
            message: err instanceof Error ? err.message : 'Falha ao consultar o site da mesa.',
            checkedAt,
          });
        }
      }

      const finishedAtIso = new Date().toISOString();
      if (totalTouched > 0) {
        this.activeCatalog = {
          ...this.activeCatalog,
          updatedAt: todayIso,
          plans: workingPlans,
        };
      }

      this.writeCacheSnapshot({
        schemaVersion: this.activeCatalog.schemaVersion,
        updatedAt: this.activeCatalog.updatedAt,
        lastRunAt: finishedAtIso,
        plans: this.activeCatalog.plans,
        firmResults,
      });

      this.status = {
        ...this.status,
        running: false,
        lastRunAt: finishedAtIso,
        nextRunAt: new Date(Date.now() + DAILY_REFRESH_INTERVAL_MS).toISOString(),
        firmsTotal: firms.length,
        firmsUpdated: okCount,
        plansUpdated: totalTouched,
        lastMessage:
          totalTouched > 0
            ? `Sincronização concluída: ${okCount}/${firms.length} mesas verificadas (${totalTouched} plano(s) atualizados).`
            : `Verificação diária executada (${okCount}/${firms.length} mesas respondidas). Catálogo preservado intacto.`,
        firmResults,
      };

      return this.getStatus();
    };

    this.inFlightRefresh = run().finally(() => {
      this.inFlightRefresh = null;
    });
    return this.inFlightRefresh;
  }
}
