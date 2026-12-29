import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PropPlan, TraderProfile } from '../src/types';
import {
  DEFAULT_TRADER_PROFILE,
  buildDynamicContractOptions,
  buildDynamicOpsOptions,
  buildOperationalManagementPlan,
  buildProjectionCurve,
  buildScenarioMatrix,
  buildSetupForConfig,
  computeApprovalBusinessDays,
  computeExactDailyTargets,
  computeIdealContractRangeForTarget,
  computeTargetBusinessDaysWithBuffer,
  computeWorkspaceEvaluation,
  detectProfileIncoherence,
  evaluatePlan,
  findRecommendedHealthySetup,
  sanitizeTraderProfile,
  selectIdealAndClosestByFee,
} from './calc';

function makePlan(overrides: Partial<PropPlan> = {}): PropPlan {
  return {
    id: 'lvl-growth-60d',
    firm: 'LVL Trading',
    name: 'Growth (60d)',
    category: '60 dias',
    asset: 'WDO',
    fee: 499,
    feeFull: 999,
    target: 5000,
    drawdown: 5000,
    ddType: 'Estático',
    dailyStop: 2000,
    maxContracts: 50,
    minDays: 5,
    maxDays: 60,
    payoutPct: 90,
    reviewedAt: '2026-12-29',
    ...overrides,
  };
}

