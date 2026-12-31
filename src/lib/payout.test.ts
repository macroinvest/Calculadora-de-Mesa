import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyPlanModality,
  getDefaultApprovalDaysForPlan,
  parsePayoutSummary,
} from './payout';

describe('parsePayoutSummary e classifyPlanModality (src/lib/payout.ts)', () => {
  it('usa a regra permanente (90%) e destaca 100% por 3 meses como exceção na LVL', () => {
    const res = parsePayoutSummary({
      payoutPct: 100,
      payoutNote: '100% por 3 meses, depois 90%',
    });
    assert.equal(res.basePct, 90);
    assert.equal(res.headline, '90%');
    assert.equal(res.isPromoException, true);
    assert.match(res.exceptionNote ?? '', /100%/);
    assert.match(res.exceptionNote ?? '', /3 meses/);
  });

  it('sinaliza repasse condicional do clube (WeClub) sem cravar 100% irrestrito', () => {
    const res = parsePayoutSummary({
      payoutPct: 100,
      payoutNote: 'Repasse 100% (WeClub/Mesa Real) · Profit One grátis 30d',
    });
    assert.equal(res.basePct, null);
    assert.equal(res.headline, '100%*');
    assert.equal(res.isConditional, true);
    assert.match(res.exceptionNote ?? '', /WeClub/i);
  });

  it('mantém 85% padrão e destaca opcional até 95% com adicional na Euroinvest', () => {
    const res = parsePayoutSummary({
      payoutPct: 85,
      payoutNote: '85% padrão (até 95% com adicional) · Saque Diário na patrocinada',
    });
    assert.equal(res.basePct, 85);
    assert.equal(res.headline, '85%');
    assert.equal(res.isConditional, true);
    assert.match(res.exceptionNote ?? '', /95%/);
  });

  it('classifica modalidades corretamente (Sem Prazo, Prazo Fixo, Simulador Remunerado)', () => {
    assert.equal(
      classifyPlanModality({ name: 'Start (Sem Prazo)', category: 'Sem Prazo', maxDays: null }),
      'sem_prazo',
    );
    assert.equal(
      classifyPlanModality({ name: 'Growth (30 dias)', category: '30 dias', maxDays: 30 }),
      'prazo_fixo',
    );
    assert.equal(
      classifyPlanModality({ name: 'FastTrack Apex', category: 'FastTrack (Sem Avaliação)', maxDays: 90 }),
      'direto_remunerado',
    );
    assert.equal(
      classifyPlanModality({ name: 'Conservador Veloz', category: 'Veloz (Direto / Sem Exame)', maxDays: null }),
      'direto_remunerado',
    );
    assert.equal(
      classifyPlanModality({ name: 'Europass 10', category: 'Europass (Direto / Sem Avaliação)', maxDays: null }),
      'direto_remunerado',
    );
  });

  it('define o prazo padrão conforme o plano (45d Simulador Remunerado, maxDays Prazo Fixo e 75d Sem Prazo)', () => {
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'FastTrack Apex', category: 'FastTrack (Sem Avaliação)', maxDays: 90 }),
      45,
    );
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'Start Veloz', category: 'Veloz (Direto / Sem Exame)', maxDays: null }),
      45,
    );
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'Europass 10', category: 'Europass (Direto / Sem Avaliação)', maxDays: null }),
      45,
    );
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'Growth (30 dias)', category: '30 dias', maxDays: 30 }),
      30,
    );
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'Book 4k (60 dias)', category: 'Plus 60 dias', maxDays: 60 }),
      60,
    );
    assert.equal(
      getDefaultApprovalDaysForPlan({ name: 'Start (Sem Prazo)', category: 'Sem Prazo', maxDays: null }),
      75,
    );
  });
});
