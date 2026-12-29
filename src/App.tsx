import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogIn, LogOut, Moon, Sun, X } from 'lucide-react';
import type { CatalogFile, ExtractedPlanDraft, PropPlan, TabKey, TraderProfile } from './types';
import {
  computeApprovalBusinessDays,
  computeRecommendedLeverageRange,
  DEFAULT_TRADER_PROFILE,
  evaluatePlan,
  selectIdealAndClosestByFee,
} from './lib/calc';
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
import { upsertPlans } from './lib/importParser';
import { formatDateBR, getTodayLocalIso } from './lib/format';
import { useAuth } from './contexts/AuthContext';
import { ComparatorView } from './components/ComparatorView';
import { RiskView } from './components/RiskView';
import { RegulationsView } from './components/RegulationsView';
import { CatalogView } from './components/CatalogView';
import { UsersAdminView } from './components/UsersAdminView';
import { ImportModal } from './components/ImportModal';
import { PlanEditorModal } from './components/PlanEditorModal';

const STORAGE_KEYS = {
  plans: 'mesalab_plans_v1',
  profile: 'mesalab_profile_v1',
  compareIds: 'mesalab_compare_v1',
  catalogUpdatedAt: 'mesalab_catalog_updated_v1',
  catalogSchema: 'mesalab_catalog_schema_v1',
  defaultsV2: 'mesalab_defaults_v2',
  theme: 'mesalab_theme_v1',
};

const DEFAULT_COMPARE_IDS = ['lvl-start', 'lvl-growth', 'lvl-apex', 'lvl-grow-planilha'];