describe('Motor de cálculo backend (server/calc.ts)', () => {
  it('reserva exatamente 10% de dias úteis antes do prazo estipulado', () => {
    const r20 = computeTargetBusinessDaysWithBuffer(20, 10);
    assert.equal(r20.totalBusinessDays, 20);
    assert.equal(r20.targetBusinessDays, 18);
    assert.equal(r20.bufferDays, 2);

    const r41 = computeTargetBusinessDaysWithBuffer(41, 10);
    assert.equal(r41.targetBusinessDays, 36);
    assert.equal(r41.bufferDays, 5);

    const r1 = computeTargetBusinessDaysWithBuffer(1, 10);
    assert.equal(r1.targetBusinessDays, 1);
  });

  it('calcula meta e stop diários exatos que fecham a meta do plano no prazo líquido', () => {
    const exact = computeExactDailyTargets(5000, 36, 0, 70, 1);
    assert.equal(exact.isViable, true);
    assert.ok(Math.abs(exact.checkTotal - 5000) < 0.01);
    assert.ok(Math.abs(exact.dailyTarget - exact.dailyStop) < 0.01);
  });

  it('marca expectativa matemática negativa quando acerto/payoff ficam abaixo do breakeven', () => {
    const bad = computeExactDailyTargets(5000, 30, 0, 40, 1);
    assert.equal(bad.isViable, false);
    assert.equal(bad.dailyTarget, 0);
  });

  it('dimensiona 1 contrato para cada R$ 800 a R$ 1.000 de meta geral do plano', () => {
    assert.deepEqual(computeIdealContractRangeForTarget(1000, 15), { minContracts: 1, maxContracts: 1 });
    assert.deepEqual(computeIdealContractRangeForTarget(2000, 25), { minContracts: 2, maxContracts: 2 });
    assert.deepEqual(computeIdealContractRangeForTarget(5000, 50), { minContracts: 5, maxContracts: 6 });
    assert.deepEqual(computeIdealContractRangeForTarget(10000, 100), { minContracts: 10, maxContracts: 12 });
    assert.deepEqual(computeIdealContractRangeForTarget(20000, 15), { minContracts: 15, maxContracts: 15 });
  });

  it('escolhe ops/dia cujo stop por operação (sem parcial) fica entre 2,5 e 4,0 pts no WDO', () => {
    const plan = makePlan({ target: 5000, drawdown: 5000, maxContracts: 50 });
    const exact = computeExactDailyTargets(plan.target, 36, 0, 70, 1);
    const setup = findRecommendedHealthySetup(
      plan,
      exact.dailyTarget,
      exact.dailyStop,
      exact.effectiveDays,
      'WDO',
      10,
      2.5,
    );

    assert.ok(setup.contracts >= 5 && setup.contracts <= 6, `contratos=${setup.contracts}`);
    assert.ok(
      setup.ptsPerOpStop >= 2.5 - 1e-6 && setup.ptsPerOpStop <= 4.0 + 1e-6,
      `ptsPerOpStop=${setup.ptsPerOpStop}`,
    );
  });

  it('gera botões dinâmicos coerentes de contratos e operações ao redor do ideal', () => {
    const ctLow = buildDynamicContractOptions(2, 15);
    assert.deepEqual(ctLow.map((o) => o.contracts), [1, 2, 3, 4]);
    assert.equal(ctLow.find((o) => o.isIdeal)?.contracts, 2);

    const ctHigh = buildDynamicContractOptions(25, 100);
    assert.deepEqual(ctHigh.map((o) => o.contracts), [20, 25, 30]);
    assert.equal(ctHigh.find((o) => o.isIdeal)?.contracts, 25);

    const opsOpts = buildDynamicOpsOptions(3);
    assert.deepEqual(opsOpts.map((o) => o.ops), [2, 3, 4]);
    assert.equal(opsOpts.find((o) => o.isIdeal)?.ops, 3);
  });

  it('conta dias úteis B3 descontando fins de semana e feriados nacionais', () => {
    const cal = computeApprovalBusinessDays('2026-04-01', 30);
    assert.equal(cal.calendarDays, 30);
    assert.ok(cal.holidays.some((h) => h.iso === '2026-04-21'));
    assert.equal(cal.businessDays, cal.weekdaysTotal - cal.holidays.length);
  });

  it('calcula plano operacional com e sem parcial preservando custos B3', () => {
    const profile: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-05-04',
      approvalDays: 60,
      partialEnabled: true,
      partialPct: 50,
    };
    const metrics = evaluatePlan(makePlan(), profile, '2026-05-04');
    const mgmt = buildOperationalManagementPlan(metrics, profile);

    assert.ok(mgmt.dailyGainNet > 0);
    assert.ok(mgmt.dailyGainGross > mgmt.dailyGainNet);
    assert.ok(mgmt.dailyLossGross < mgmt.dailyLossNet);
    assert.equal(mgmt.withPartial.available, true);
    assert.ok(mgmt.withPartial.partialPlan.partialContracts >= 1);
    assert.ok(mgmt.withPartial.partialPlan.runnerContracts >= 1);

    const matrix = buildScenarioMatrix(metrics);
    assert.ok(matrix.length >= 3);
    const curve = buildProjectionCurve(metrics, profile);
    assert.equal(curve.length, metrics.effectiveDays + 1);
    assert.ok(Math.abs(curve[curve.length - 1].base - metrics.plan.target) < 0.05);
  });

  it('detecta incoerência entre contratos desejados e meta mensal', () => {
    const tooMany = detectProfileIncoherence({
      ...DEFAULT_TRADER_PROFILE,
      desiredContracts: 10,
      monthlyIncomeGoal: 2000,
    });
    assert.equal(tooMany?.kind, 'too_many_contracts');

    const tooHigh = detectProfileIncoherence({
      ...DEFAULT_TRADER_PROFILE,
      desiredContracts: 1,
      monthlyIncomeGoal: 10000,
    });
    assert.equal(tooHigh?.kind, 'income_too_high');
  });

  it('seleciona 1 plano ideal na faixa + 2 mais próximos por taxa', () => {
    const plans = [
      makePlan({ id: 'p1', name: 'Start', target: 1500, drawdown: 1500, fee: 200, maxContracts: 15 }),
      makePlan({ id: 'p2', name: 'Growth', target: 3000, drawdown: 3000, fee: 450, maxContracts: 30 }),
      makePlan({ id: 'p3', name: 'Apex', target: 5000, drawdown: 5000, fee: 480, maxContracts: 50 }),
      makePlan({ id: 'p4', name: 'Titan', target: 10000, drawdown: 10000, fee: 1200, maxContracts: 100 }),
    ];
    const metrics = plans.map((p) => evaluatePlan(p, DEFAULT_TRADER_PROFILE, '2026-12-29'));
    const picked = selectIdealAndClosestByFee(metrics, { minDrawdown: 2000, maxDrawdown: 6000 }, 2);
    assert.ok(picked.ideal);
    assert.equal(picked.idealIsInRange, true);
    assert.equal(picked.closestByFee.length, 2);
    assert.equal(picked.combined.length, 3);
  });

  it('sanitiza limites extremos no perfil e executa computeWorkspaceEvaluation completo', () => {
    const sanitized = sanitizeTraderProfile({
      winRatePct: 999,
      payoff: -5,
      approvalDays: 5000,
      preferredContracts: 99999,
      asset: 'INVALID' as TraderProfile['asset'],
    });
    assert.equal(sanitized.winRatePct, 99);
    assert.equal(sanitized.payoff, 0.1);
    assert.equal(sanitized.approvalDays, 365);
    assert.equal(sanitized.preferredContracts, 1000);
    assert.equal(sanitized.asset, 'WDO');

    const res = computeWorkspaceEvaluation(
      [makePlan({ id: 'a' }), makePlan({ id: 'b', target: 10000, drawdown: 10000, fee: 999 })],
      { startDate: '2026-12-29', approvalDays: 60 },
      'b',
      '2026-12-29',
    );
    assert.equal(res.metricsList.length, 2);
    assert.equal(res.selectedPlanId, 'b');
    assert.equal(res.selectedRiskDetail?.planId, 'b');
    assert.ok((res.selectedRiskDetail?.contractOptions.length ?? 0) >= 3);
    assert.ok((res.selectedRiskDetail?.opsOptions.length ?? 0) >= 3);
  });

  it('garante que buildSetupForConfig respeita teto de contratos do plano', () => {
    const plan = makePlan({ maxContracts: 6 });
    const setup = buildSetupForConfig(plan, 20, 2, 200, 200, 30, 'WDO', 10, 2.5);
    assert.equal(setup.contracts, 6);
  });
});
