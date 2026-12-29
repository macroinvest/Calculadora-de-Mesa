import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PropPlan } from '../src/types';
import {
  discoverSameOriginSublinks,
  extractPageTitle,
  extractReadableTextFromHtml,
  isBlockedIpAddress,
  validatePublicHttpUrl,
  mergeFirmSources,
} from './crawler';
import { extractJsonFromText, normalizeAsset, normalizeDrafts, upsertPlans } from './importParser';

describe('Validação de URL, HTML e crawler (server/crawler.ts)', () => {
  it('bloqueia IPs privados, loopback, link-local e IPv6 internos', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fe80::1',
      'fc00::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
    ]) {
      assert.equal(isBlockedIpAddress(ip), true, `Esperava bloqueio para ${ip}`);
    }
    assert.equal(isBlockedIpAddress('8.8.8.8'), false);
    assert.equal(isBlockedIpAddress('2606:4700:4700::1111'), false);
  });

  it('aceita apenas URLs públicas http/https sem credenciais nem portas não padrão', () => {
    assert.equal(validatePublicHttpUrl('https://lvltrading.com.br/planos').ok, true);
    assert.equal(validatePublicHttpUrl('http://localhost:3000').ok, false);
    assert.equal(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data').ok, false);
    assert.equal(validatePublicHttpUrl('javascript:alert(1)').ok, false);
    assert.equal(validatePublicHttpUrl('https://user:pass@lvltrading.com.br').ok, false);
    assert.equal(validatePublicHttpUrl('https://lvltrading.com.br:8443/planos').ok, false);
  });

  it('extrai título e texto limpo removendo scripts e estilos', () => {
    const html = `
      <html><head><title>Planos &amp; Regras</title><style>.x{color:red}</style></head>
      <body>
        <script>alert("xss")</script>
        <h1>Plano Growth</h1>
        <table><tr><td>Meta</td><td>R$ 5.000</td></tr></table>
      </body></html>
    `;
    assert.equal(extractPageTitle(html), 'Planos & Regras');
    const text = extractReadableTextFromHtml(html);
    assert.ok(text.includes('Plano Growth'));
    assert.ok(text.includes('R$ 5.000'));
    assert.ok(!text.includes('alert'));
  });

  it('descobre sublinks da mesma origem ignorando login e domínios externos', () => {
    const html = `
      <a href="/regulamento">Regulamento Geral</a>
      <a href="/login">Entrar</a>
      <a href="https://externo.com/regulamento">Externo</a>
    `;
    const links = discoverSameOriginSublinks(html, 'https://mesa.com.br/planos', 'rules', 2);
    assert.deepEqual(links, ['https://mesa.com.br/regulamento']);
  });

  it('unifica fontes de mesas por nome e consolida hub de regulamentos', () => {
    const sample: PropPlan[] = [
      {
        id: 'm1',
        firm: 'MIDE',
        name: 'Active 2',
        asset: 'WDO',
        fee: 380,
        target: 1400,
        drawdown: 1000,
        ddType: 'Estático',
        maxContracts: 2,
        payoutPct: 90,
        sourceUrl: 'https://mesamidedu.com.br/planos-mide',
        rulesUrl: 'https://mesamidedu.com.br/termo-active',
        reviewedAt: '2026-12-29',
      },
      {
        id: 'm2',
        firm: 'MIDE',
        name: 'Black 5',
        asset: 'WDO',
        fee: 700,
        target: 2800,
        drawdown: 2800,
        ddType: 'Estático',
        maxContracts: 5,
        payoutPct: 90,
        sourceUrl: 'https://mesamidedu.com.br/planos-mide',
        rulesUrl: 'https://mesamidedu.com.br/termo-black',
        reviewedAt: '2026-12-29',
      },
    ];
    const firms = mergeFirmSources(sample);
    assert.equal(firms.length, 1);
    assert.equal(firms[0].planCount, 2);
    assert.equal(firms[0].plansUrl, 'https://mesamidedu.com.br/planos-mide');
  });
});

describe('Parser e merge de planos (server/importParser.ts)', () => {
  it('extrai JSON com ou sem cerca markdown e normaliza ativos/valores BR', () => {
    const parsed = extractJsonFromText('```json\n[{"firm":"5PI","name":"Book 10k","target":"R$ 2.500","drawdown":"2.500","fee":"287,10","asset":"B3","sourceUrl":"https://5pi.com.br/planos","rulesUrl":"javascript:alert(1)"}]\n```');
    const drafts = normalizeDrafts(parsed);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].target, 2500);
    assert.equal(drafts[0].fee, 287.1);
    assert.equal(drafts[0].asset, 'WDO');
    assert.equal(drafts[0].sourceUrl, 'https://5pi.com.br/planos');
    assert.equal(drafts[0].rulesUrl, undefined);

    assert.equal(normalizeAsset('Mini-Índice WIN'), 'WIN');
    assert.equal(normalizeAsset('WDO e WIN'), 'WDO');
  });

  it('faz upsert atualizando planos existentes e adicionando novos sem duplicar', () => {
    const existing: PropPlan[] = [
      {
        id: 'zero7-trainee',
        firm: 'Zero7',
        name: 'Trainee',
        asset: 'WDO',
        fee: 299,
        target: 1000,
        drawdown: 1000,
        ddType: 'Estático',
        maxContracts: 3,
        payoutPct: 90,
        reviewedAt: '2026-12-01',
      },
    ];
    const drafts = normalizeDrafts([
      { firm: 'Zero7', name: 'Trainee', target: 1000, drawdown: 1000, fee: 249, maxContracts: 3 },
      { firm: 'Zero7', name: 'Júnior', target: 2000, drawdown: 2000, fee: 449, maxContracts: 6 },
    ]);
    const res = upsertPlans(existing, drafts, '2026-12-29');
    assert.equal(res.updatedCount, 1);
    assert.equal(res.addedCount, 1);
    assert.equal(res.nextPlans.length, 2);
    assert.equal(res.nextPlans[0].fee, 249);
    assert.equal(res.nextPlans[0].reviewedAt, '2026-12-29');
  });
});