const ALL_NAV_ITEMS: Array<{ key: TabKey; label: string }> = [
  { key: 'comparador', label: 'Comparador' },
  { key: 'gestao', label: 'Gestão Sadia' },
  { key: 'regulamentos', label: 'Regulamentos' },
  { key: 'catalogo', label: 'Catálogo' },
  { key: 'usuarios', label: 'Usuários' },
];

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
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
  const [profile, setProfile] = useState<TraderProfile>(() => {
    const saved = readJsonStorage<Partial<TraderProfile>>(STORAGE_KEYS.profile, {});
    const today = getTodayLocalIso();
    let applyV2Defaults = false;
    try {
      applyV2Defaults = localStorage.getItem(STORAGE_KEYS.defaultsV2) !== '1';
      if (applyV2Defaults) {
        localStorage.setItem(STORAGE_KEYS.defaultsV2, '1');
      }
    } catch {
      // Ignore storage errors
    }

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
    const startDate = today;
    const approvalDays = merged.approvalDays || DEFAULT_TRADER_PROFILE.approvalDays;
    const cal = computeApprovalBusinessDays(startDate, approvalDays);
    return {
      ...merged,
      startDate,
      approvalDays,
      businessDays: cal.businessDays,
      holidays: 0,
    };
  });
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    readJsonStorage<string[]>(STORAGE_KEYS.compareIds, DEFAULT_COMPARE_IDS),
  );
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);
  const [catalogUpdatedAt, setCatalogUpdatedAt] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.catalogUpdatedAt) || '2026-12-29',
  );
  const [loadingInitial, setLoadingInitial] = useState<boolean>(plans.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'dark';
  });

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editorState, setEditorState] = useState<{ open: boolean; plan: PropPlan | null }>({
    open: false,
    plan: null,
  });
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep active tab strictly inside allowed tabs for the current role
  useEffect(() => {
    if (!canAccessTab(role, activeTab)) {
      setActiveTab(getDefaultTabForRole(role));
    }
  }, [role, activeTab]);

  // Close privileged modals immediately if user loses permission
  useEffect(() => {
    if (!canImportPlans(role)) {
      setImportModalOpen(false);
      setEditorState({ open: false, plan: null });
    }
  }, [role]);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(STORAGE_KEYS.theme, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Persist user data locally
  useEffect(() => {
    if (plans.length > 0) {
      localStorage.setItem(STORAGE_KEYS.plans, JSON.stringify(plans));
    }
  }, [plans]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
  }, [profile]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.compareIds, JSON.stringify(compareIds));
  }, [compareIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.catalogUpdatedAt, catalogUpdatedAt);
  }, [catalogUpdatedAt]);

  const fetchCatalog = useCallback(async (): Promise<CatalogFile> => {
    let res = await fetch('/api/catalog', { cache: 'no-store' });
    if (!res.ok) {
      res = await fetch('/planos.json', { cache: 'no-store' });
    }
    if (!res.ok) {
      throw new Error('Não foi possível baixar o catálogo planos.json.');
    }
    return (await res.json()) as CatalogFile;
  }, []);

  // Load initial catalog or auto-merge when central catalog.schemaVersion is newer
  useEffect(() => {
    let cancelled = false;
    const storedSchema = Number(localStorage.getItem(STORAGE_KEYS.catalogSchema) || '1');
    const isEmpty = plans.length === 0;

    fetchCatalog()
      .then((catalog) => {
        if (cancelled) return;
        const incomingSchema = Number(catalog.schemaVersion ?? 1);
        const incomingPlans = catalog.plans ?? [];
        if (isEmpty) {
          setPlans(incomingPlans);
          setCatalogUpdatedAt(catalog.updatedAt || getTodayLocalIso());
          localStorage.setItem(STORAGE_KEYS.catalogSchema, String(incomingSchema));
          setLoadError(null);
        } else if (incomingSchema > storedSchema && incomingPlans.length > 0) {
          setPlans((prev) => {
            const next = [...prev];
            for (const incoming of incomingPlans) {
              const idx = next.findIndex((p) => p.id === incoming.id);
              if (idx >= 0) {
                next[idx] = { ...incoming };
              } else {
                next.push(incoming);
              }
            }
            return next;
          });
          setCatalogUpdatedAt(catalog.updatedAt || getTodayLocalIso());
          localStorage.setItem(STORAGE_KEYS.catalogSchema, String(incomingSchema));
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
    // Intentionally run once on mount to avoid overwriting subsequent user edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCatalog]);

  const todayIso = useMemo(() => getTodayLocalIso(), []);

  // Access-filtered plans: geral ALWAYS sees ONLY LVL; while onlyLvlActive is true, all roles see ONLY LVL
  const visiblePlans = useMemo(
    () => filterPlansForAccess(plans, role, onlyLvlActive),
    [plans, role, onlyLvlActive],
  );

  const lvlPlansCount = useMemo(() => plans.filter(isLvlPlan).length, [plans]);

  const metricsList = useMemo(
    () => visiblePlans.map((plan) => evaluatePlan(plan, profile, todayIso)),
    [visiblePlans, profile, todayIso],
  );

  const visibleCompareIds = useMemo(() => {
    const visibleSet = new Set(visiblePlans.map((p) => p.id));
    const filtered = compareIds.filter((id) => visibleSet.has(id));
    return filtered.length > 0 ? filtered : visiblePlans.slice(0, 4).map((p) => p.id);
  }, [compareIds, visiblePlans]);

  const recommendedPlanId = useMemo(() => {
    const range = computeRecommendedLeverageRange(profile);
    const rec = selectIdealAndClosestByFee(metricsList, range, 2);
    return rec.ideal?.plan.id ?? metricsList[0]?.plan.id ?? '';
  }, [metricsList, profile]);

  const effectiveRiskId =
    selectedRiskId && metricsList.some((m) => m.plan.id === selectedRiskId)
      ? selectedRiskId
      : recommendedPlanId;

  const handleUpdateProfile = useCallback((patch: Partial<TraderProfile>) => {
    setProfile((prev) => {
      const next: TraderProfile = { ...prev, ...patch };
      if (patch.startDate !== undefined || patch.approvalDays !== undefined) {
        const startDate = next.startDate || getTodayLocalIso();
        const approvalDays = Math.max(1, Math.min(365, Math.round(next.approvalDays || DEFAULT_TRADER_PROFILE.approvalDays)));
        const cal = computeApprovalBusinessDays(startDate, approvalDays);
        next.startDate = cal.startDate;
        next.approvalDays = cal.calendarDays;
        next.businessDays = cal.businessDays;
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
    setSelectedRiskId(id);
    setProfile((prev) => ({ ...prev, preferredContracts: null, preferredOpsPerDay: null }));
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
      const target = plans.find((p) => p.id === id);
      setPlans((prev) => prev.filter((p) => p.id !== id));
      setCompareIds((prev) => prev.filter((x) => x !== id));
      if (target) {
        showToast(`Plano "${target.firm} — ${target.name}" removido.`);
      }
    },
    [plans, showToast],
  );

  const handleApplyImportedDrafts = useCallback(
    (drafts: ExtractedPlanDraft[], winRatePct: number, payoff: number) => {
      setProfile((prev) => ({
        ...prev,
        winRatePct: Math.min(95, Math.max(10, winRatePct || prev.winRatePct)),
        payoff: Math.min(5, Math.max(0.5, payoff || prev.payoff)),
      }));
      setPlans((prev) => {
        const { nextPlans, addedCount, updatedCount } = upsertPlans(prev, drafts, todayIso);
        showToast(
          `Importação concluída: ${addedCount} novo(s), ${updatedCount} atualizado(s).`,
        );
        return nextPlans;
      });
    },
    [todayIso, showToast],
  );

  const handleApplyCrawledPlans = useCallback(
    (drafts: ExtractedPlanDraft[]) => {
      setPlans((prev) => {
        const { nextPlans, addedCount, updatedCount } = upsertPlans(prev, drafts, todayIso);
        showToast(
          `Robô aplicado ao catálogo: ${addedCount} novo(s), ${updatedCount} atualizado(s).`,
        );
        return nextPlans;
      });
    },
    [todayIso, showToast],
  );

  const handleSyncCatalog = useCallback(async () => {
    const catalog = await fetchCatalog();
    setPlans((prev) => {
      const next = [...prev];
      for (const incoming of catalog.plans ?? []) {
        const idxById = next.findIndex((p) => p.id === incoming.id);
        if (idxById >= 0) {
          next[idxById] = { ...incoming };
        } else {
          next.push(incoming);
        }
      }
      return next;
    });
    setCatalogUpdatedAt(catalog.updatedAt || todayIso);
    localStorage.setItem(STORAGE_KEYS.catalogSchema, String(catalog.schemaVersion ?? 2));
  }, [fetchCatalog, todayIso]);

  const handleResetCatalog = useCallback(async () => {
    try {
      const catalog = await fetchCatalog();
      setPlans(catalog.plans ?? []);
      setCompareIds(DEFAULT_COMPARE_IDS);
      setCatalogUpdatedAt(catalog.updatedAt || todayIso);
      localStorage.setItem(STORAGE_KEYS.catalogSchema, String(catalog.schemaVersion ?? 2));
      showToast('Catálogo padrão restaurado.');
    } catch {
      showToast('Não foi possível restaurar o catálogo padrão.');
    }
  }, [fetchCatalog, todayIso, showToast]);

  const handleImportBackup = useCallback(
    (data: { plans: PropPlan[]; profile?: Partial<TraderProfile> }) => {
      setPlans(data.plans);
      if (data.profile) {
        setProfile((prev) => ({ ...prev, ...data.profile }));
      }
      showToast(`Backup restaurado (${data.plans.length} planos).`);
    },
    [showToast],
  );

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

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab(getDefaultTabForRole(role))}
            className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Calculadora de Mesa
          </button>

          {/* Zone 2: Role-gated navigation links */}
          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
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

          {/* Zone 3: Privileged import action + Auth control */}
          <div className="flex items-center gap-2.5 shrink-0">
            {userCanImport && (
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Importar planos
              </button>
            )}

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

        {/* Mobile navigation row (only shown when user has multiple tabs) */}
        {navItems.length > 1 && (
          <nav
            aria-label="Navegação móvel"
            className="md:hidden flex items-center justify-between gap-1 px-3 pb-2 overflow-x-auto"
          >
            {navItems.map((item) => {
              const active = safeActiveTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* Auth feedback banner */}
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

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-8">
        {loadingInitial ? (
          <div className="space-y-4 animate-pulse" aria-busy="true">
            <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-20 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-80 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
        ) : loadError ? (
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-8 text-center space-y-3">
            <p className="text-sm text-red-700 dark:text-red-400">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                setLoadingInitial(true);
                fetchCatalog()
                  .then((cat) => {
                    setPlans(cat.plans ?? []);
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
          <>
            {safeActiveTab === 'comparador' && userCanSeeComparator && (
              <ComparatorView
                metricsList={metricsList}
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                compareIds={visibleCompareIds}
                onToggleCompare={handleToggleCompare}
                onReplaceCompare={handleReplaceCompare}
                onOpenRisk={handleOpenRisk}
                onEditPlan={(plan) => setEditorState({ open: true, plan })}
                onDeletePlan={handleDeletePlan}
                onNewPlan={() => setEditorState({ open: true, plan: null })}
              />
            )}

            {safeActiveTab === 'gestao' && (
              <RiskView
                metricsList={metricsList}
                selectedPlanId={effectiveRiskId}
                recommendedPlanId={recommendedPlanId}
                onSelectPlan={setSelectedRiskId}
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                canSeeComparator={userCanSeeComparator}
              />
            )}

            {safeActiveTab === 'regulamentos' && canAccessTab(role, 'regulamentos') && (
              <RegulationsView
                metricsList={metricsList}
                onEditPlan={(plan) => setEditorState({ open: true, plan })}
              />
            )}

            {safeActiveTab === 'catalogo' && canAccessTab(role, 'catalogo') && (
              <CatalogView
                plans={visiblePlans}
                profile={profile}
                catalogUpdatedAt={catalogUpdatedAt}
                onSyncCatalog={handleSyncCatalog}
                onApplyCrawledPlans={handleApplyCrawledPlans}
                onImportBackup={handleImportBackup}
                onResetCatalog={handleResetCatalog}
                onOpenImportModal={() => setImportModalOpen(true)}
              />
            )}

            {safeActiveTab === 'usuarios' && userCanManageUsers && (
              <UsersAdminView
                totalPlansCount={plans.length}
                lvlPlansCount={lvlPlansCount}
                onNotify={showToast}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Footer with Theme Toggle */}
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

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-sm shadow-lg"
        >
          {toast}
        </div>
      )}

      {/* Privileged Modals */}
      {userCanImport && (
        <>
          <ImportModal
            open={importModalOpen}
            onClose={() => setImportModalOpen(false)}
            existingPlans={plans}
            profile={profile}
            onApply={handleApplyImportedDrafts}
          />

          <PlanEditorModal
            open={editorState.open}
            initialPlan={editorState.plan}
            onClose={() => setEditorState({ open: false, plan: null })}
            onSave={handleSavePlan}
          />
        </>
      )}
    </div>
  );
}
