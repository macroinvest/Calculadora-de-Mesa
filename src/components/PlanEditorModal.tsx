import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AssetCode, DrawdownType, PropPlan } from '../types';
import { slugifyPlanId } from '../lib/format';

interface PlanEditorModalProps {
  open: boolean;
  initialPlan: PropPlan | null;
  onClose: () => void;
  onSave: (plan: PropPlan) => void;
}

const EMPTY_FORM = {
  firm: '',
  name: '',
  category: '',
  asset: 'WDO' as AssetCode,
  fee: '',
  feeFull: '',
  coupon: '',
  discountLabel: '',
  promoExpiresAt: '',
  activationFee: '',
  cashback: '',
  target: '',
  drawdown: '',
  ddType: 'A Confirmar' as DrawdownType,
  dailyStop: '',
  maxContracts: '10',
  minDays: '',
  maxDays: '',
  consistencyRule: '',
  newsRule: '',
  overnightRule: '',
  closeTime: '',
  payoutPct: '90',
  payoutDays: '',
  sourceUrl: '',
  rulesUrl: '',
  notes: '',
  redFlagsText: '',
  isEstimate: false,
};

export function PlanEditorModal({ open, initialPlan, onClose, onSave }: PlanEditorModalProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialPlan) {
      setForm({
        firm: initialPlan.firm,
        name: initialPlan.name,
        category: initialPlan.category ?? '',
        asset: initialPlan.asset,
        fee: initialPlan.fee !== null && initialPlan.fee !== undefined ? String(initialPlan.fee) : '',
        feeFull: initialPlan.feeFull !== null && initialPlan.feeFull !== undefined ? String(initialPlan.feeFull) : '',
        coupon: initialPlan.coupon ?? '',
        discountLabel: initialPlan.discountLabel ?? '',
        promoExpiresAt: initialPlan.promoExpiresAt ?? '',
        activationFee:
          initialPlan.activationFee !== null && initialPlan.activationFee !== undefined
            ? String(initialPlan.activationFee)
            : '',
        cashback:
          initialPlan.cashback !== null && initialPlan.cashback !== undefined
            ? String(initialPlan.cashback)
            : '',
        target: String(initialPlan.target),
        drawdown: String(initialPlan.drawdown),
        ddType: initialPlan.ddType,
        dailyStop:
          initialPlan.dailyStop !== null && initialPlan.dailyStop !== undefined
            ? String(initialPlan.dailyStop)
            : '',
        maxContracts: String(initialPlan.maxContracts),
        minDays:
          initialPlan.minDays !== null && initialPlan.minDays !== undefined
            ? String(initialPlan.minDays)
            : '',
        maxDays:
          initialPlan.maxDays !== null && initialPlan.maxDays !== undefined
            ? String(initialPlan.maxDays)
            : '',
        consistencyRule: initialPlan.consistencyRule ?? '',
        newsRule: initialPlan.newsRule ?? '',
        overnightRule: initialPlan.overnightRule ?? '',
        closeTime: initialPlan.closeTime ?? '',
        payoutPct: String(initialPlan.payoutPct),
        payoutDays: initialPlan.payoutDays ?? '',
        sourceUrl: initialPlan.sourceUrl ?? '',
        rulesUrl: initialPlan.rulesUrl ?? '',
        notes: initialPlan.notes ?? '',
        redFlagsText: (initialPlan.redFlags ?? []).join('\n'),
        isEstimate: Boolean(initialPlan.isEstimate),
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, initialPlan]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const numOrNull = (val: string): number | null => {
    const trimmed = val.trim().replace(',', '.');
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const firm = form.firm.trim();
    const name = form.name.trim();
    const target = numOrNull(form.target);
    const drawdown = numOrNull(form.drawdown);
    const maxContracts = Math.max(1, Math.round(numOrNull(form.maxContracts) ?? 1));
    const payoutPct = Math.min(100, Math.max(0, numOrNull(form.payoutPct) ?? 90));

    if (!firm || !name) {
      setError('Preencha o nome da mesa e o nome do plano.');
      return;
    }
    if (!target || target <= 0 || !drawdown || drawdown <= 0) {
      setError('Meta e Drawdown precisam ser valores positivos.');
      return;
    }

    const plan: PropPlan = {
      id: initialPlan?.id ?? `${slugifyPlanId(firm, name)}-${Date.now().toString(36)}`,
      firm,
      name,
      category: form.category.trim() || undefined,
      asset: form.asset,
      fee: numOrNull(form.fee),
      feeFull: numOrNull(form.feeFull),
      coupon: form.coupon.trim() || undefined,
      discountLabel: form.discountLabel.trim() || undefined,
      promoExpiresAt: form.promoExpiresAt.trim() || undefined,
      activationFee: numOrNull(form.activationFee),
      cashback: numOrNull(form.cashback),
      target,
      drawdown,
      ddType: form.ddType,
      dailyStop: numOrNull(form.dailyStop),
      maxContracts,
      minDays: numOrNull(form.minDays),
      maxDays: numOrNull(form.maxDays),
      consistencyRule: form.consistencyRule.trim() || undefined,
      newsRule: form.newsRule.trim() || undefined,
      overnightRule: form.overnightRule.trim() || undefined,
      closeTime: form.closeTime.trim() || undefined,
      payoutPct,
      payoutDays: form.payoutDays.trim() || undefined,
      sourceUrl: form.sourceUrl.trim() || undefined,
      rulesUrl: form.rulesUrl.trim() || undefined,
      reviewedAt: new Date().toISOString().slice(0, 10),
      notes: form.notes.trim() || undefined,
      redFlags: form.redFlagsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      isEstimate: form.isEstimate,
      ddBase: initialPlan?.ddBase,
      ddBonus: initialPlan?.ddBonus,
    };

    onSave(plan);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-editor-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="plan-editor-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {initialPlan ? `Editar: ${initialPlan.firm} — ${initialPlan.name}` : 'Novo plano de mesa proprietária'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor de plano"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div role="alert" className="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Mesa *</span>
              <input
                type="text"
                required
                value={form.firm}
                onChange={(e) => setForm({ ...form, firm: e.target.value })}
                placeholder="Ex: LVL Trading"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Plano *</span>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ex: Growth"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Categoria</span>
              <input
                type="text"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Sem Prazo, Direto..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Ativo</span>
              <select
                value={form.asset}
                onChange={(e) => setForm({ ...form, asset: e.target.value as AssetCode })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="WDO">WDO / Dólar Futuro / B3</option>
                <option value="WIN">WIN / Mini-Índice / B3</option>
                <option value="CUSTOM">Personalizado</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Meta (R$) *</span>
              <input
                type="number"
                required
                step="0.01"
                value={form.target}
                onChange={(e) => setForm({ ...form, target: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Drawdown (R$) *</span>
              <input
                type="number"
                required
                step="0.01"
                value={form.drawdown}
                onChange={(e) => setForm({ ...form, drawdown: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Taxa promo (R$)</span>
              <input
                type="number"
                step="0.01"
                value={form.fee}
                onChange={(e) => setForm({ ...form, fee: e.target.value })}
                placeholder="Vazio = N/I"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Taxa cheia (R$)</span>
              <input
                type="number"
                step="0.01"
                value={form.feeFull}
                onChange={(e) => setForm({ ...form, feeFull: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Tipo Drawdown</span>
              <select
                value={form.ddType}
                onChange={(e) => setForm({ ...form, ddType: e.target.value as DrawdownType })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Estático">Estático</option>
                <option value="EOD (Fim do Dia)">EOD (Fim do Dia)</option>
                <option value="Trailing Intradiário">Trailing Intradiário</option>
                <option value="A Confirmar">A Confirmar</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Stop diário mesa</span>
              <input
                type="number"
                step="0.01"
                value={form.dailyStop}
                onChange={(e) => setForm({ ...form, dailyStop: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Limite contratos</span>
              <input
                type="number"
                min={1}
                value={form.maxContracts}
                onChange={(e) => setForm({ ...form, maxContracts: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Repasse (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.payoutPct}
                onChange={(e) => setForm({ ...form, payoutPct: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Cupom</span>
              <input
                type="text"
                value={form.coupon}
                onChange={(e) => setForm({ ...form, coupon: e.target.value })}
                placeholder="VIRADA65"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Validade promo</span>
              <input
                type="date"
                value={form.promoExpiresAt}
                onChange={(e) => setForm({ ...form, promoExpiresAt: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Dias mínimos</span>
              <input
                type="number"
                value={form.minDays}
                onChange={(e) => setForm({ ...form, minDays: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Prazo máx. (dias)</span>
              <input
                type="number"
                value={form.maxDays}
                onChange={(e) => setForm({ ...form, maxDays: e.target.value })}
                placeholder="Vazio = sem prazo"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Consistência</span>
              <input
                type="text"
                value={form.consistencyRule}
                onChange={(e) => setForm({ ...form, consistencyRule: e.target.value })}
                placeholder="Ex: Sem regra / 30%"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Notícias</span>
              <input
                type="text"
                value={form.newsRule}
                onChange={(e) => setForm({ ...form, newsRule: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Zeragem / Overnight</span>
              <input
                type="text"
                value={form.closeTime}
                onChange={(e) => setForm({ ...form, closeTime: e.target.value })}
                placeholder="17:45"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Link da página de planos</span>
              <input
                type="url"
                value={form.sourceUrl}
                onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Link do regulamento</span>
              <input
                type="url"
                value={form.rulesUrl}
                onChange={(e) => setForm({ ...form, rulesUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
              Alertas / letras miúdas (1 por linha)
            </span>
            <textarea
              rows={2}
              value={form.redFlagsText}
              onChange={(e) => setForm({ ...form, redFlagsText: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </label>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isEstimate}
              onChange={(e) => setForm({ ...form, isEstimate: e.target.checked })}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Marcar como &ldquo;A confirmar no regulamento oficial&rdquo;
          </label>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
          >
            Salvar plano
          </button>
        </div>
      </form>
    </div>
  );
}
