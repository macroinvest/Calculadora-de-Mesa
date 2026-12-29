import test from 'node:test';
import assert from 'node:assert/strict';
import type { PropPlan } from '../types';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  canAccessTab,
  canImportPlans,
  canManageUsers,
  emailToGrantId,
  filterPlansForAccess,
  getAllowedTabsForRole,
  getDefaultTabForRole,
  isBootstrappedAdminEmail,
  isLvlPlan,
  resolveInitialRole,
  validateAccessGrantInput,
} from './access';

function makePlan(id: string, firm: string, name: string): PropPlan {
  return {
    id,
    firm,
    name,
    asset: 'WDO',
    fee: 500,
    target: 3000,
    drawdown: 3000,
    ddType: 'EOD (Fim do Dia)',
    maxContracts: 5,
    payoutPct: 80,
    reviewedAt: '2026-12-28',
  };
}

const SAMPLE_PLANS: PropPlan[] = [
  makePlan('lvl-start', 'LVL Trading', 'Start'),
  makePlan('lvl-growth', 'LVL Trading', 'Growth'),
  makePlan('mide-black', 'Mide', 'Black 5'),
  makePlan('euro-master', 'Euroinvest', 'Master'),
];

test('isLvlPlan matches LVL firms regardless of casing or extra words', () => {
  assert.equal(isLvlPlan({ firm: 'LVL Trading' }), true);
  assert.equal(isLvlPlan({ firm: 'lvl' }), true);
  assert.equal(isLvlPlan({ firm: 'Mide' }), false);
  assert.equal(isLvlPlan({ firm: 'Euroinvest' }), false);
});

test('filterPlansForAccess restricts geral to LVL even when onlyLvlActive is false', () => {
  const geralWithFlagOn = filterPlansForAccess(SAMPLE_PLANS, 'geral', true);
  const geralWithFlagOff = filterPlansForAccess(SAMPLE_PLANS, 'geral', false);
  assert.deepEqual(
    geralWithFlagOn.map((p) => p.id),
    ['lvl-start', 'lvl-growth'],
  );
  assert.deepEqual(
    geralWithFlagOff.map((p) => p.id),
    ['lvl-start', 'lvl-growth'],
  );
});

test('filterPlansForAccess restricts admin and especial to LVL when onlyLvlActive is true, and opens all when false', () => {
  assert.deepEqual(
    filterPlansForAccess(SAMPLE_PLANS, 'admin', true).map((p) => p.id),
    ['lvl-start', 'lvl-growth'],
  );
  assert.deepEqual(
    filterPlansForAccess(SAMPLE_PLANS, 'especial', true).map((p) => p.id),
    ['lvl-start', 'lvl-growth'],
  );
  assert.equal(filterPlansForAccess(SAMPLE_PLANS, 'admin', false).length, 4);
  assert.equal(filterPlansForAccess(SAMPLE_PLANS, 'especial', false).length, 4);
});

test('role permissions restrict comparador, regulamentos, catalogo, and usuarios appropriately', () => {
  assert.deepEqual(getAllowedTabsForRole('geral'), ['gestao']);
  assert.deepEqual(getAllowedTabsForRole('especial'), [
    'comparador',
    'gestao',
    'mesas',
    'regulamentos',
    'catalogo',
  ]);
  assert.deepEqual(getAllowedTabsForRole('admin'), [
    'comparador',
    'gestao',
    'mesas',
    'regulamentos',
    'catalogo',
    'usuarios',
  ]);

  assert.equal(canAccessTab('geral', 'gestao'), true);
  assert.equal(canAccessTab('geral', 'comparador'), false);
  assert.equal(canAccessTab('geral', 'mesas'), false);
  assert.equal(canAccessTab('geral', 'regulamentos'), false);
  assert.equal(canAccessTab('geral', 'catalogo'), false);
  assert.equal(canAccessTab('geral', 'usuarios'), false);

  assert.equal(canAccessTab('especial', 'comparador'), true);
  assert.equal(canAccessTab('especial', 'mesas'), true);
  assert.equal(canAccessTab('especial', 'regulamentos'), true);
  assert.equal(canAccessTab('especial', 'catalogo'), true);
  assert.equal(canAccessTab('especial', 'usuarios'), false);

  assert.equal(canAccessTab('admin', 'mesas'), true);
  assert.equal(canAccessTab('admin', 'usuarios'), true);

  assert.equal(canImportPlans('geral'), false);
  assert.equal(canImportPlans('especial'), true);
  assert.equal(canImportPlans('admin'), true);

  assert.equal(canManageUsers('geral'), false);
  assert.equal(canManageUsers('especial'), false);
  assert.equal(canManageUsers('admin'), true);

  assert.equal(getDefaultTabForRole('geral'), 'gestao');
  assert.equal(getDefaultTabForRole('especial'), 'comparador');
  assert.equal(getDefaultTabForRole('admin'), 'comparador');
});

test('emailToGrantId produces deterministic Firestore-safe IDs matching rules regex', () => {
  assert.equal(
    emailToGrantId('Contato@RenatoNogueira.mus.br'),
    'contato_renatonogueira_mus_br',
  );
  assert.equal(emailToGrantId('trader+vip@gmail.com'), 'trader_vip_gmail_com');
});

test('bootstrapped admin and initial role resolution work deterministically', () => {
  assert.equal(isBootstrappedAdminEmail(BOOTSTRAPPED_ADMIN_EMAIL.toUpperCase()), true);
  assert.equal(isBootstrappedAdminEmail('other@example.com'), false);

  assert.equal(resolveInitialRole(BOOTSTRAPPED_ADMIN_EMAIL, null), 'admin');
  assert.equal(resolveInitialRole(BOOTSTRAPPED_ADMIN_EMAIL, 'geral'), 'admin');
  assert.equal(resolveInitialRole('trader@example.com', 'especial'), 'especial');
  assert.equal(resolveInitialRole('trader@example.com', null), 'geral');
});

test('validateAccessGrantInput rejects invalid email and oversized grantId', () => {
  assert.equal(validateAccessGrantInput('not-an-email', 'especial').ok, false);
  assert.equal(validateAccessGrantInput(`${'a'.repeat(125)}@b.com`, 'especial').ok, false);

  const valid = validateAccessGrantInput('  Trader@Empresa.COM ', 'especial', '  VIP  ');
  assert.equal(valid.ok, true);
  assert.equal(valid.normalizedEmail, 'trader@empresa.com');
  assert.equal(valid.grantId, 'trader_empresa_com');
  assert.equal(valid.note, 'VIP');
});
