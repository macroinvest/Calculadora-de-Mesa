import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { PropPlan } from '../types';
import {
  FIRM_RULE_PROFILES,
  getFirmPhaseRule,
  getPlanContractBreakdown,
  getRegulationPlanPrice,
  matchesRegulationRange,
  pickDistinctFirmPlanIds,
} from './regulationRules';

function loadCatalogPlans(): PropPlan[] {
  const raw = JSON.parse(fs.readFileSync('public/planos.json', 'utf8')) as { plans: PropPlan[] };
  return raw.plans;
}

describe('regulationRules helpers (src/lib/regulationRules.ts)', () => {
  it('seleciona 5 colunas (1 plano por mesa distinta) por padrão em Sem Prazo', () => {
    const plans = loadCatalogPlans();
    const ids = pickDistinctFirmPlanIds(plans, 'sem_prazo', 5);
    assert.equal(ids.length, 5);
    const firms = new Set(
      ids.map((id) => plans.find((p) => p.id === id)?.firm).filter(Boolean),
    );
    assert.equal(firms.size, 5);
  });

  it('filtra por faixa de preço de compra considerando preço atual vs preço cheio', () => {
    const sample = {
      fee: 246.74,
      feeFull: 949,
      promoExpiresAt: undefined,
      target: 3000,
      drawdown: 3000,
    };

    assert.equal(
      matchesRegulationRange(sample, {
        minPrice: 200,
        maxPrice: 300,
        minTarget: null,
        maxTarget: null,
        minLeverage: null,
        priceBasis: 'current',
      }),
      true,
    );

    assert.equal(
      matchesRegulationRange(sample, {
        minPrice: 200,
        maxPrice: 300,
        minTarget: null,
        maxTarget: null,
        minLeverage: null,
        priceBasis: 'full',
      }),
      false,
    );

    assert.equal(
      matchesRegulationRange(sample, {
        minPrice: null,
        maxPrice: null,
        minTarget: null,
        maxTarget: null,
        minLeverage: 10,
        priceBasis: 'current',
      }),
      true,
    );

    assert.equal(
      matchesRegulationRange(sample, {
        minPrice: null,
        maxPrice: null,
        minTarget: null,
        maxTarget: null,
        minLeverage: 10,
        priceBasis: 'full',
      }),
      false,
    );

    const expired = getRegulationPlanPrice(
      { fee: 199, feeFull: 599, promoExpiresAt: '2026-01-01' },
      'current',
      '2026-12-29',
    );
    assert.equal(expired.effectivePrice, 599);
    assert.equal(expired.hasPromo, false);
  });

  it('filtra por faixa de meta de aprovação e lida com limites invertidos', () => {
    const plans = loadCatalogPlans();
    const matched = plans.filter((p) =>
      matchesRegulationRange(p, {
        minPrice: null,
        maxPrice: 500,
        minTarget: 5000,
        maxTarget: 2000,
        minLeverage: null,
        priceBasis: 'current',
      }),
    );

    assert.ok(matched.length > 0);
    for (const p of matched) {
      assert.ok(p.target >= 2000 && p.target <= 5000);
      const { effectivePrice } = getRegulationPlanPrice(p, 'current');
      assert.ok(effectivePrice !== null && effectivePrice <= 500);
    }
  });

  it('soma taxa de ativação no preço e na alavancagem de Regulamentos', () => {
    const price = getRegulationPlanPrice(
      { fee: 179.7, feeFull: 599, activationFee: 349, promoExpiresAt: undefined },
      'current',
    );
    assert.equal(price.activationFee, 349);
    assert.ok(Math.abs((price.effectivePrice ?? 0) - 528.7) < 0.01);
    assert.ok(Math.abs((price.fullPrice ?? 0) - 948) < 0.01);
  });

  it('detalha as 3 fases oficiais para todas as 5 mesas com regras específicas de perda diária', () => {
    assert.equal(FIRM_RULE_PROFILES.length, 5);
    for (const profile of FIRM_RULE_PROFILES) {
      assert.equal(profile.phases.length, 3, `${profile.firm} deve ter 3 fases`);
      assert.deepEqual(
        profile.phases.map((p) => p.stage),
        ['avaliacao', 'simulador_remunerado', 'conta_real'],
      );
      assert.ok(profile.sources.length >= 1, `${profile.firm} deve ter fonte oficial`);
      assert.equal(profile.dailyLossVariesByPhase, true);
    }

    assert.equal(getFirmPhaseRule('Zero7', 'avaliacao')?.dailyLossConsequence, 'bloqueia_dia');
    assert.equal(getFirmPhaseRule('Zero7', 'simulador_remunerado')?.dailyLossConsequence, 'bloqueia_dia');
    assert.equal(getFirmPhaseRule('Zero7', 'conta_real')?.dailyLossConsequence, 'termo_individual');
    assert.equal(getFirmPhaseRule('LVL Trading', 'avaliacao')?.dailyLossConsequence, 'nao_ha');
    assert.equal(getFirmPhaseRule('LVL Trading', 'simulador_remunerado')?.dailyLossConsequence, 'bloqueia_dia');
    assert.equal(getFirmPhaseRule('Euroinvest', 'avaliacao')?.dailyLossConsequence, 'nao_ha');
    assert.equal(getFirmPhaseRule('Euroinvest', 'conta_real')?.dailyLossConsequence, 'bloqueia_dia');
  });

  it('retorna contratos separados WIN/WDO/Total da Zero7 e corrige o plano Pleno (40 total)', () => {
    const plans = loadCatalogPlans();
    const pleno = plans.find((p) => p.id === 'zero7-pleno');
    assert.ok(pleno);
    assert.equal(pleno.maxContracts, 15);
    assert.equal(getPlanContractBreakdown(pleno), '40 ct (25 WIN / 15 WDO)');

    const trainee = plans.find((p) => p.id === 'zero7-trainee');
    assert.ok(trainee);
    assert.equal(getPlanContractBreakdown(trainee), '8 ct (5 WIN / 3 WDO)');
  });
});
