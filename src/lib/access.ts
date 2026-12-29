import type { PropPlan, TabKey, UserRole } from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'contato@renatonogueira.mus.br';
export const DEFAULT_ONLY_LVL_ACTIVE = true;

const VALID_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'especial', 'geral']);
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isValidRole(value: unknown): value is UserRole {
  return typeof value === 'string' && VALID_ROLES.has(value as UserRole);
}

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_RE.test(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= 254 && VALID_EMAIL_RE.test(trimmed);
}

/**
 * Deterministic document ID for /accessGrants/{grantId}.
 * Mirrors Firestore Security Rules: email.lower().replace('[^a-z0-9]', '_')
 */
export function emailToGrantId(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

export function isBootstrappedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return normalizeEmail(email) === BOOTSTRAPPED_ADMIN_EMAIL;
}

export function isLvlPlan(plan: Pick<PropPlan, 'firm'>): boolean {
  const normalized = (plan.firm || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  return /\blvl\b/i.test(normalized);
}

/**
 * Access-aware plan filtering:
 * - 'geral' (including signed-out visitors) ALWAYS sees ONLY LVL plans.
 * - While onlyLvlActive is true ("por hora deixe apenas a LVL"), all roles see ONLY LVL plans.
 * - When admin disables onlyLvlActive, 'admin' and 'especial' see all plans while 'geral' remains LVL-only.
 */
export function filterPlansForAccess(
  plans: PropPlan[],
  role: UserRole,
  onlyLvlActive: boolean,
): PropPlan[] {
  if (role === 'geral' || onlyLvlActive) {
    return plans.filter(isLvlPlan);
  }
  return plans;
}

export function getAllowedTabsForRole(role: UserRole): TabKey[] {
  if (role === 'admin') {
    return ['comparador', 'mesas', 'gestao', 'regulamentos', 'catalogo', 'usuarios'];
  }
  if (role === 'especial') {
    return ['comparador', 'mesas', 'gestao', 'regulamentos', 'catalogo'];
  }
  return ['gestao'];
}

export function getDefaultTabForRole(role: UserRole): TabKey {
  return role === 'geral' ? 'gestao' : 'comparador';
}

export function canAccessTab(role: UserRole, tab: TabKey): boolean {
  return getAllowedTabsForRole(role).includes(tab);
}

export function canImportPlans(role: UserRole): boolean {
  return role === 'admin' || role === 'especial';
}

export function canManageUsers(role: UserRole): boolean {
  return role === 'admin';
}

export function getRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'Administrador';
  if (role === 'especial') return 'Perfil específico';
  return 'Perfil geral';
}

export function getRoleDescription(role: UserRole): string {
  if (role === 'admin') {
    return 'Acesso total: Comparador, Comparar Mesas, Gestão Sadia, Regulamentos, Catálogo e Gestão de Usuários.';
  }
  if (role === 'especial') {
    return 'Acesso ao Comparador, Comparar Mesas, Gestão Sadia, Regulamentos e Catálogo.';
  }
  return 'Acesso exclusivo à Gestão Sadia com apenas os planos da mesa LVL.';
}

export function resolveInitialRole(
  email: string | null | undefined,
  grantRole: UserRole | null | undefined,
): UserRole {
  if (isBootstrappedAdminEmail(email)) return 'admin';
  if (isValidRole(grantRole)) return grantRole;
  return 'geral';
}

export function sanitizeDisplayName(name: string | null | undefined, fallbackEmail?: string): string {
  const raw = (name ?? '').trim();
  if (raw.length > 0) return raw.slice(0, 120);
  if (fallbackEmail) {
    const prefix = fallbackEmail.split('@')[0] ?? '';
    return prefix.trim().slice(0, 120);
  }
  return '';
}

export function sanitizeGrantNote(note: string | null | undefined): string {
  return (note ?? '').trim().slice(0, 200);
}

export interface AccessGrantValidationResult {
  ok: boolean;
  error?: string;
  normalizedEmail?: string;
  grantId?: string;
  note?: string;
}

export function validateAccessGrantInput(
  email: string,
  role: UserRole,
  note?: string,
): AccessGrantValidationResult {
  const normalizedEmail = normalizeEmail(email);
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, error: 'Informe um e-mail válido.' };
  }
  if (!isValidRole(role)) {
    return { ok: false, error: 'Selecione um perfil válido.' };
  }
  const grantId = emailToGrantId(normalizedEmail);
  if (!isValidId(grantId) || grantId.length < 3) {
    return { ok: false, error: 'E-mail inválido ou muito longo para pré-autorização.' };
  }
  const cleanNote = sanitizeGrantNote(note);
  return {
    ok: true,
    normalizedEmail,
    grantId,
    note: cleanNote,
  };
}
