import test from 'node:test';
import assert from 'node:assert/strict';
import {
  discoverSameOriginSublinks,
  extractPageTitle,
  extractReadableTextFromHtml,
  isBlockedIpAddress,
  mergeFirmSources,
  validatePublicHttpUrl,
} from './crawler.ts';
import type { PropPlan } from '../types.ts';

test('isBlockedIpAddress blocks private, loopback, link-local, metadata, and IPv4-mapped IPv6 addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.5',
    'not-an-ip',
  ];

  for (const ip of blocked) {
    assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} to be blocked`);
  }
});

test('isBlockedIpAddress allows public IPv4 and IPv6 addresses', () => {
  const allowed = ['8.8.8.8', '1.1.1.1', '104.21.44.10', '172.32.0.1', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isBlockedIpAddress(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('validatePublicHttpUrl rejects local, internal, credentialed, and non-HTTP URLs', () => {
  const rejected = [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ftp://example.com/planos',
    'http://localhost:3000/api/catalog',
    'http://127.0.0.1/admin',
    'http://169.254.169.254/latest/meta-data/',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://user:pass@lvltrading.com.br/planos',
    'https://lvltrading.com.br:8080/planos',
    'http://2130706433/',
    'http://internal-service/rules',
  ];

  for (const url of rejected) {
    const res = validatePublicHttpUrl(url);
    assert.equal(res.ok, false, `Expected ${url} to be rejected`);
  }
});

test('validatePublicHttpUrl accepts valid public https/http URLs', () => {
  const res = validatePublicHttpUrl('https://lvltrading.com.br/planos?utm=test');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.url.hostname, 'lvltrading.com.br');
  }
});

test('extractReadableTextFromHtml removes scripts/styles and preserves Brazilian pricing tables', () => {
  const html = `
    <!doctype html>
    <html>
      <head>
        <title>LVL Trading &mdash; Planos WDO</title>
        <style>.hidden { display: none; }</style>
        <script>window.__SECRET__ = "ignore";</script>
      </head>
      <body>
        <h1>Planos Mini-D&oacute;lar</h1>
        <table>
          <tr><th>Plano</th><th>Taxa</th><th>Meta</th><th>Drawdown</th></tr>
          <tr><td>Grow</td><td>R$ 560,00</td><td>R$ 1.070,00</td><td>R$ 1.000,00</td></tr>
        </table>
        <svg><path d="M0 0" /></svg>
      </body>
    </html>
  `;

  assert.equal(extractPageTitle(html), 'LVL Trading — Planos WDO');
  const text = extractReadableTextFromHtml(html);
  assert.ok(text.includes('Planos Mini-Dólar'));
  assert.ok(text.includes('Grow | R$ 560,00 | R$ 1.070,00 | R$ 1.000,00'));
  assert.equal(text.includes('__SECRET__'), false);
  assert.equal(text.includes('display: none'), false);
});

test('discoverSameOriginSublinks finds relevant rules/plans pages and skips external or login links', () => {
  const html = `
    <nav>
      <a href="/login">Entrar</a>
      <a href="/regulamento-geral">Regulamento Oficial</a>
      <a href="/duvidas-frequentes">FAQ e Regras de Saque</a>
      <a href="https://outro-site.com.br/regulamento">Externo</a>
      <a href="/arquivos/regras.pdf">Baixar PDF</a>
      <a href="/planos-sem-prazo">Planos Sem Prazo</a>
    </nav>
  `;

  const rulesLinks = discoverSameOriginSublinks(html, 'https://mesaprop.com.br/planos', 'rules', 2);
  assert.deepEqual(rulesLinks, [
    'https://mesaprop.com.br/regulamento-geral',
    'https://mesaprop.com.br/duvidas-frequentes',
  ]);

  const plansLinks = discoverSameOriginSublinks(html, 'https://mesaprop.com.br/', 'plans', 2);
  assert.deepEqual(plansLinks, ['https://mesaprop.com.br/planos-sem-prazo']);
});

test('mergeFirmSources combines catalog plans and saved URLs with planCount and latest date', () => {
  const samplePlans = [
    {
      id: 'lvl-grow',
      firm: 'LVL Trading',
      name: 'Grow',
      asset: 'WDO',
      fee: 560,
      target: 1070,
      drawdown: 1000,
      ddType: 'Estático',
      maxContracts: 5,
      payoutPct: 90,
      sourceUrl: 'https://lvltrading.com.br/planos',
      rulesUrl: 'https://lvltrading.com.br/regulamento',
      reviewedAt: '2026-12-20',
    },
    {
      id: 'lvl-apex',
      firm: 'LVL Trading',
      name: 'Apex',
      asset: 'WDO',
      fee: 688,
      target: 6550,
      drawdown: 7500,
      ddType: 'Estático',
      maxContracts: 50,
      payoutPct: 100,
      sourceUrl: 'https://lvltrading.com.br/planos',
      rulesUrl: 'https://lvltrading.com.br/regulamento',
      reviewedAt: '2026-12-28',
    },
  ] as PropPlan[];

  const merged = mergeFirmSources(samplePlans, [
    {
      firm: 'LVL Trading',
      plansUrl: 'https://lvltrading.com.br/planos-novos',
      rulesUrl: 'https://lvltrading.com.br/regras',
      lastCrawledAt: '2026-12-29',
    },
    {
      firm: 'Mesa Nova',
      plansUrl: 'https://mesanova.com.br/planos',
      rulesUrl: 'https://mesanova.com.br/regulamento',
      lastCrawledAt: '2026-12-27',
    },
  ]);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].firm, 'LVL Trading');
  assert.equal(merged[0].plansUrl, 'https://lvltrading.com.br/planos-novos');
  assert.equal(merged[0].planCount, 2);
  assert.equal(merged[0].lastUpdatedAt, '2026-12-29');
  assert.equal(merged[1].firm, 'Mesa Nova');
  assert.equal(merged[1].planCount, 0);
  assert.equal(merged[1].lastUpdatedAt, '2026-12-27');
});

test('mergeFirmSources collapses multiple sub-regulation paths to the common /regulamento hub', () => {
  const samplePlans = [
    {
      id: 'lvl-start',
      firm: 'LVL Trading',
      name: 'Start',
      asset: 'WDO',
      fee: 330,
      target: 1050,
      drawdown: 1200,
      ddType: 'A Confirmar',
      maxContracts: 10,
      payoutPct: 100,
      sourceUrl: 'https://lvltrading.com.br/planos',
      rulesUrl: 'https://lvltrading.com.br/regulamento/avaliacao',
      reviewedAt: '2026-12-29',
    },
    {
      id: 'lvl-ft-start',
      firm: 'LVL Trading',
      name: 'FastTrack Start',
      asset: 'WDO',
      fee: 490,
      target: 1200,
      drawdown: 1200,
      ddType: 'A Confirmar',
      maxContracts: 10,
      payoutPct: 90,
      sourceUrl: 'https://lvltrading.com.br/planos',
      rulesUrl: 'https://lvltrading.com.br/regulamento/fasttrack',
      reviewedAt: '2026-12-29',
    },
  ] as PropPlan[];

  const merged = mergeFirmSources(samplePlans, []);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].rulesUrl, 'https://lvltrading.com.br/regulamento');
});

