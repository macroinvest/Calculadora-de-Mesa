import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TRADER_PROFILE,
  buildDynamicContractOptions,
  buildDynamicOpsOptions,
  buildOperationalManagementPlan,
  computeApprovalBusinessDays,
  computeExactDailyTargets,
  computeIdealContractRangeForTarget,
  computeMinPayoffForWinRate,
  computePriceLevelLadder,
  computeRecommendedLeverageRange,
  computeSpreadsheetAudit,
  computeTargetBusinessDaysWithBuffer,
  detectProfileIncoherence,
  distributeContractsAcrossLots,
  evaluatePlan,
  findRecommendedHealthySetup,
  selectIdealAndClosestByFee,
} from './calc';
import { normalizeAsset } from './importParser';
import type { PropPlan } from '../types';

test('LVL Grow exact formula fixes omitted payoff bug (22d, 70%, 1.5:1)', () => {
  const exact = computeExactDailyTargets(1070, 22, 0, 70, 1.5);
  assert.equal(exact.isViable, true);
  assert.equal(exact.effectiveDays, 22);
  assert.ok(Math.abs(exact.daysGain - 15.4) < 1e-6);
  assert.ok(Math.abs(exact.daysLoss - 6.6) < 1e-6);
  assert.ok(Math.abs(exact.dailyTarget - 97.272727) < 0.01);
  assert.ok(Math.abs(exact.dailyStop - 64.848484) < 0.01);
  assert.ok(Math.abs(exact.checkTotal - 1070) < 0.01);
});

test('Spreadsheet audit matches LVL Grow original ~118.12 / ~78.74 -> ~1299.29 (+21.4%)', () => {
  const audit = computeSpreadsheetAudit(1070, 22, 0, 70, 1.5);
  assert.ok(Math.abs(audit.legacyDailyTarget - 118.12) < 0.02);
  assert.ok(Math.abs(audit.legacyDailyStop - 78.74) < 0.02);
  assert.ok(Math.abs(audit.legacyProjectedTotal - 1299.29) < 0.5);
  assert.ok(Math.abs(audit.legacyDiffPct - 21.43) < 0.1);
});

test('Holiday deduction reduces effective trading days correctly', () => {
  const exact = computeExactDailyTargets(1070, 22, 2, 70, 1.5);
  assert.equal(exact.effectiveDays, 20);
  assert.ok(exact.dailyTarget > 97.27);
  assert.ok(Math.abs(exact.checkTotal - 1070) < 0.01);
});

test('Negative expectancy setup is flagged as non-viable', () => {
  const exact = computeExactDailyTargets(1000, 22, 0, 35, 1.0);
  assert.equal(exact.isViable, false);
  assert.equal(exact.breakevenWinRatePct, 50);
});

