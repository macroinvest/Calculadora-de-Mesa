import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogIn, LogOut, Moon, Sun, X } from 'lucide-react';
import type {
  CalculateResponse,
  DailySyncStatus,
  ExtractedPlanDraft,
  PropPlan,
  ResearchedFirmSummary,
  TabKey,
  TraderProfile,
} from './types';
import {
  calculateWorkspaceApi,
  DEFAULT_TRADER_PROFILE,
  fetchCatalogApi,
  refreshCatalogApi,
  upsertPlansApi,
} from './lib/api';
import {
  canAccessTab,
  canImportPlans,
  canManageUsers,
  filterPlansForAccess,
  getAllowedTabsForRole,
  getDefaultTabForRole,
  getRoleLabel,
  isLvlPlan,
} from './lib/access';
import { formatDateBR, getTodayLocalIso } from './lib/format';
import { getDefaultApprovalDaysForPlan } from './lib/payout';
import { useAuth } from './contexts/AuthContext';
import { RiskView } from './components/RiskView';

const ComparatorView = lazy(() =>
  import('./components/ComparatorView').then((m) => ({ default: m.ComparatorView })),
);
const CrossFirmCompareView = lazy(() =>
  import('./components/CrossFirmCompareView').then((m) => ({ default: m.CrossFirmCompareView })),
);
const RegulationsView = lazy(() =>
  import('./components/RegulationsView').then((m) => ({ default: m.RegulationsView })),
);
const CatalogView = lazy(() =>
  import('./components/CatalogView').then((m) => ({ default: m.CatalogView })),
);
const UsersAdminView = lazy(() =>
  import('./components/UsersAdminView').then((m) => ({ default: m.UsersAdminView })),
);
const ImportModal = lazy(() =>
  import('./components/ImportModal').then((m) => ({ default: m.ImportModal })),
);
const PlanEditorModal = lazy(() =>
  import('./components/PlanEditorModal').then((m) => ({ default: m.PlanEditorModal })),
);

const STORAGE_KEYS = {
  plans: 'mesalab_plans_v1',
  profile: 'mesalab_profile_v1',
  compareIds: 'mesalab_compare_v1',
  catalogUpdatedAt: 'mesalab_catalog_updated_v1',
  catalogSchema: 'mesalab_catalog_schema_v1',
  defaultsV2: 'mesalab_defaults_v2',
  theme: 'mesalab_theme_v1',
};

const DEFAULT_COMPARE_IDS = ['lvl-start', 'lvl-growth', 'lvl-apex', 'mide-active-4'];

const ALL_NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: 'comparador', label: 'Mesa Ideal' },
  { key: 'gestao', label: 'Gestão' },
  { key: 'mesas', label: 'Comparador' },
  { key: 'regulamentos', label: 'Regulamentos' },
  { key: 'catalogo', label: 'Catálogo' },
  { key: 'usuarios', label: 'Usuários' },
];

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted-context errors
  }
}

function ViewSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true">
      <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="h-20 rounded-xl bg-slate-200 dark:bg-slate-800" />
      <div className="h-80 rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

