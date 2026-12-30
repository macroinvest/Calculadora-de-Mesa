import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { CatalogFile, PropPlan } from '../src/types';
import { computeCrossFirmComparison, sanitizeCrossFirmFilters } from './crossFirmCompare';

const PUBLIC_CATALOG: CatalogFile = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public', 'planos.json'), 'utf-8'),
) as CatalogFile;

describe('Motor backend de comparação entre mesas (server/crossFirmCompare.ts)', () => {
  it('compara todas as 5 mesas distintas e escolhe 1 campeão por mesa em bestByFirm', () => {
    const res = computeCrossFirmComparison(
      PUBLIC_CATALOG.plans,
      { startDate: '2026-12-29', approvalDays: 60 },
      {},
      '2026-12-29',
    );

    assert.equal(res.availableFirms.length, 5);
    assert.equal(res.summary.totalCatalogPlans, 81);
    assert.equal(res.summary.firmsRepresented, 5);
    assert.equal(res.bestByFirm.length, 5);
    const uniqueFirms = new Set(res.bestByFirm.map((i) => i.metrics.plan.firm));
    assert.equal(uniqueFirms.size, 5);
  });

  it('filtra corretamente por faixa de tamanho da meta (minTarget e maxTarget)', () => {
    const res = computeCrossFirmComparison(
      PUBLIC_CATALOG.plans,
      {},
      { minTarget: 2000, maxTarget: 5000 },
      '2026-12-29',
    );

    assert.ok(res.matchedPlans.length > 0);
    for (const item of res.matchedPlans) {
      assert.ok(item.metrics.plan.target >= 2000);
      assert.ok(item.metrics.plan.target <= 5000);
    }
    assert.ok(res.summary.firmsRepresented >= 4, 'Deve retornar múltiplas mesas na faixa R$ 2k–5k');
  });

  it('filtra por valor de compra promocional atual e diferencia do preço cheio', () => {
    const sample: PropPlan[] = [
      {
        id: 'promo-plan',
        firm: 'LVL Trading',
        name: 'Growth (30d)',
        asset: 'WDO',
        fee: 240,
        feeFull: 600,
        coupon: 'LVL60',
        discountLabel: '60% OFF',
        target: 3400,
        drawdown: 3840,
        ddType: 'Estático',
        maxContracts: 30,
        payoutPct: 90,
        reviewedAt: '2026-12-29',
      },
      {
        id: 'no-promo-plan',
        firm: 'Zero7',
        name: 'Pleno',
        asset: 'WDO',
        fee: 550,
        feeFull: 550,
        target: 3500,
        drawdown: 3500,
        ddType: 'Estático',
        maxContracts: 18,
        payoutPct: 90,
        reviewedAt: '2026-12-29',
      },
    ];

    const byCurrentPrice = computeCrossFirmComparison(
      sample,
      {},
      { maxPrice: 300, priceBasis: 'current' },
      '2026-12-29',
    );
    assert.equal(byCurrentPrice.matchedPlans.length, 1);
    assert.equal(byCurrentPrice.matchedPlans[0].metrics.plan.id, 'promo-plan');
    assert.equal(byCurrentPrice.matchedPlans[0].effectivePrice, 240);
    assert.equal(byCurrentPrice.matchedPlans[0].hasPromo, true);
    assert.equal(byCurrentPrice.matchedPlans[0].savingsAmount, 360);
    assert.ok(Math.abs((byCurrentPrice.matchedPlans[0].savingsPct ?? 0) - 60) < 0.01);

    const byFullPrice = computeCrossFirmComparison(
      sample,
      {},
      { maxPrice: 560, priceBasis: 'full' },
      '2026-12-29',
    );
    assert.equal(byFullPrice.matchedPlans.length, 1);
    assert.equal(byFullPrice.matchedPlans[0].metrics.plan.id, 'no-promo-plan');
    assert.equal(byFullPrice.matchedPlans[0].effectivePrice, 550);

    const onlyPromo = computeCrossFirmComparison(
      sample,
      {},
      { onlyPromo: true },
      '2026-12-29',
    );
    assert.equal(onlyPromo.matchedPlans.length, 1);
    assert.equal(onlyPromo.matchedPlans[0].metrics.plan.id, 'promo-plan');
  });

  it('combina filtro de meta + preço atual + mesas específicas e ordena por menor preço', () => {
    const res = computeCrossFirmComparison(
      PUBLIC_CATALOG.plans,
      {},
      {
        minTarget: 1000,
        maxTarget: 4000,
        maxPrice: 400,
        firms: ['LVL Trading', 'Euroinvest', 'Zero7'],
        sortBy: 'price_asc',
      },
      '2026-12-29',
    );

    assert.ok(res.matchedPlans.length > 0);
    for (let i = 0; i < res.matchedPlans.length; i += 1) {
      const item = res.matchedPlans[i];
      assert.ok(['LVL Trading', 'Euroinvest', 'Zero7'].includes(item.metrics.plan.firm));
      assert.ok(item.metrics.plan.target >= 1000 && item.metrics.plan.target <= 4000);
      assert.ok((item.effectivePrice ?? Infinity) <= 400);
      if (i > 0) {
        assert.ok(
          (item.effectivePrice ?? Infinity) >= (res.matchedPlans[i - 1].effectivePrice ?? 0) - 0.01,
        );
      }
    }
  });

  it('inverte limites trocados automaticamente na sanitização de filtros', () => {
    const clean = sanitizeCrossFirmFilters({
      minTarget: 10000,
      maxTarget: 2000,
      minPrice: 900,
      maxPrice: 300,
      minLeverage: 10,
    });
    assert.equal(clean.minTarget, 2000);
    assert.equal(clean.maxTarget, 10000);
    assert.equal(clean.minPrice, 300);
    assert.equal(clean.maxPrice, 900);
    assert.equal(clean.minLeverage, 10);
  });

  it('filtra por alavancagem mínima (DD ÷ Preço >= X)', () => {
    const res = computeCrossFirmComparison(
      PUBLIC_CATALOG.plans,
      {},
      { minLeverage: 10 },
      '2026-12-29',
    );
    assert.ok(res.matchedPlans.length > 0);
    assert.ok(res.matchedPlans.length < PUBLIC_CATALOG.plans.length);
    for (const item of res.matchedPlans) {
      assert.ok(item.effectiveLeverage !== null && item.effectiveLeverage >= 9.999);
    }
  });

  it('soma taxa de ativação no preço total e recalcula a alavancagem (ex.: MIDE Active)', () => {
    const res = computeCrossFirmComparison(
      PUBLIC_CATALOG.plans,
      {},
      { search: 'Active 12' },
      '2026-12-29',
    );
    const active12 = res.matchedPlans.find((i) => i.metrics.plan.id === 'mide-active-12');
    assert.ok(active12, 'Deve encontrar mide-active-12');
    assert.equal(active12.activationFee, 1399);
    assert.ok(Math.abs((active12.effectivePrice ?? 0) - 1578.7) < 0.01);
    assert.ok(Math.abs((active12.fullPrice ?? 0) - 1998) < 0.01);
    assert.ok(Math.abs((active12.effectiveLeverage ?? 0) - 12000 / 1578.7) < 0.05);
    assert.ok(Math.abs((active12.metrics.totalFee ?? 0) - 1578.7) < 0.01);
  });
});
