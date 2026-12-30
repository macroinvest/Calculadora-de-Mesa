import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { DailyCatalogService } from './dailyRefresh';

const PUBLIC_CATALOG = path.resolve(process.cwd(), 'public', 'planos.json');

describe('Serviço de atualização diária do catálogo (server/dailyRefresh.ts)', () => {
  it('carrega todos os 81 planos e 5 mesas oficiais de public/planos.json sem IDs duplicados', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-daily-test-'));
    try {
      const svc = new DailyCatalogService({
        baseCatalogPath: PUBLIC_CATALOG,
        fallbackCatalogPath: PUBLIC_CATALOG,
        cacheDir: tmpDir,
        aiConfigured: true,
      });

      const response = svc.getCatalogResponse();
      assert.equal(response.schemaVersion, 5);
      assert.equal(response.plans.length, 81);
      assert.equal(response.firmSources.length, 5);

      const ids = new Set(response.plans.map((p) => p.id));
      assert.equal(ids.size, response.plans.length, 'IDs de planos devem ser únicos');

      const firmNames = response.firmSources.map((f) => f.firm).sort();
      assert.deepEqual(firmNames, ['5PI', 'Euroinvest', 'LVL Trading', 'MIDE', 'Zero7']);
      assert.equal(response.dailySync.intervalHours, 24);
      assert.equal(response.dailySync.firmsTotal, 5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('atualiza planos quando uma mesa responde e preserva intactas as mesas que falharem', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-daily-refresh-'));
    try {
      const svc = new DailyCatalogService({
        baseCatalogPath: PUBLIC_CATALOG,
        fallbackCatalogPath: PUBLIC_CATALOG,
        cacheDir: tmpDir,
        aiConfigured: true,
      });

      const status = await svc.refreshAllFirms(async (firm) => {
        if (firm.firm === 'Zero7') {
          return {
            ok: true,
            drafts: [
              {
                firm: 'Zero7',
                name: 'Trainee',
                asset: 'WDO',
                fee: 279,
                target: 1000,
                drawdown: 1000,
                ddType: 'Estático',
                maxContracts: 3,
                payoutPct: 90,
              },
            ],
            message: '1 plano atualizado.',
          };
        }
        return { ok: false, drafts: [], message: 'Site indisponível no teste.' };
      });

      assert.equal(status.running, false);
      assert.equal(status.firmsTotal, 5);
      assert.equal(status.firmsUpdated, 1);
      assert.equal(status.plansUpdated, 1);
      assert.ok(status.lastRunAt);

      const refreshed = svc.getCatalogResponse();
      assert.equal(refreshed.plans.length, 81);
      const zero7Trainee = refreshed.plans.find((p) => p.firm === 'Zero7' && p.name === 'Trainee');
      assert.equal(zero7Trainee?.fee, 279);
      assert.equal(fs.existsSync(path.join(tmpDir, 'daily-catalog-cache.json')), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('atualiza aiConfigured dinamicamente sem expor nome de variável e respeita timeout por mesa', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-daily-timeout-'));
    let aiReady = false;
    try {
      const svc = new DailyCatalogService({
        baseCatalogPath: PUBLIC_CATALOG,
        fallbackCatalogPath: PUBLIC_CATALOG,
        cacheDir: tmpDir,
        isAiConfigured: () => aiReady,
        firmTimeoutMs: 40,
      });

      const offlineStatus = svc.getStatus();
      assert.equal(offlineStatus.aiConfigured, false);
      assert.equal(offlineStatus.lastMessage.includes('GEMINI_API_KEY'), false);

      aiReady = true;
      const onlineStatus = svc.getStatus();
      assert.equal(onlineStatus.aiConfigured, true);

      const finalStatus = await svc.refreshAllFirms(async (firm) => {
        if (firm.firm === '5PI') {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return { ok: false, drafts: [], message: 'Sem alterações.' };
      });

      assert.equal(finalStatus.running, false);
      const fivePi = finalStatus.firmResults.find((r) => r.firm === '5PI');
      assert.equal(fivePi?.ok, false);
      assert.match(fivePi?.message ?? '', /Tempo limite/i);
      assert.equal(finalStatus.firmResults.length, 5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