test('Healthy setup uses 1 contract per R$ 800–1.000 target and ops/day targeting stop in 2.5–4.0 pts on WDO', () => {
  const plan: PropPlan = {
    id: 'lvl-start',
    firm: 'LVL Trading',
    name: 'Start',
    asset: 'WDO',
    fee: 330,
    target: 1050,
    drawdown: 1200,
    ddType: 'Estático',
    maxContracts: 10,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  // dailyStop = 63.64 -> ops=2 gives (63.64 - 4.4) / 20 = 2.962 pts (inside 2.5–4.0 pts)
  const setup = findRecommendedHealthySetup(plan, 95.45, 63.64, 22, 'WDO', 10, 2.2);
  assert.equal(setup.contracts, 1);
  assert.equal(setup.opsPerDay, 2);
  assert.ok(
    setup.ptsPerOpStop >= 2.5 && setup.ptsPerOpStop <= 4.0,
    `Expected stop in [2.5, 4.0] pts, got ${setup.ptsPerOpStop}`,
  );
  assert.equal(setup.healthLabel, 'Sadio');
  assert.ok(setup.folegoDays >= 18);
});

test('Trailing intraday drawdown reduces MesaLab score and triggers warning', () => {
  const basePlan: PropPlan = {
    id: 'p-static',
    firm: 'Mesa Teste',
    name: 'Plano A',
    asset: 'WDO',
    fee: 400,
    target: 2000,
    drawdown: 2500,
    ddType: 'Estático',
    maxContracts: 10,
    payoutPct: 90,
    reviewedAt: '2026-12-28',
  };
  const trailingPlan: PropPlan = { ...basePlan, id: 'p-trail', ddType: 'Trailing Intradiário' };

  const mStatic = evaluatePlan(basePlan, DEFAULT_TRADER_PROFILE, '2026-12-28');
  const mTrailing = evaluatePlan(trailingPlan, DEFAULT_TRADER_PROFILE, '2026-12-28');

  assert.ok(mStatic.mesaLabScore > mTrailing.mesaLabScore + 15);
  assert.equal(mTrailing.verdict, 'Arriscado');
});

test('Partial-exit plan splits contracts and computes runner target accurately for WDO', () => {
  const plan: PropPlan = {
    id: 'lvl-growth-test',
    firm: 'LVL Trading',
    name: 'Growth',
    asset: 'WDO',
    fee: 560,
    target: 3400,
    drawdown: 3840,
    ddType: 'Estático',
    maxContracts: 30,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  const profile = {
    ...DEFAULT_TRADER_PROFILE,
    preferredContracts: 4,
    preferredOpsPerDay: 1,
    partialEnabled: true,
    partialPct: 50,
    partialTargetPts: 3,
    moveStopToBreakeven: true,
  };
  const metrics = evaluatePlan(plan, profile, '2026-12-28');
  assert.equal(metrics.partialExit.available, true);
  assert.equal(metrics.partialExit.partialContracts, 2);
  assert.equal(metrics.partialExit.runnerContracts, 2);
  assert.ok(metrics.partialExit.partialCash > 0);
  // 2 * 3 * 10 = R$ 60 partial cash
  assert.equal(metrics.partialExit.partialCash, 60);
  assert.ok(metrics.partialExit.runnerPtsNeeded > metrics.partialExit.partialPts);
  assert.ok(metrics.partialExit.breakevenCash > 0);
});

test('Plan similarity filter classifies Ideal vs Acima/Abaixo do porte', () => {
  const smallPlan: PropPlan = {
    id: 'small',
    firm: 'LVL Trading',
    name: 'Start',
    asset: 'WDO',
    fee: 330,
    target: 1050,
    drawdown: 1200,
    ddType: 'Estático',
    maxContracts: 10,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  const bigPlan: PropPlan = {
    id: 'big',
    firm: 'MIDE',
    name: 'Exame Pro',
    asset: 'WDO',
    fee: 481.65,
    target: 24000,
    drawdown: 24000,
    ddType: 'Estático',
    maxContracts: 70,
    payoutPct: 90,
    reviewedAt: '2026-12-28',
  };
  const profile = {
    ...DEFAULT_TRADER_PROFILE,
    currentContracts: 2,
    desiredContracts: 3,
    monthlyIncomeGoal: 3000,
  };
  const mSmall = evaluatePlan(smallPlan, profile, '2026-12-28');
  const mBig = evaluatePlan(bigPlan, profile, '2026-12-28');
  assert.equal(mSmall.fit.isSimilar, false);
  assert.equal(mSmall.fit.label, 'Abaixo do porte');
  assert.equal(mBig.fit.isSimilar, false);
  assert.equal(mBig.fit.label, 'Acima do porte');
});

test('normalizeAsset recognizes Dólar Futuro, Mini-Dólar, B3 and multi-asset WIN/WDO', () => {
  assert.equal(normalizeAsset('Dólar Futuro'), 'WDO');
  assert.equal(normalizeAsset('dolar futuro b3'), 'WDO');
  assert.equal(normalizeAsset('Mini-Dólar'), 'WDO');
  assert.equal(normalizeAsset('B3'), 'WDO');
  assert.equal(normalizeAsset('Futuros B3'), 'WDO');
  assert.equal(normalizeAsset('WIN / WDO'), 'WDO');
  assert.equal(normalizeAsset('Mini-Índice e Mini-Dólar'), 'WDO');
  assert.equal(normalizeAsset('Mini-Índice'), 'WIN');
  assert.equal(normalizeAsset('Índice Futuro'), 'WIN');
  assert.equal(normalizeAsset('IND'), 'WIN');
  assert.equal(normalizeAsset('Window Futures'), 'WDO');
  assert.equal(normalizeAsset('Cripto / Forex'), 'CUSTOM');
});

test('LVL Apex stays visible under Avançado profile even when businessDays is 30', () => {
  const apex: PropPlan = {
    id: 'lvl-apex',
    firm: 'LVL Trading',
    name: 'Apex',
    asset: 'WDO',
    fee: 688,
    target: 6550,
    drawdown: 7500,
    ddType: 'A Confirmar',
    maxContracts: 50,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  const profile30d = {
    ...DEFAULT_TRADER_PROFILE,
    businessDays: 30,
    currentContracts: 5,
    desiredContracts: 10,
    monthlyIncomeGoal: 10000,
  };
  const m = evaluatePlan(apex, profile30d, '2026-12-28');
  assert.equal(m.fit.isSimilar, true);
});

test('detectProfileIncoherence catches 10 ct vs R$ 1.000 and 1 ct vs R$ 10.000', () => {
  const tooMany = detectProfileIncoherence({
    ...DEFAULT_TRADER_PROFILE,
    desiredContracts: 10,
    monthlyIncomeGoal: 1000,
  });
  assert.ok(tooMany);
  assert.equal(tooMany?.kind, 'too_many_contracts');
  assert.equal(tooMany?.suggestedContracts, 1);

  const tooHigh = detectProfileIncoherence({
    ...DEFAULT_TRADER_PROFILE,
    desiredContracts: 1,
    monthlyIncomeGoal: 10000,
  });
  assert.ok(tooHigh);
  assert.equal(tooHigh?.kind, 'income_too_high');

  const balanced = detectProfileIncoherence({
    ...DEFAULT_TRADER_PROFILE,
    desiredContracts: 2,
    monthlyIncomeGoal: 2500,
  });
  assert.equal(balanced, null);
});

test('Financial leverage multiple and 3x capital rule classify Ideal vs Salto excessivo', () => {
  const growth: PropPlan = {
    id: 'lvl-growth-cap',
    firm: 'LVL Trading',
    name: 'Growth',
    category: 'Sem Prazo',
    asset: 'WDO',
    fee: 560,
    target: 3400,
    drawdown: 3840,
    ddType: 'Estático',
    maxContracts: 30,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  const huge: PropPlan = {
    ...growth,
    id: 'huge-50k',
    name: 'Gigante 50k',
    drawdown: 50000,
    target: 50000,
  };
  const profile1k = { ...DEFAULT_TRADER_PROFILE, currentCapital: 1000 };
  const mIdeal = evaluatePlan(growth, profile1k, '2026-12-28');
  const mHuge = evaluatePlan(huge, profile1k, '2026-12-28');

  assert.ok(mIdeal.leverageMultiple !== null && Math.abs(mIdeal.leverageMultiple - 3840 / 560) < 0.01);
  assert.equal(mIdeal.fit.label, 'Ideal');
  assert.equal(mIdeal.fit.isSimilar, true);
  assert.equal(mHuge.fit.label, 'Salto excessivo');
  assert.equal(mHuge.fit.isSimilar, false);
  assert.ok(mIdeal.mesaLabScore > mHuge.mesaLabScore);
});

test('Trader stage favors Sem Prazo in estudo and Simulador Remunerado when profissional', () => {
  const semPrazo: PropPlan = {
    id: 'sem-prazo',
    firm: 'Mesa Teste',
    name: 'Start',
    category: 'Sem Prazo',
    asset: 'WDO',
    fee: 500,
    target: 2000,
    drawdown: 2000,
    ddType: 'Estático',
    maxContracts: 10,
    payoutPct: 90,
    reviewedAt: '2026-12-28',
  };
  const direto: PropPlan = {
    ...semPrazo,
    id: 'direto',
    name: 'Start Veloz',
    category: 'Direto',
  };

  const studySem = evaluatePlan(semPrazo, { ...DEFAULT_TRADER_PROFILE, traderStage: 'estudo' }, '2026-12-28');
  const studyDir = evaluatePlan(direto, { ...DEFAULT_TRADER_PROFILE, traderStage: 'estudo' }, '2026-12-28');
  assert.ok(studySem.mesaLabScore > studyDir.mesaLabScore);

  const proSem = evaluatePlan(semPrazo, { ...DEFAULT_TRADER_PROFILE, traderStage: 'profissional' }, '2026-12-28');
  const proDir = evaluatePlan(direto, { ...DEFAULT_TRADER_PROFILE, traderStage: 'profissional' }, '2026-12-28');
  assert.ok(proDir.mesaLabScore > proSem.mesaLabScore);
  assert.equal(proDir.planFormat, 'direto_remunerado');
});

test('computeRecommendedLeverageRange recommends R$ 3.000 to R$ 4.500 for R$ 1.000 professional trader', () => {
  const recPro = computeRecommendedLeverageRange({
    ...DEFAULT_TRADER_PROFILE,
    currentCapital: 1000,
    traderStage: 'profissional',
  });
  assert.equal(recPro.minDrawdown, 3000);
  assert.equal(recPro.maxDrawdown, 4500);
  assert.equal(recPro.recommendedFormat, 'direto_remunerado');

  const recStudy = computeRecommendedLeverageRange({
    ...DEFAULT_TRADER_PROFILE,
    currentCapital: 1000,
    traderStage: 'estudo',
  });
  assert.equal(recStudy.recommendedFormat, 'sem_prazo');
  assert.ok(recStudy.maxDrawdown <= 3500);
});

test('selectIdealAndClosestByFee returns ideal plan plus 2 closest plans by investment value (fee)', () => {
  const base: Omit<PropPlan, 'id' | 'name' | 'fee' | 'drawdown' | 'target'> = {
    firm: 'Mesa Teste',
    category: 'Sem Prazo',
    asset: 'WDO',
    ddType: 'Estático',
    maxContracts: 20,
    payoutPct: 90,
    reviewedAt: '2026-12-28',
  };
  const plans: PropPlan[] = [
    { ...base, id: 'growth', name: 'Growth', fee: 560, target: 3400, drawdown: 3840 },
    { ...base, id: 'veloz', name: 'Start Veloz', fee: 599.4, target: 1800, drawdown: 1800, category: 'Direto' },
    { ...base, id: 'black5', name: 'Black 5', fee: 599.7, target: 5000, drawdown: 5000 },
    { ...base, id: 'apex', name: 'Apex', fee: 688, target: 6550, drawdown: 7500 },
    { ...base, id: 'start', name: 'Start', fee: 330, target: 1050, drawdown: 1200 },
    { ...base, id: 'unpriced', name: 'Sem Preco', fee: null, target: 3500, drawdown: 3500 },
  ];
  const profile = { ...DEFAULT_TRADER_PROFILE, currentCapital: 1000, traderStage: 'profissional' as const };
  const evaluated = plans.map((p) => evaluatePlan(p, profile, '2026-12-28'));
  const res = selectIdealAndClosestByFee(evaluated, { minDrawdown: 3000, maxDrawdown: 4500 }, 2);

  assert.equal(res.ideal?.plan.id, 'growth');
  assert.equal(res.idealIsInRange, true);
  assert.deepEqual(
    res.closestByFee.map((c) => c.metrics.plan.id),
    ['veloz', 'black5'],
  );
  assert.ok(Math.abs((res.closestByFee[0].feeDiff ?? 0) - 39.4) < 0.01);
  assert.ok(Math.abs((res.closestByFee[1].feeDiff ?? 0) - 39.7) < 0.01);
  assert.equal(res.combined.length, 3);
});

test('distributeContractsAcrossLots and buildOperationalManagementPlan compute entrada seca vs distribui lotes with and without partial', () => {
  assert.deepEqual(distributeContractsAcrossLots(3, 3), [1, 1, 1]);
  assert.deepEqual(distributeContractsAcrossLots(4, 3), [1, 1, 2]);
  assert.deepEqual(distributeContractsAcrossLots(2, 3), [1, 1]);

  const growth: PropPlan = {
    id: 'lvl-growth-mgmt',
    firm: 'LVL Trading',
    name: 'Growth',
    category: 'Sem Prazo',
    asset: 'WDO',
    fee: 560,
    target: 3400,
    drawdown: 3840,
    ddType: 'Estático',
    maxContracts: 30,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };

  // Entrada seca + sem parcial (payoff 1.5:1 explicit)
  const profileSeca = {
    ...DEFAULT_TRADER_PROFILE,
    payoff: 1.5,
    costPerContractWdo: 2.2,
    entryStyle: 'entrada_seca' as const,
    partialEnabled: false,
  };
  const mSeca = evaluatePlan(growth, profileSeca, '2026-12-28');
  const mgmtSeca = buildOperationalManagementPlan(mSeca, profileSeca);

  // 22 business days with 10% early buffer -> 19 target days -> denom 9.5 -> 3400 / 9.5 = 357.89 / 238.60
  assert.equal(mSeca.totalBusinessDays, 22);
  assert.equal(mSeca.effectiveDays, 19);
  assert.equal(mSeca.bufferBusinessDays, 3);
  assert.ok(Math.abs(mgmtSeca.dailyGainNet - 357.89) < 0.05);
  assert.ok(Math.abs(mgmtSeca.dailyLossNet - 238.6) < 0.05);
  assert.ok(mgmtSeca.dailyGainGross > mgmtSeca.dailyGainNet);
  assert.ok(mgmtSeca.dailyLossGross < mgmtSeca.dailyLossNet);
  assert.equal(mgmtSeca.entryStyle, 'entrada_seca');
  assert.equal(mgmtSeca.noPartial.lotDistribution.length, 1);
  assert.equal(mgmtSeca.withPartial.available, true);
  assert.ok(mgmtSeca.withPartial.contracts >= 2);
  assert.ok(mgmtSeca.withPartial.partialPlan.partialContracts >= 1);
  assert.ok(mgmtSeca.withPartial.partialPlan.runnerContracts >= 1);

  // Payoff 1:1 with fees: gross loss limit MUST be strictly lower than gross gain target
  const profile1to1 = {
    ...DEFAULT_TRADER_PROFILE,
    payoff: 1.0,
    winRatePct: 70,
    entryStyle: 'entrada_seca' as const,
    partialEnabled: false,
  };
  const m1to1 = evaluatePlan(growth, profile1to1, '2026-12-28');
  const mgmt1to1 = buildOperationalManagementPlan(m1to1, profile1to1);
  assert.ok(Math.abs(mgmt1to1.dailyGainNet - mgmt1to1.dailyLossNet) < 0.01);
  assert.ok(mgmt1to1.dailyCostRt > 0);
  assert.ok(mgmt1to1.dailyLossGross < mgmt1to1.dailyGainGross);
  assert.ok(mgmt1to1.noPartial.ptsPerOpStop < mgmt1to1.noPartial.ptsPerOpTarget);
  assert.ok(m1to1.activeSetup.ptsPerOpStop < m1to1.activeSetup.ptsPerOpTarget);
  assert.ok(
    Math.abs(mgmt1to1.dailyGainGross - mgmt1to1.dailyLossGross - 2 * mgmt1to1.dailyCostRt) < 0.01,
  );

  // Distribui lotes por nível de preço (2 ct @ 5000, 2 ct @ 5001, 2 ct @ 5002)
  const ladder = computePriceLevelLadder([2, 2, 2], 1, 3, 4.5, 'WDO');
  assert.equal(ladder.levels.length, 3);
  assert.equal(ladder.levels[0].examplePrice, 5000);
  assert.equal(ladder.levels[1].examplePrice, 5001);
  assert.equal(ladder.levels[2].examplePrice, 5002);
  assert.equal(ladder.exampleAvgPrice, 5001);
  assert.equal(ladder.zoneSpreadPts, 2);
  assert.equal(ladder.exampleStopPrice, 5004);
  assert.equal(ladder.stopAfterLastLotPts, 2);
  assert.equal(ladder.fitsInsideStop, true);

  // Too-wide spacing flags fitsInsideStop = false
  const tooWideLadder = computePriceLevelLadder([2, 2, 2], 4, 3, 4.5, 'WDO');
  assert.equal(tooWideLadder.fitsInsideStop, false);
  assert.ok(tooWideLadder.stopAfterLastLotPts < 0);

  // Distribui lotes (3 entradas) + com parcial
  const profileLotes = {
    ...DEFAULT_TRADER_PROFILE,
    entryStyle: 'distribui_lotes' as const,
    entryLotsCount: 3,
    entryLevelStepPts: 1,
    partialEnabled: true,
  };
  const mLotes = evaluatePlan(growth, profileLotes, '2026-12-28');
  const mgmtLotes = buildOperationalManagementPlan(mLotes, profileLotes);

  assert.equal(mgmtLotes.entryStyle, 'distribui_lotes');
  assert.ok(mgmtLotes.noPartial.contracts >= 3);
  assert.equal(mgmtLotes.noPartial.lotDistribution.length, 3);
  assert.equal(
    mgmtLotes.noPartial.lotDistribution.reduce((a, b) => a + b, 0),
    mgmtLotes.noPartial.contracts,
  );
  assert.equal(mgmtLotes.withPartial.lotDistribution.length, 3);
  assert.ok(mgmtLotes.withPartial.priceLadder !== null);
});

test('computeApprovalBusinessDays counts B3 trading days and deducts year-end and Carnaval holidays', () => {
  // Dec 29, 2026 (Tue) + 30 calendar days -> Jan 27, 2027 (Wed)
  // Deducts 2026-12-31 (Thu, Sem pregão B3) and 2027-01-01 (Fri, Confraternização Universal)
  const yearEnd = computeApprovalBusinessDays('2026-12-29', 30);
  assert.equal(yearEnd.startDate, '2026-12-29');
  assert.equal(yearEnd.endDate, '2027-01-27');
  assert.equal(yearEnd.calendarDays, 30);
  assert.equal(yearEnd.weekdaysTotal, 22);
  assert.equal(yearEnd.holidays.length, 2);
  assert.deepEqual(
    yearEnd.holidays.map((h) => h.iso),
    ['2026-12-31', '2027-01-01'],
  );
  assert.equal(yearEnd.businessDays, 20);

  // Feb 2, 2026 (Mon) + 28 calendar days -> Mar 1, 2026 (Sun)
  // Easter 2026 is Apr 5 -> Carnaval Mon Feb 16 & Tue Feb 17
  const feb2026 = computeApprovalBusinessDays('2026-02-02', 28);
  assert.equal(feb2026.weekdaysTotal, 20);
  assert.deepEqual(
    feb2026.holidays.map((h) => h.iso),
    ['2026-02-16', '2026-02-17'],
  );
  assert.equal(feb2026.businessDays, 18);

  // evaluatePlan uses computed B3 business days when startDate is set
  const growth: PropPlan = {
    id: 'lvl-growth-cal',
    firm: 'LVL Trading',
    name: 'Growth',
    category: 'Sem Prazo',
    asset: 'WDO',
    fee: 560,
    target: 3400,
    drawdown: 3840,
    ddType: 'Estático',
    maxContracts: 30,
    payoutPct: 100,
    reviewedAt: '2026-12-28',
  };
  const m = evaluatePlan(growth, {
    ...DEFAULT_TRADER_PROFILE,
    startDate: '2026-12-29',
    approvalDays: 30,
  });
  // 20 B3 business days -> 10% early target = 18 business days (2d buffer)
  assert.equal(m.totalBusinessDays, 20);
  assert.equal(m.bufferBusinessDays, 2);
  assert.equal(m.effectiveDays, 18);
});

test('New DEFAULT_TRADER_PROFILE defaults match 70% / 1:1 / 60d / WDO / R$ 2,50', () => {
  assert.equal(DEFAULT_TRADER_PROFILE.winRatePct, 70);
  assert.equal(DEFAULT_TRADER_PROFILE.payoff, 1);
  assert.equal(DEFAULT_TRADER_PROFILE.approvalDays, 60);
  assert.equal(DEFAULT_TRADER_PROFILE.asset, 'WDO');
  assert.equal(DEFAULT_TRADER_PROFILE.costPerContractWdo, 2.5);
});

test('computeMinPayoffForWinRate and non-viable 40%/50% at 1:1 payoff', () => {
  assert.ok(Math.abs(computeMinPayoffForWinRate(40) - 1.5) < 1e-6);
  assert.ok(Math.abs(computeMinPayoffForWinRate(50) - 1.0) < 1e-6);
  assert.ok(Math.abs(computeMinPayoffForWinRate(70) - 30 / 70) < 1e-6);

  const exact40 = computeExactDailyTargets(1050, 40, 0, 40, 1);
  assert.equal(exact40.isViable, false);
  assert.equal(exact40.breakevenWinRatePct, 50);

  const exact50 = computeExactDailyTargets(1050, 40, 0, 50, 1);
  assert.equal(exact50.isViable, false);
  assert.equal(exact50.breakevenWinRatePct, 50);
});

test('Catalog planos.json v2 contains all LVL Trading plan variants with unique IDs', async () => {
  const fs = await import('node:fs');
  const raw = fs.readFileSync('public/planos.json', 'utf-8');
  const catalog = JSON.parse(raw) as { schemaVersion: number; plans: PropPlan[] };
  assert.equal(catalog.schemaVersion, 2);

  const ids = catalog.plans.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate plan IDs found');

  const lvlPlans = catalog.plans.filter((p) => p.firm === 'LVL Trading');
  assert.equal(lvlPlans.length, 22); // 1 planilha + 5 sem prazo + 5 30d + 5 60d + 6 FastTrack
  assert.equal(lvlPlans.filter((p) => p.category === 'Sem Prazo').length, 5);
  assert.equal(lvlPlans.filter((p) => p.category === '30 dias').length, 5);
  assert.equal(lvlPlans.filter((p) => p.category === '60 dias').length, 5);
  assert.equal(lvlPlans.filter((p) => p.category === 'FastTrack (Sem Avaliação)').length, 6);
});

test('buildDynamicContractOptions generates percentage steps around ideal hand (e.g. 8%, 10%, 12%)', () => {
  // User's exact example: 15 ct = 10% of 150 -> [12 (8%), 15 (10% ideal), 18 (12%)]
  const opts150 = buildDynamicContractOptions(15, 150);
  assert.deepEqual(
    opts150.map((o) => o.contracts),
    [12, 15, 18],
  );
  assert.deepEqual(
    opts150.map((o) => Math.round(o.pctOfMax)),
    [8, 10, 12],
  );
  assert.deepEqual(
    opts150.map((o) => o.isIdeal),
    [false, true, false],
  );

  // Large account: 28 ct of 275 -> [22, 28 (ideal), 34]
  const opts275 = buildDynamicContractOptions(28, 275);
  assert.deepEqual(
    opts275.map((o) => o.contracts),
    [22, 28, 34],
  );
  assert.equal(opts275[1].isIdeal, true);
  assert.ok(Math.abs(opts275[0].pctOfMax - 8.0) < 0.05);

  // Small account: 1 ct of 10 -> [1 (ideal), 2, 3]
  const opts10 = buildDynamicContractOptions(1, 10);
  assert.deepEqual(
    opts10.map((o) => o.contracts),
    [1, 2, 3],
  );
  assert.equal(opts10[0].isIdeal, true);
});

test('buildDynamicOpsOptions centers presets around ideal ops/day', () => {
  assert.deepEqual(
    buildDynamicOpsOptions(3).map((o) => [o.ops, o.isIdeal]),
    [
      [2, false],
      [3, true],
      [4, false],
    ],
  );
  assert.deepEqual(
    buildDynamicOpsOptions(2).map((o) => [o.ops, o.isIdeal]),
    [
      [1, false],
      [2, true],
      [3, false],
    ],
  );
  assert.deepEqual(
    buildDynamicOpsOptions(1).map((o) => [o.ops, o.isIdeal]),
    [
      [1, true],
      [2, false],
      [3, false],
    ],
  );
});

test('Ideal contract rule (1 ct per R$ 800–1.000 target) and stop in 2.5–4.0 pts/op work across all account sizes', () => {
  assert.deepEqual(computeIdealContractRangeForTarget(1050, 10), { minContracts: 1, maxContracts: 1 });
  assert.deepEqual(computeIdealContractRangeForTarget(3400, 30), { minContracts: 4, maxContracts: 4 });
  assert.deepEqual(computeIdealContractRangeForTarget(6550, 50), { minContracts: 7, maxContracts: 8 });
  assert.deepEqual(computeIdealContractRangeForTarget(13300, 100), { minContracts: 14, maxContracts: 16 });
  assert.deepEqual(computeIdealContractRangeForTarget(22250, 150), { minContracts: 23, maxContracts: 27 });
  assert.deepEqual(computeIdealContractRangeForTarget(50000, 275), { minContracts: 50, maxContracts: 62 });
  assert.deepEqual(computeIdealContractRangeForTarget(50000, 20), { minContracts: 20, maxContracts: 20 });

  const baseProfile = {
    ...DEFAULT_TRADER_PROFILE,
    winRatePct: 70,
    payoff: 1,
    startDate: '2026-12-29',
    approvalDays: 60,
    asset: 'WDO' as const,
    costPerContractWdo: 2.5,
    preferredContracts: null,
    preferredOpsPerDay: null,
  };

  // Growth: Target 3.400 -> 4 ct (R$ 850/ct); 36 target days -> 2 op/d (stop 2.70 pts in [2.5, 4.0])
  const growth: PropPlan = {
    id: 'lvl-growth-rule',
    firm: 'LVL Trading',
    name: 'Growth',
    asset: 'WDO',
    fee: 560,
    target: 3400,
    drawdown: 3840,
    ddType: 'Estático',
    maxContracts: 30,
    payoutPct: 100,
    reviewedAt: '2026-12-29',
  };
  const mGrowth = evaluatePlan(growth, baseProfile);
  assert.equal(mGrowth.totalBusinessDays, 40);
  assert.equal(mGrowth.bufferBusinessDays, 4);
  assert.equal(mGrowth.effectiveDays, 36);
  assert.equal(mGrowth.setup.contracts, 4);
  assert.equal(mGrowth.setup.opsPerDay, 2);
  assert.ok(
    mGrowth.setup.ptsPerOpStop >= 2.5 && mGrowth.setup.ptsPerOpStop <= 4.0,
    `Expected stop in [2.5, 4.0] pts, got ${mGrowth.setup.ptsPerOpStop}`,
  );
  assert.equal(mGrowth.setup.healthLabel, 'Sadio');

  // With 2:1 payoff on Growth, stop is small enough for 1 op/d (fallback <= 4.0 pts)
  const mGrowth2to1 = evaluatePlan(growth, { ...baseProfile, payoff: 2 });
  assert.equal(mGrowth2to1.setup.contracts, 4);
  assert.equal(mGrowth2to1.setup.opsPerDay, 1);
  assert.ok(mGrowth2to1.setup.ptsPerOpStop <= 4.0);
  assert.equal(mGrowth2to1.setup.healthLabel, 'Sadio');

  // FastTrack Absolute: Target 50.000 -> 50 ct (R$ 1.000/ct); 36 target days -> 2 op/d (stop 3.22 pts in [2.5, 4.0])
  const absolute: PropPlan = {
    id: 'lvl-ft-absolute',
    firm: 'LVL Trading',
    name: 'FastTrack Absolute',
    category: 'FastTrack (Sem Avaliação)',
    asset: 'WDO',
    fee: 4860,
    target: 50000,
    drawdown: 50000,
    ddType: 'Estático',
    maxContracts: 275,
    payoutPct: 100,
    reviewedAt: '2026-12-29',
  };
  const mAbs = evaluatePlan(absolute, baseProfile);
  assert.equal(mAbs.totalBusinessDays, 40);
  assert.equal(mAbs.effectiveDays, 36);
  assert.equal(mAbs.setup.contracts, 50);
  assert.equal(mAbs.setup.opsPerDay, 2);
  assert.ok(
    mAbs.setup.ptsPerOpStop >= 2.5 && mAbs.setup.ptsPerOpStop <= 4.0,
    `Expected stop in [2.5, 4.0] pts, got ${mAbs.setup.ptsPerOpStop}`,
  );
  assert.equal(mAbs.setup.healthLabel, 'Sadio');
});

test('computeTargetBusinessDaysWithBuffer always reserves at least 10% of business days', () => {
  assert.deepEqual(computeTargetBusinessDaysWithBuffer(40), {
    totalBusinessDays: 40,
    targetBusinessDays: 36,
    bufferDays: 4,
  });
  assert.deepEqual(computeTargetBusinessDaysWithBuffer(20), {
    totalBusinessDays: 20,
    targetBusinessDays: 18,
    bufferDays: 2,
  });
  assert.deepEqual(computeTargetBusinessDaysWithBuffer(22), {
    totalBusinessDays: 22,
    targetBusinessDays: 19,
    bufferDays: 3,
  });
  assert.deepEqual(computeTargetBusinessDaysWithBuffer(50), {
    totalBusinessDays: 50,
    targetBusinessDays: 45,
    bufferDays: 5,
  });
  assert.deepEqual(computeTargetBusinessDaysWithBuffer(1), {
    totalBusinessDays: 1,
    targetBusinessDays: 1,
    bufferDays: 0,
  });
});