export default function App() {
  const {
    authReady,
    firebaseUser,
    userProfile,
    role,
    onlyLvlActive,
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<TabKey>('gestao');
  const [plans, setPlans] = useState<PropPlan[]>(() =>
    readJsonStorage<PropPlan[]>(STORAGE_KEYS.plans, []),
  );
  const plansRef = useRef<PropPlan[]>(plans);
  plansRef.current = plans;

  const [profile, setProfile] = useState<TraderProfile>(() => {
    const saved = readJsonStorage<Partial<TraderProfile>>(STORAGE_KEYS.profile, {});
    const today = getTodayLocalIso();
    const applyV2Defaults = readStorage(STORAGE_KEYS.defaultsV2) !== '1';
    if (applyV2Defaults) writeStorage(STORAGE_KEYS.defaultsV2, '1');

    const merged: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      ...saved,
      ...(applyV2Defaults
        ? {
            winRatePct: DEFAULT_TRADER_PROFILE.winRatePct,
            payoff: DEFAULT_TRADER_PROFILE.payoff,
            approvalDays: DEFAULT_TRADER_PROFILE.approvalDays,
            asset: DEFAULT_TRADER_PROFILE.asset,
            costPerContractWdo: DEFAULT_TRADER_PROFILE.costPerContractWdo,
          }
        : {}),
    };
    return {
      ...merged,
      startDate: today,
      approvalDays: merged.approvalDays || DEFAULT_TRADER_PROFILE.approvalDays,
      holidays: 0,
    };
  });

  const [compareIds, setCompareIds] = useState<string[]>(() =>
    readJsonStorage<string[]>(STORAGE_KEYS.compareIds, DEFAULT_COMPARE_IDS),
  );
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);
  const [catalogUpdatedAt, setCatalogUpdatedAt] = useState<string>(
    () => readStorage(STORAGE_KEYS.catalogUpdatedAt) || '2026-12-29',
  );
  const [dailySync, setDailySync] = useState<DailySyncStatus | null>(null);
  const [firmSources, setFirmSources] = useState<ResearchedFirmSummary[]>([]);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(plans.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [calcResult, setCalcResult] = useState<CalculateResponse | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const hasCalculatedOnce = useRef(false);
  const hasSyncedInitialPlanDays = useRef(false);
  const skipNextDebounceRef = useRef(false);

  const [darkMode, setDarkMode] = useState<boolean>(
    () => readStorage(STORAGE_KEYS.theme) === 'dark',
  );
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editorState, setEditorState] = useState<{ open: boolean; plan: PropPlan | null }>({
    open: false,
    plan: null,
  });
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!canAccessTab(role, activeTab)) setActiveTab(getDefaultTabForRole(role));
  }, [role, activeTab]);

  useEffect(() => {
    if (!canImportPlans(role)) {
      setImportModalOpen(false);
      setEditorState({ open: false, plan: null });
    }
  }, [role]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    writeStorage(STORAGE_KEYS.theme, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    if (plans.length > 0) writeJsonStorage(STORAGE_KEYS.plans, plans);
  }, [plans]);

  useEffect(() => {
    writeJsonStorage(STORAGE_KEYS.profile, profile);
  }, [profile]);

  useEffect(() => {
    writeJsonStorage(STORAGE_KEYS.compareIds, compareIds);
  }, [compareIds]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.catalogUpdatedAt, catalogUpdatedAt);
  }, [catalogUpdatedAt]);

  // Load central catalog & daily sync metadata on mount
  useEffect(() => {
    let cancelled = false;
    const storedSchema = Number(readStorage(STORAGE_KEYS.catalogSchema) || '1');
    const isEmpty = plansRef.current.length === 0;

    fetchCatalogApi()
      .then((catalog) => {
        if (cancelled) return;
        const incomingSchema = Number(catalog.schemaVersion ?? 1);
        const incomingPlans = catalog.plans ?? [];
        setDailySync(catalog.dailySync ?? null);
        setFirmSources(catalog.firmSources ?? []);

        if (isEmpty) {
          setPlans(incomingPlans);
          setCatalogUpdatedAt(catalog.updatedAt || getTodayLocalIso());
          writeStorage(STORAGE_KEYS.catalogSchema, String(incomingSchema));
          setLoadError(null);
        } else if (incomingSchema > storedSchema && incomingPlans.length > 0) {
          setPlans((prev) => {
            const incomingIds = new Set(incomingPlans.map((p) => p.id));
            const preservedCustom = prev.filter(
              (p) => !incomingIds.has(p.id) && p.id !== 'lvl-grow-planilha',
            );
            return [...incomingPlans, ...preservedCustom];
          });
          setCatalogUpdatedAt(catalog.updatedAt || getTodayLocalIso());
          writeStorage(STORAGE_KEYS.catalogSchema, String(incomingSchema));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (isEmpty) {
          setLoadError(err instanceof Error ? err.message : 'Erro ao carregar catálogo inicial.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInitial(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const todayIso = useMemo(() => getTodayLocalIso(), []);

  const visiblePlans = useMemo(
    () => filterPlansForAccess(plans, role, onlyLvlActive),
    [plans, role, onlyLvlActive],
  );
  const lvlPlansCount = useMemo(() => plans.filter(isLvlPlan).length, [plans]);

  // Execute ALL calculations on the backend via POST /api/calculate
  useEffect(() => {
    if (visiblePlans.length === 0) {
      setCalcResult(null);
      return;
    }

    const controller = new AbortController();
    const delayMs = hasCalculatedOnce.current && !skipNextDebounceRef.current ? 50 : 0;
    skipNextDebounceRef.current = false;

    const timer = window.setTimeout(() => {
      calculateWorkspaceApi(
        {
          plans: visiblePlans,
          profile,
          selectedPlanId: selectedRiskId,
          referenceDateIso: todayIso,
        },
        controller.signal,
      )
        .then((res) => {
          hasCalculatedOnce.current = true;
          setCalcResult(res);
          setCalcError(null);
          if (!hasSyncedInitialPlanDays.current) {
            hasSyncedInitialPlanDays.current = true;
            const activePlan =
              res.metricsList.find((m) => m.plan.id === res.selectedPlanId)?.plan ??
              res.metricsList[0]?.plan;
            if (activePlan) {
              const targetDays = getDefaultApprovalDaysForPlan(activePlan);
              setProfile((prev) => {
                if (prev.approvalDays === targetDays) return prev;
                skipNextDebounceRef.current = true;
                return {
                  ...prev,
                  approvalDays: targetDays,
                  startDate: prev.startDate || todayIso,
                  holidays: 0,
                };
              });
            }
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setCalcError(err instanceof Error ? err.message : 'Erro ao calcular no servidor.');
        });
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [visiblePlans, profile, selectedRiskId, todayIso]);

  const metricsList = calcResult?.metricsList ?? [];
  const recommendedPlanId = calcResult?.recommendedPlanId ?? '';
  const effectiveRiskId = calcResult?.selectedPlanId ?? '';

  const visibleCompareIds = useMemo(() => {
    const visibleSet = new Set(visiblePlans.map((p) => p.id));
    const filtered = compareIds.filter((id) => visibleSet.has(id));
    return filtered.length > 0 ? filtered : visiblePlans.slice(0, 4).map((p) => p.id);
  }, [compareIds, visiblePlans]);

  const handleUpdateProfile = useCallback((patch: Partial<TraderProfile>) => {
    setProfile((prev) => {
      const next: TraderProfile = { ...prev, ...patch };
      if (patch.startDate !== undefined || patch.approvalDays !== undefined) {
        next.startDate = next.startDate || getTodayLocalIso();
        next.approvalDays = Math.max(
          1,
          Math.min(365, Math.round(next.approvalDays || DEFAULT_TRADER_PROFILE.approvalDays)),
        );
        next.holidays = 0;
      } else if (patch.businessDays !== undefined) {
        next.startDate = null;
      }
      return next;
    });
  }, []);

  const handleToggleCompare = useCallback((id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  }, []);

  const handleReplaceCompare = useCallback((ids: string[]) => {
    setCompareIds(ids.slice(0, 4));
  }, []);

  const handleOpenRisk = useCallback((id: string) => {
    const targetPlan = plansRef.current.find((p) => p.id === id);
    const defaultDays = targetPlan ? getDefaultApprovalDaysForPlan(targetPlan) : null;
    hasSyncedInitialPlanDays.current = true;
    setSelectedRiskId(id);
    setProfile((prev) => ({
      ...prev,
      preferredContracts: null,
      preferredOpsPerDay: null,
      ...(defaultDays !== null
        ? { approvalDays: defaultDays, startDate: prev.startDate || getTodayLocalIso(), holidays: 0 }
        : {}),
    }));
    setActiveTab('gestao');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSavePlan = useCallback(
    (saved: PropPlan) => {
      setPlans((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      showToast(`Plano "${saved.firm} — ${saved.name}" salvo.`);
    },
    [showToast],
  );

  const handleDeletePlan = useCallback(
    (id: string) => {
      const target = plansRef.current.find((p) => p.id === id);
      setPlans((prev) => prev.filter((p) => p.id !== id));
      setCompareIds((prev) => prev.filter((x) => x !== id));
      if (target) showToast(`Plano "${target.firm} — ${target.name}" removido.`);
    },
    [showToast],
  );

  const handleApplyImportedDrafts = useCallback(
    async (drafts: ExtractedPlanDraft[], winRatePct: number, payoff: number) => {
      setProfile((prev) => ({
        ...prev,
        winRatePct: Math.min(95, Math.max(10, winRatePct || prev.winRatePct)),
        payoff: Math.min(5, Math.max(0.5, payoff || prev.payoff)),
      }));
      try {
        const merged = await upsertPlansApi(plansRef.current, drafts);
        setPlans(merged.nextPlans);
        showToast(
          `Importação concluída: ${merged.addedCount} novo(s), ${merged.updatedCount} atualizado(s).`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Erro ao aplicar planos importados.');
      }
    },
    [showToast],
  );

  const handleApplyCrawledPlans = useCallback(
    async (drafts: ExtractedPlanDraft[]) => {
      try {
        const merged = await upsertPlansApi(plansRef.current, drafts);
        setPlans(merged.nextPlans);
        showToast(
          `Robô aplicado ao catálogo: ${merged.addedCount} novo(s), ${merged.updatedCount} atualizado(s).`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Erro ao aplicar planos do robô.');
      }
    },
    [showToast],
  );

  const handleSyncCatalog = useCallback(async () => {
    const catalog = await fetchCatalogApi();
    setPlans((prev) => {
      const next = [...prev];
      for (const incoming of catalog.plans ?? []) {
        const idxById = next.findIndex((p) => p.id === incoming.id);
        if (idxById >= 0) next[idxById] = { ...incoming };
        else next.push(incoming);
      }
      return next;
    });
    setDailySync(catalog.dailySync ?? null);
    setFirmSources(catalog.firmSources ?? []);
    setCatalogUpdatedAt(catalog.updatedAt || todayIso);
    writeStorage(STORAGE_KEYS.catalogSchema, String(catalog.schemaVersion ?? 3));
  }, [todayIso]);

  const handleRefreshAllFirms = useCallback(async () => {
    const catalog = await refreshCatalogApi();
    setPlans(catalog.plans ?? []);
    setDailySync(catalog.dailySync ?? null);
    setFirmSources(catalog.firmSources ?? []);
    setCatalogUpdatedAt(catalog.updatedAt || todayIso);
    writeStorage(STORAGE_KEYS.catalogSchema, String(catalog.schemaVersion ?? 3));
    const message = catalog.dailySync?.lastMessage || 'Catálogo atualizado.';
    showToast(message);
    return message;
  }, [todayIso, showToast]);

  const handleResetCatalog = useCallback(async () => {
    try {
      const catalog = await fetchCatalogApi();
      setPlans(catalog.plans ?? []);
      setCompareIds(DEFAULT_COMPARE_IDS);
      setDailySync(catalog.dailySync ?? null);
      setFirmSources(catalog.firmSources ?? []);
      setCatalogUpdatedAt(catalog.updatedAt || todayIso);
      writeStorage(STORAGE_KEYS.catalogSchema, String(catalog.schemaVersion ?? 3));
      showToast('Catálogo padrão restaurado.');
    } catch {
      showToast('Não foi possível restaurar o catálogo padrão.');
    }
  }, [todayIso, showToast]);

  const handleImportBackup = useCallback(
    (data: { plans: PropPlan[]; profile?: Partial<TraderProfile> }) => {
      setPlans(data.plans);
      if (data.profile) setProfile((prev) => ({ ...prev, ...data.profile }));
      showToast(`Backup restaurado (${data.plans.length} planos).`);
    },
    [showToast],
  );

  const handleEditPlan = useCallback((plan: PropPlan) => {
    setEditorState({ open: true, plan });
  }, []);

  const handleNewPlan = useCallback(() => {
    setEditorState({ open: true, plan: null });
  }, []);

  const handleOpenImportModal = useCallback(() => setImportModalOpen(true), []);
  const handleCloseImportModal = useCallback(() => setImportModalOpen(false), []);
  const handleCloseEditor = useCallback(() => setEditorState({ open: false, plan: null }), []);

  const allowedTabKeys = useMemo(() => getAllowedTabsForRole(role), [role]);
  const navItems = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => allowedTabKeys.includes(item.key)),
    [allowedTabKeys],
  );

  const userCanImport = canImportPlans(role);
  const userCanSeeComparator = canAccessTab(role, 'comparador');
  const userCanManageUsers = canManageUsers(role);
  const safeActiveTab: TabKey = canAccessTab(role, activeTab)
    ? activeTab
    : getDefaultTabForRole(role);

  const isWaitingForInitialCalc = !loadingInitial && !loadError && visiblePlans.length > 0 && !calcResult && !calcError;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1360px] mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 md:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab(getDefaultTabForRole(role))}
            className="font-display text-[15px] sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer truncate"
          >
            Calculadora de Mesa
          </button>

          <nav aria-label="Navegação principal" className="hidden lg:flex items-center gap-5 text-sm font-medium">
            {navItems.map((item) => {
              const active = safeActiveTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-teal-700 text-teal-800 dark:border-teal-400 dark:text-teal-300'
                      : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {firebaseUser ? (
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex flex-col items-end leading-tight">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 max-w-[140px] truncate">
                    {userProfile?.displayName || firebaseUser.email}
                  </span>
                  <span className="text-[11px] text-teal-700 dark:text-teal-400 font-medium">
                    {getRoleLabel(role)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void signOutUser()}
                  aria-label="Sair da conta"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sair</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!authReady || authBusy}
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{authBusy ? 'Entrando...' : 'Entrar'}</span>
              </button>
            )}
          </div>
        </div>

        {navItems.length > 1 && (
          <nav
            aria-label="Navegação móvel"
            className="lg:hidden flex items-center justify-start gap-1.5 px-3.5 pb-2.5 overflow-x-auto no-scrollbar snap-x"
          >
            {navItems.map((item) => {
              const active = safeActiveTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`snap-start px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'bg-slate-100/80 text-slate-700 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {authError && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Fechar aviso"
              className="p-1 rounded hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-8">
        {loadingInitial || isWaitingForInitialCalc ? (
          <ViewSkeleton />
        ) : loadError || calcError ? (
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-8 text-center space-y-3">
            <p className="text-sm text-red-700 dark:text-red-400">{loadError || calcError}</p>
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                setCalcError(null);
                setLoadingInitial(true);
                fetchCatalogApi()
                  .then((cat) => {
                    setPlans(cat.plans ?? []);
                    setDailySync(cat.dailySync ?? null);
                    setFirmSources(cat.firmSources ?? []);
                    setCatalogUpdatedAt(cat.updatedAt || todayIso);
                  })
                  .catch((e) => setLoadError(e instanceof Error ? e.message : 'Erro ao carregar.'))
                  .finally(() => setLoadingInitial(false));
              }}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        ) : (
          <Suspense fallback={<ViewSkeleton />}>
            {safeActiveTab === 'comparador' && userCanSeeComparator && calcResult && (
              <ComparatorView
                metricsList={metricsList}
                leverageRange={calcResult.leverageRange}
                idealPlusClosest={calcResult.idealPlusClosest}
                profileIncoherence={calcResult.profileIncoherence}
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                compareIds={visibleCompareIds}
                onToggleCompare={handleToggleCompare}
                onReplaceCompare={handleReplaceCompare}
                onOpenRisk={handleOpenRisk}
                onEditPlan={handleEditPlan}
                onDeletePlan={handleDeletePlan}
                onNewPlan={handleNewPlan}
              />
            )}

            {safeActiveTab === 'mesas' && canAccessTab(role, 'mesas') && (
              <CrossFirmCompareView
                allPlans={plans}
                profile={profile}
                todayIso={todayIso}
                onlyLvlActive={onlyLvlActive}
                onOpenRisk={handleOpenRisk}
              />
            )}

            {safeActiveTab === 'gestao' && (
              <RiskView
                metricsList={metricsList}
                selectedPlanId={effectiveRiskId}
                recommendedPlanId={recommendedPlanId}
                calendarSummary={calcResult?.calendarSummary ?? null}
                riskDetail={calcResult?.selectedRiskDetail ?? null}
                onSelectPlan={setSelectedRiskId}
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                canSeeComparator={userCanSeeComparator}
              />
            )}

            {safeActiveTab === 'regulamentos' && canAccessTab(role, 'regulamentos') && (
              <RegulationsView
                allPlans={plans}
                canEdit={userCanImport}
                onlyLvlActive={onlyLvlActive}
                onEditPlan={handleEditPlan}
                onOpenRisk={handleOpenRisk}
              />
            )}

            {safeActiveTab === 'catalogo' && canAccessTab(role, 'catalogo') && (
              <CatalogView
                plans={visiblePlans}
                profile={profile}
                catalogUpdatedAt={catalogUpdatedAt}
                dailySync={dailySync}
                serverFirmSources={firmSources}
                onSyncCatalog={handleSyncCatalog}
                onRefreshAllFirms={handleRefreshAllFirms}
                onApplyCrawledPlans={handleApplyCrawledPlans}
                onImportBackup={handleImportBackup}
                onResetCatalog={handleResetCatalog}
                onOpenImportModal={handleOpenImportModal}
              />
            )}

            {safeActiveTab === 'usuarios' && userCanManageUsers && (
              <UsersAdminView
                totalPlansCount={plans.length}
                lvlPlansCount={lvlPlansCount}
                onNotify={showToast}
              />
            )}
          </Suspense>
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div>
            Calculadora de Mesa · Catálogo revisado em {formatDateBR(catalogUpdatedAt)} · Confirme cupons e regulamentos no site oficial antes de comprar.
          </div>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            {darkMode ? (
              <>
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                Tema claro
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                Tema escuro
              </>
            )}
          </button>
        </div>
      </footer>

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-3.5 right-3.5 sm:left-auto sm:bottom-5 sm:right-5 sm:max-w-sm z-50 px-4 py-3 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-sm shadow-lg"
        >
          {toast}
        </div>
      )}

      {userCanImport && (importModalOpen || editorState.open) && (
        <Suspense fallback={null}>
          {importModalOpen && (
            <ImportModal
              open={importModalOpen}
              onClose={handleCloseImportModal}
              existingPlans={plans}
              profile={profile}
              onApply={handleApplyImportedDrafts}
            />
          )}

          {editorState.open && (
            <PlanEditorModal
              open={editorState.open}
              initialPlan={editorState.plan}
              onClose={handleCloseEditor}
              onSave={handleSavePlan}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
