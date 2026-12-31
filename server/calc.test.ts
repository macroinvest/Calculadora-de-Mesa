import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PropPlan, TraderProfile } from '../src/types';
import {
  DEFAULT_FALLBACK_PLAN_ID,
  DEFAULT_TRADER_PROFILE,
  buildDynamicContractOptions,
  buildDynamicOpsOptions,
  buildOperationalManagementPlan,
  buildPlanHealthChecklist,
  buildProjectionCurve,
  buildScenarioAlerts,
  buildScenarioMatrix,
  buildSetupForConfig,
  computeApprovalBusinessDays,
  computeSingleStopBreachScenario,
  computeExactDailyTargets,
  computeIdealContractRangeForTarget,
  computeRecommendedLeverageRange,
  computeTargetBusinessDaysWithBuffer,
  computeWorkspaceEvaluation,
  detectProfileIncoherence,
  evaluatePlan,
  findRecommendedHealthySetup,
  hasCompletedMesaIdeal,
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

  it('dimensiona contratos entre 9% e 11% da (meta ÷ 100) arredondando <= 0,5 para baixo e > 0,5 para cima', () => {
    assert.deepEqual(computeIdealContractRangeForTarget(500, 10), { minContracts: 1, maxContracts: 1 });
    assert.deepEqual(computeIdealContractRangeForTarget(1000, 15), { minContracts: 1, maxContracts: 1 });
    assert.deepEqual(computeIdealContractRangeForTarget(1500, 10), { minContracts: 1, maxContracts: 2 });
    assert.deepEqual(computeIdealContractRangeForTarget(2000, 25), { minContracts: 2, maxContracts: 2 });
    assert.deepEqual(computeIdealContractRangeForTarget(3400, 30), { minContracts: 3, maxContracts: 4 });
    // R$ 5.000: 9% -> 4,50 (arredonda p/ 4) e 11% -> 5,50 (arredonda p/ 5)
    assert.deepEqual(computeIdealContractRangeForTarget(5000, 50), { minContracts: 4, maxContracts: 5 });
    // R$ 7.500: 9% -> 6,75 (7) e 11% -> 8,25 (8)
    assert.deepEqual(computeIdealContractRangeForTarget(7500, 50), { minContracts: 7, maxContracts: 8 });
    assert.deepEqual(computeIdealContractRangeForTarget(10000, 100), { minContracts: 9, maxContracts: 11 });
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

    assert.ok(setup.contracts >= 4 && setup.contracts <= 5, `contratos=${setup.contracts}`);
    assert.ok(
      setup.ptsPerOpStop >= 2.5 - 1e-6 && setup.ptsPerOpStop <= 4.0 + 1e-6,
      `ptsPerOpStop=${setup.ptsPerOpStop}`,
    );
    assert.ok(setup.opsPerDay >= 2 && setup.opsPerDay <= 4, `opsPerDay=${setup.opsPerDay}`);
    assert.equal(setup.healthLabel, 'Sadio');
  });

  it('marca 1 op/d e 5–6 op/d como Atenção e acima de 6 op/d como Pesado', () => {
    const plan = makePlan({ target: 5000, drawdown: 5000, maxContracts: 50 });
    const exact = computeExactDailyTargets(plan.target, 36, 0, 70, 1);

    const singleOp = buildSetupForConfig(plan, 7, 1, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);
    const twoOps = buildSetupForConfig(plan, 5, 2, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);
    const sixOps = buildSetupForConfig(plan, 2, 6, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);
    const sevenOps = buildSetupForConfig(plan, 2, 7, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);

    assert.equal(singleOp.healthLabel, 'Atenção');
    assert.equal(twoOps.healthLabel, 'Sadio');
    assert.equal(sixOps.healthLabel, 'Atenção');
    assert.equal(sevenOps.healthLabel, 'Pesado');
  });

  it('marca stop menor ou igual a 2,0 pts no WDO (ou 100 pts no WIN) como Pesado', () => {
    const plan = makePlan({ target: 5000, drawdown: 5000, maxContracts: 50 });
    const exact = computeExactDailyTargets(plan.target, 36, 0, 70, 1);

    // 5 ct, 3 op/d -> stop = (347,22 - 37,50) / 150 = 2,06 pts (Atenção)
    const borderlineAttention = buildSetupForConfig(plan, 5, 3, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);
    assert.equal(borderlineAttention.healthLabel, 'Atenção');

    // 6 ct, 3 op/d -> stop = (347,22 - 45,00) / 180 = 1,68 pts (Pesado)
    const tooShortWdo = buildSetupForConfig(plan, 6, 3, exact.dailyTarget, exact.dailyStop, exact.effectiveDays, 'WDO', 10, 2.5);
    assert.equal(tooShortWdo.healthLabel, 'Pesado');

    // Stop exatamente em 2,00 pts no WDO -> Pesado
    const exactTwoPts = buildSetupForConfig(plan, 5, 2, 200, 225, exact.effectiveDays, 'WDO', 10, 2.5);
    assert.ok(Math.abs(exactTwoPts.ptsPerOpStop - 2.0) < 1e-6);
    assert.equal(exactTwoPts.healthLabel, 'Pesado');

    // Stop <= 100 pts no WIN -> Pesado (10 ct * R$0,20 * 2 op = R$4/pt total -> gross 400 / 4 = 100 pts)
    const exactHundredWin = buildSetupForConfig(plan, 10, 2, 400, 420, exact.effectiveDays, 'WIN', 0.2, 1.0);
    assert.ok(Math.abs(exactHundredWin.ptsPerOpStop - 100) < 1e-6);
    assert.equal(exactHundredWin.healthLabel, 'Pesado');
    assert.equal(exactHundredWin.scenarioLabel, 'Pesado');
    assert.match(exactHundredWin.scenarioReason, /Stop curto/i);
  });

  it('monta cenários por volume diário (1 a 6 op/d + extremos) e diferencia Sadio, Atenção e Pesado com motivo', () => {
    const growth30 = makePlan({
      id: 'lvl-growth-30-test',
      name: 'Growth (30 dias)',
      target: 3400,
      drawdown: 3840,
      maxContracts: 30,
      maxDays: 30,
    });
    const profile30: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-05-04',
      approvalDays: 30,
    };
    const m30 = evaluatePlan(growth30, profile30, '2026-05-04');
    const scenarios30 = buildScenarioMatrix(m30);

    // Must be ordered from fewest contracts to firm limit
    for (let i = 1; i < scenarios30.length; i += 1) {
      assert.ok(scenarios30[i].contracts >= scenarios30[i - 1].contracts);
    }

    const idealRow = scenarios30.find(
      (s) => s.contracts === m30.setup.contracts && s.opsPerDay === m30.setup.opsPerDay,
    );
    assert.ok(idealRow, 'cenário ideal deve existir');
    assert.equal(idealRow.scenarioLabel, 'Sadio');
    assert.match(idealRow.scenarioReason, /Equilibrado/i);

    const limitRow = scenarios30.find((s) => s.contracts === 30);
    assert.ok(limitRow, 'cenário limite da mesa deve existir');
    assert.equal(limitRow.scenarioLabel, 'Pesado');
    assert.match(limitRow.scenarioReason, /Stop curto|Taxas/i);

    // Ideal no Growth (30d) escolhe combinação com alvo <= 4 pts e pts/dia <= 15 pts (100% Sadio)
    assert.ok(idealRow.ptsPerOpTarget <= 4.0 + 1e-6, `ideal target=${idealRow.ptsPerOpTarget}`);
    assert.ok(idealRow.ptsPerDayTarget <= 15.0 + 1e-6, `ideal ptsDay=${idealRow.ptsPerDayTarget}`);

    // 4 ct · 3 op/d em 18d úteis tem alvo 4,2 pts (> 4 e < 6) -> Atenção por já pagar o payoff
    const fourCtThreeOps = buildSetupForConfig(
      growth30,
      4,
      3,
      472.22,
      472.22,
      18,
      'WDO',
      10,
      2.5,
      false,
    );
    assert.ok(fourCtThreeOps.ptsPerOpTarget > 4.0 && fourCtThreeOps.ptsPerOpTarget < 6.0);
    assert.equal(fourCtThreeOps.scenarioLabel, 'Atenção');
    assert.match(fourCtThreeOps.scenarioReason, /Alvo > 4 pts/);

    // 2 ct · 3 op/d tem alvo ~8,1 pts (>= 6 sem parcial) e > 20 pts/dia -> Pesado (nunca "Stop muito largo")
    const twoCtThreeOps = buildSetupForConfig(
      growth30,
      2,
      3,
      m30.exactDailyTarget,
      m30.exactDailyStop,
      m30.effectiveDays,
      m30.effectiveAsset,
      m30.pointValue,
      m30.costPerContractRt,
      false,
    );
    assert.equal(twoCtThreeOps.scenarioLabel, 'Pesado');
    assert.match(twoCtThreeOps.scenarioReason, /Alvo ≥ 6 pts s\/ parcial/);
    assert.match(twoCtThreeOps.scenarioReason, /Pts\/dia > 20 pts/);
    assert.doesNotMatch(twoCtThreeOps.scenarioReason, /Stop muito largo/i);

    // Alvo >= 6 pts SEM parcial é Pesado, mas COM parcial (>= 2 ct) cai para Atenção quando Pts/dia <= 15
    const longTargetPlan = makePlan({ target: 3000, drawdown: 5000, maxContracts: 30 });
    const sixPtsNoPartial = buildSetupForConfig(longTargetPlan, 2, 2, 240, 200, 30, 'WDO', 10, 2.5, false);
    assert.ok(sixPtsNoPartial.ptsPerOpTarget >= 6.0, `target=${sixPtsNoPartial.ptsPerOpTarget}`);
    assert.ok(sixPtsNoPartial.ptsPerDayTarget <= 15.0, `ptsDay=${sixPtsNoPartial.ptsPerDayTarget}`);
    assert.equal(sixPtsNoPartial.scenarioLabel, 'Pesado');
    assert.match(sixPtsNoPartial.scenarioReason, /Alvo ≥ 6 pts s\/ parcial/);

    const sixPtsWithPartial = buildSetupForConfig(longTargetPlan, 2, 2, 240, 200, 30, 'WDO', 10, 2.5, true);
    assert.equal(sixPtsWithPartial.scenarioLabel, 'Atenção');
    assert.match(sixPtsWithPartial.scenarioReason, /Alvo ≥ 6 pts \(exige parcial\)/);

    const plus50Setup = buildSetupForConfig(
      growth30,
      6,
      2,
      m30.exactDailyTarget,
      m30.exactDailyStop,
      m30.effectiveDays,
      m30.effectiveAsset,
      m30.pointValue,
      m30.costPerContractRt,
    );
    assert.equal(plus50Setup.scenarioLabel, 'Atenção');
    assert.match(plus50Setup.scenarioReason, /\+50% acima do ideal/);

    const fiveOpsSetup = buildSetupForConfig(
      growth30,
      3,
      5,
      m30.exactDailyTarget,
      m30.exactDailyStop,
      m30.effectiveDays,
      m30.effectiveAsset,
      m30.pointValue,
      m30.costPerContractRt,
    );
    assert.equal(fiveOpsSetup.scenarioLabel, 'Atenção');
    assert.match(fiveOpsSetup.scenarioReason, /5 op\/d/);

    // Stop de 8 a 10 pts no WDO com alvo <= 4 pts e meta diária <= 15 pts/dia NÃO é penalizado como "Stop largo"
    const wideStopOk = buildSetupForConfig(
      makePlan({ target: 3000, drawdown: 5000, maxContracts: 30 }),
      2,
      2,
      140,
      360,
      30,
      'WDO',
      10,
      2.5,
    );
    assert.ok(wideStopOk.ptsPerOpStop >= 8 && wideStopOk.ptsPerOpStop <= 10, `stop=${wideStopOk.ptsPerOpStop}`);
    assert.ok(wideStopOk.ptsPerOpTarget <= 4.0, `target=${wideStopOk.ptsPerOpTarget}`);
    assert.ok(wideStopOk.ptsPerDayTarget <= 15, `ptsDay=${wideStopOk.ptsPerDayTarget}`);
    assert.equal(wideStopOk.scenarioLabel, 'Sadio');
    assert.doesNotMatch(wideStopOk.scenarioReason, /Stop/i);

    const apex60 = makePlan({
      id: 'lvl-apex-60-test',
      name: 'Apex (60 dias)',
      target: 6550,
      drawdown: 7500,
      maxContracts: 50,
      maxDays: 60,
    });
    const profile60: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-05-04',
      approvalDays: 60,
    };
    const m60 = evaluatePlan(apex60, profile60, '2026-05-04');
    const scenarios60 = buildScenarioMatrix(m60);
    const hasSingleOp = scenarios60.some((s) => s.opsPerDay === 1 && s.scenarioLabel === 'Atenção');
    const hasSadio = scenarios60.some((s) => s.scenarioLabel === 'Sadio');
    assert.equal(hasSingleOp, true);
    assert.equal(hasSadio, true);
  });

  it('calcula cenário de quebra total da mesa com mão máxima do plano em 1 op/d (WDO e WIN)', () => {
    const growth30 = makePlan({
      id: 'lvl-growth-30-breach',
      name: 'Growth (30 dias)',
      target: 3400,
      drawdown: 3840,
      maxContracts: 30,
      maxDays: 30,
    });
    const mWdo = evaluatePlan(growth30, { ...DEFAULT_TRADER_PROFILE, asset: 'WDO', costPerContractWdo: 2.5 }, '2026-05-04');
    const bWdo = computeSingleStopBreachScenario(mWdo);
    assert.ok(bWdo);
    assert.equal(bWdo.contracts, 30);
    assert.equal(bWdo.opsPerDay, 1);
    assert.equal(bWdo.costOneOp, 75);
    assert.ok(Math.abs(bWdo.stopPtsNoFees - 12.8) < 1e-6);
    assert.ok(Math.abs(bWdo.stopPts - 12.55) < 1e-6);
    assert.ok(Math.abs(bWdo.totalLoss - 3840) < 1e-6);
    assert.ok(Math.abs(bWdo.ddPct - 100) < 1e-6);

    const mWin = evaluatePlan(growth30, { ...DEFAULT_TRADER_PROFILE, asset: 'WIN', costPerContractWin: 0.5 }, '2026-05-04');
    const bWin = computeSingleStopBreachScenario(mWin);
    assert.ok(bWin);
    assert.equal(bWin.contracts, 30);
    assert.equal(bWin.costOneOp, 15);
    assert.ok(Math.abs(bWin.stopPtsNoFees - 640) < 1e-6);
    assert.ok(Math.abs(bWin.stopPts - 637.5) < 1e-6);
    assert.ok(Math.abs(bWin.ddPct - 100) < 1e-6);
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

  it('usa custos de 1 contrato (sem forçar 2 ct da parcial) quando o trader escolhe 1 ct', () => {
    const profile: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-05-04',
      approvalDays: 30,
      preferredContracts: 1,
      preferredOpsPerDay: 3,
      partialEnabled: true,
      partialPct: 50,
    };
    const plan = makePlan({ target: 3400, drawdown: 3000, maxContracts: 30 });
    const metrics = evaluatePlan(plan, profile, '2026-05-04');
    const mgmt = buildOperationalManagementPlan(metrics, profile);

    const expectedDailyCost = 1 * 3 * profile.costPerContractWdo;
    assert.equal(mgmt.withPartial.available, false);
    assert.equal(mgmt.dailyCostRt, expectedDailyCost);
    assert.ok(Math.abs(mgmt.dailyGainGross - (mgmt.dailyGainNet + expectedDailyCost)) < 0.01);
    assert.ok(Math.abs(mgmt.dailyLossGross - (mgmt.dailyLossNet - expectedDailyCost)) < 0.01);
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

  it('calcula parcial sem duplicar taxas e mantendo 1ª saída sempre abaixo do alvo final', () => {
    const growth30 = makePlan({
      id: 'lvl-growth-30-partial',
      name: 'Growth (30 dias)',
      target: 3400,
      drawdown: 3840,
      maxContracts: 30,
      maxDays: 30,
    });
    const profileIdeal: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-12-31',
      approvalDays: 30,
      partialEnabled: true,
      partialPct: 50,
      partialTargetPts: null,
    };
    const mIdeal = evaluatePlan(growth30, profileIdeal, '2026-12-31');
    const mgmtIdeal = buildOperationalManagementPlan(mIdeal, profileIdeal);
    // Weighted avg win pts of partial must equal full-hand ptsPerOpTarget (no double-counted fees)
    assert.ok(
      Math.abs(mgmtIdeal.withPartial.partialPlan.weightedAvgWinPts - mgmtIdeal.noPartial.ptsPerOpTarget) < 1e-6,
      `weighted=${mgmtIdeal.withPartial.partialPlan.weightedAvgWinPts} vs full=${mgmtIdeal.noPartial.ptsPerOpTarget}`,
    );
    assert.ok(
      mgmtIdeal.withPartial.partialPlan.partialPts < mgmtIdeal.withPartial.partialPlan.runnerPtsNeeded,
      `partial=${mgmtIdeal.withPartial.partialPlan.partialPts} vs runner=${mgmtIdeal.withPartial.partialPlan.runnerPtsNeeded}`,
    );

    // Even when full-hand target is below default 3.0 pts (5 ct · 4 op/d -> 2.6 pts), auto partial stays < runner
    const profileTight: TraderProfile = {
      ...profileIdeal,
      preferredContracts: 5,
      preferredOpsPerDay: 4,
    };
    const mTight = evaluatePlan(growth30, profileTight, '2026-12-31');
    const mgmtTight = buildOperationalManagementPlan(mTight, profileTight);
    assert.ok(mgmtTight.noPartial.ptsPerOpTarget < 3.0);
    assert.ok(
      mgmtTight.withPartial.partialPlan.partialPts < mgmtTight.withPartial.partialPlan.runnerPtsNeeded,
      `tight partial=${mgmtTight.withPartial.partialPlan.partialPts} vs runner=${mgmtTight.withPartial.partialPlan.runnerPtsNeeded}`,
    );
    assert.ok(
      Math.abs(mgmtTight.withPartial.partialPlan.weightedAvgWinPts - mgmtTight.noPartial.ptsPerOpTarget) < 1e-6,
    );
  });

  it('mantém 100% OK no Checklist de saúde no cenário ideal e sinaliza Atenção/Pesado nos desvios', () => {
    const growth30 = makePlan({
      id: 'lvl-growth-30-checklist',
      name: 'Growth (30 dias)',
      target: 3400,
      drawdown: 3840,
      dailyStop: null,
      maxContracts: 30,
      maxDays: 30,
    });
    const baseProfile: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-12-31',
      approvalDays: 30,
    };

    // Ideal setup (4 ct · 4 op/d): every single checklist item must be 'ok'
    const mIdeal = evaluatePlan(growth30, baseProfile, '2026-12-31');
    const idealChecklist = buildPlanHealthChecklist(mIdeal, baseProfile);
    assert.equal(idealChecklist.length, 8);
    assert.equal(
      idealChecklist.every((item) => item.status === 'ok'),
      true,
      `itens não-OK no ideal: ${JSON.stringify(idealChecklist.filter((i) => i.status !== 'ok'))}`,
    );

    const statusById = (items: ReturnType<typeof buildPlanHealthChecklist>, id: string) =>
      items.find((i) => i.id === id)?.status;

    // 2 ct · 4 op/d -> target_and_daily_pts Pesado
    const mTwoCt = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 2, preferredOpsPerDay: 4 }, '2026-12-31');
    assert.equal(statusById(buildPlanHealthChecklist(mTwoCt, baseProfile), 'target_and_daily_pts'), 'heavy');

    // 3 ct · 5 op/d -> ops_per_day Atenção & target_and_daily_pts Atenção
    const mFiveOps = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 3, preferredOpsPerDay: 5 }, '2026-12-31');
    const fiveOpsList = buildPlanHealthChecklist(mFiveOps, baseProfile);
    assert.equal(statusById(fiveOpsList, 'ops_per_day'), 'attention');
    assert.equal(statusById(fiveOpsList, 'target_and_daily_pts'), 'attention');

    // 5 ct · 3 op/d (acima da faixa ideal 3–4 ct) -> Atenção em Cenários e no item contracts do Checklist
    const mAboveIdeal = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 5, preferredOpsPerDay: 3 }, '2026-12-31');
    assert.equal(mAboveIdeal.activeSetup.scenarioLabel, 'Atenção');
    assert.match(mAboveIdeal.activeSetup.scenarioReason, /Acima da faixa ideal/i);
    assert.equal(statusById(buildPlanHealthChecklist(mAboveIdeal, baseProfile), 'contracts'), 'attention');

    // 5 ct · 4 op/d -> contracts, stop_per_op & fees Atenção
    const mFiveCtFourOps = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 5, preferredOpsPerDay: 4 }, '2026-12-31');
    const fiveFourList = buildPlanHealthChecklist(mFiveCtFourOps, baseProfile);
    assert.equal(statusById(fiveFourList, 'contracts'), 'attention');
    assert.equal(statusById(fiveFourList, 'stop_per_op'), 'attention');
    assert.equal(statusById(fiveFourList, 'fees'), 'attention');

    // 8 ct · 2 op/d -> contracts Atenção (+100% acima do teto ideal de 4 ct)
    const mEightCt = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 8, preferredOpsPerDay: 2 }, '2026-12-31');
    assert.equal(statusById(buildPlanHealthChecklist(mEightCt, baseProfile), 'contracts'), 'attention');

    // 30 ct · 4 op/d -> contracts, stop_per_op & fees Pesado
    const mLimit = evaluatePlan(growth30, { ...baseProfile, preferredContracts: 30, preferredOpsPerDay: 4 }, '2026-12-31');
    const limitList = buildPlanHealthChecklist(mLimit, baseProfile);
    assert.equal(statusById(limitList, 'contracts'), 'heavy');
    assert.equal(statusById(limitList, 'stop_per_op'), 'heavy');
    assert.equal(statusById(limitList, 'fees'), 'heavy');

    // Trailing Intradiário -> firm_structure Pesado
    const trailingPlan = makePlan({ ...growth30, ddType: 'Trailing Intradiário' });
    const mTrailing = evaluatePlan(trailingPlan, baseProfile, '2026-12-31');
    assert.equal(statusById(buildPlanHealthChecklist(mTrailing, baseProfile), 'firm_structure'), 'heavy');

    // Shortened deadline pushing DD/day > 15% -> daily_risk Pesado
    const shortProfile: TraderProfile = { ...baseProfile, approvalDays: 15 };
    const mShort = evaluatePlan(growth30, shortProfile, '2026-12-31');
    assert.ok(mShort.activeSetup.ddRiskPctPerDay > 15);
    assert.equal(statusById(buildPlanHealthChecklist(mShort, shortProfile), 'daily_risk'), 'heavy');
  });

  it('buildScenarioAlerts e scenarios refletem partialEnabled e mesma régua do checklist', () => {
    const growth30 = makePlan({
      id: 'lvl-growth-30d',
      name: 'Growth (30d)',
      target: 3840,
      drawdown: 3840,
      maxContracts: 30,
      maxDays: 30,
    });
    const baseProfile: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      startDate: '2026-12-31',
      approvalDays: 30,
      partialEnabled: true,
    };

    // Ideal setup -> zero alerts
    const resIdeal = computeWorkspaceEvaluation([growth30], baseProfile, growth30.id, '2026-12-31');
    assert.ok(resIdeal.selectedRiskDetail);
    assert.equal(resIdeal.selectedRiskDetail.alerts.length, 0);

    // 5 ct · 3 op/d -> Atenção alert for above-ideal contracts
    const mAboveIdeal = evaluatePlan(
      growth30,
      { ...baseProfile, preferredContracts: 5, preferredOpsPerDay: 3 },
      '2026-12-31',
    );
    const aboveAlerts = buildScenarioAlerts(mAboveIdeal, baseProfile);
    assert.equal(aboveAlerts.length, 1);
    assert.equal(aboveAlerts[0].level, 'amber');
    assert.match(aboveAlerts[0].body, /faixa ideal/i);

    // Partial toggle propagates to selectedRiskDetail.scenarios
    const targetPlan = makePlan({
      id: 'long-target-plan',
      target: 3000,
      drawdown: 4000,
      maxContracts: 20,
      maxDays: 30,
    });
    const withPartial = computeWorkspaceEvaluation(
      [targetPlan],
      { ...baseProfile, partialEnabled: true },
      targetPlan.id,
      '2026-12-31',
    );
    const withoutPartial = computeWorkspaceEvaluation(
      [targetPlan],
      { ...baseProfile, partialEnabled: false },
      targetPlan.id,
      '2026-12-31',
    );
    const rowWith = withPartial.selectedRiskDetail?.scenarios.find((s) => s.ptsPerOpTarget >= 6 && s.contracts >= 2);
    const rowWithout = withoutPartial.selectedRiskDetail?.scenarios.find(
      (s) => rowWith && s.contracts === rowWith.contracts && s.opsPerDay === rowWith.opsPerDay,
    );
    if (rowWith && rowWithout) {
      assert.doesNotMatch(rowWith.scenarioReason, /s\/ parcial/i);
      assert.equal(rowWithout.scenarioLabel, 'Pesado');
    }
  });

  it('indica sempre LVL Trading Apex (60 dias) quando o usuário não passou pela etapa Mesa Ideal', () => {
    const startPlan = makePlan({
      id: 'lvl-start',
      firm: 'LVL Trading',
      name: 'Start',
      fee: 299,
      target: 1400,
      drawdown: 1800,
      maxContracts: 10,
      maxDays: 60,
    });
    const growthPlan = makePlan({
      id: 'lvl-growth-30d',
      firm: 'LVL Trading',
      name: 'Growth (30 dias)',
      fee: 385,
      target: 3840,
      drawdown: 3840,
      maxContracts: 30,
      maxDays: 30,
    });
    const apex60 = makePlan({
      id: DEFAULT_FALLBACK_PLAN_ID,
      firm: 'LVL Trading',
      name: 'Apex (60 dias)',
      category: '60 dias',
      fee: 585,
      target: 6550,
      drawdown: 7500,
      maxContracts: 50,
      maxDays: 60,
    });
    const catalog = [startPlan, growthPlan, apex60];

    // Sem passar por Mesa Ideal (mesmo alterando assertividade, payoff, prazo ou ativo em Gestão)
    assert.equal(hasCompletedMesaIdeal(DEFAULT_TRADER_PROFILE), false);
    const resDefault = computeWorkspaceEvaluation(
      catalog,
      { ...DEFAULT_TRADER_PROFILE, startDate: '2026-12-31' },
      null,
      '2026-12-31',
    );
    assert.equal(resDefault.recommendedPlanId, DEFAULT_FALLBACK_PLAN_ID);
    assert.equal(resDefault.selectedPlanId, DEFAULT_FALLBACK_PLAN_ID);
    assert.equal(resDefault.idealPlusClosest.ideal?.plan.id, DEFAULT_FALLBACK_PLAN_ID);
    assert.equal(
      resDefault.selectedRiskDetail?.checklist.every((item) => item.status === 'ok'),
      true,
    );

    const resTweakedGestao = computeWorkspaceEvaluation(
      catalog,
      {
        ...DEFAULT_TRADER_PROFILE,
        winRatePct: 60,
        payoff: 1.5,
        approvalDays: 45,
        preferredContracts: 5,
        preferredOpsPerDay: 3,
      },
      null,
      '2026-12-31',
    );
    assert.equal(resTweakedGestao.recommendedPlanId, DEFAULT_FALLBACK_PLAN_ID);
    assert.equal(resTweakedGestao.selectedPlanId, DEFAULT_FALLBACK_PLAN_ID);

    // Após passar por Mesa Ideal (flag completedMesaIdeal ou preenchimento de diagnóstico), usa faixa ideal
    const profileAfterWizard: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      completedMesaIdeal: true,
    };
    assert.equal(hasCompletedMesaIdeal(profileAfterWizard), true);
    const resAfterWizard = computeWorkspaceEvaluation(catalog, profileAfterWizard, null, '2026-12-31');
    assert.notEqual(resAfterWizard.recommendedPlanId, DEFAULT_FALLBACK_PLAN_ID);
    assert.ok(
      resAfterWizard.recommendedPlanId === 'lvl-start' ||
        resAfterWizard.recommendedPlanId === 'lvl-growth-30d',
    );

    // Preencher margem/capital em Mesa Ideal também ativa a recomendação personalizada
    const profileWithCapital: TraderProfile = {
      ...DEFAULT_TRADER_PROFILE,
      currentCapital: 600,
    };
    assert.equal(hasCompletedMesaIdeal(profileWithCapital), true);
    const resWithCapital = computeWorkspaceEvaluation(catalog, profileWithCapital, null, '2026-12-31');
    assert.equal(resWithCapital.recommendedPlanId, 'lvl-start');
  });

  it('limita a faixa ideal de alavancagem entre 2,5x e 3,5x o capital (e 1,5x–3,0x em estudo)', () => {
    const r3k = computeRecommendedLeverageRange({
      ...DEFAULT_TRADER_PROFILE,
      currentCapital: 3000,
      traderStage: 'consistente',
    });
    assert.equal(r3k.minDrawdown, 7500);
    assert.equal(r3k.idealDrawdown, 9000);
    assert.equal(r3k.maxDrawdown, 10500);
    assert.equal(r3k.multiplierLabel, '2,5× a 3,5× o seu capital');

    const r4k = computeRecommendedLeverageRange({
      ...DEFAULT_TRADER_PROFILE,
      currentCapital: 4000,
      traderStage: 'consistente',
    });
    assert.equal(r4k.minDrawdown, 10000);
    assert.equal(r4k.idealDrawdown, 12000);
    assert.equal(r4k.maxDrawdown, 14000);

    const r5kPro = computeRecommendedLeverageRange({
      ...DEFAULT_TRADER_PROFILE,
      currentCapital: 5000,
      traderStage: 'profissional',
    });
    assert.equal(r5kPro.minDrawdown, 12500);
    assert.equal(r5kPro.idealDrawdown, 15000);
    assert.equal(r5kPro.maxDrawdown, 17500);

    const r4kEstudo = computeRecommendedLeverageRange({
      ...DEFAULT_TRADER_PROFILE,
      currentCapital: 4000,
      traderStage: 'estudo',
    });
    assert.equal(r4kEstudo.minDrawdown, 6000);
    assert.equal(r4kEstudo.idealDrawdown, 10000);
    assert.equal(r4kEstudo.maxDrawdown, 12000);
    assert.equal(r4kEstudo.multiplierLabel, '1,5× a 3,0× o seu capital');
  });
});
