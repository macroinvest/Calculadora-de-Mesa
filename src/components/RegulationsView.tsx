import { useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Pencil, ShieldAlert } from 'lucide-react';
import type { PlanMetrics, PropPlan } from '../types';
import { formatBRL, formatDateBR, safeExternalUrl } from '../lib/format';

interface RegulationsViewProps {
  metricsList: PlanMetrics[];
  onEditPlan: (plan: PropPlan) => void;
}

export function RegulationsView({ metricsList, onEditPlan }: RegulationsViewProps) {
  const [firmFilter, setFirmFilter] = useState('ALL');
  const [onlyAlerts, setOnlyAlerts] = useState(false);

  const firms = useMemo(
    () => Array.from(new Set(metricsList.map((m) => m.plan.firm))).sort(),
    [metricsList],
  );

  const filtered = useMemo(
    () =>
      metricsList.filter((m) => {
        if (firmFilter !== 'ALL' && m.plan.firm !== firmFilter) return false;
        if (onlyAlerts) {
          const hasAlert =
            m.plan.ddType === 'Trailing Intradiário' ||
            (m.plan.redFlags && m.plan.redFlags.length > 0) ||
            m.isReviewStale ||
            m.isPromoExpired;
          if (!hasAlert) return false;
        }
        return true;
      }),
    [metricsList, firmFilter, onlyAlerts],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Matriz de regulamentos e alertas
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Confira tipo de drawdown, consistência, stop diário, prazo de saque e links oficiais antes de comprar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={firmFilter}
            onChange={(e) => setFirmFilter(e.target.value)}
            aria-label="Filtrar regulamentos por mesa"
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Todas as mesas</option>
            {firms.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyAlerts}
              onChange={(e) => setOnlyAlerts(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Só com alertas ou revisão pendente
          </label>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhum regulamento corresponde ao filtro selecionado.
          </div>
        ) : (
          <div className="overflow-x-auto table-scroll">
            <table className="w-full text-sm border-collapse min-w-[1140px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 text-left font-medium">Mesa / Plano</th>
                  <th className="py-3 px-3 text-left font-medium">Drawdown</th>
                  <th className="py-3 px-3 text-right font-medium">Stop diário</th>
                  <th className="py-3 px-3 text-left font-medium">Consistência</th>
                  <th className="py-3 px-3 text-left font-medium">Prazo / Dias mín.</th>
                  <th className="py-3 px-3 text-left font-medium">Notícias / Overnight / Zeragem</th>
                  <th className="py-3 px-3 text-left font-medium">Repasse / Saque</th>
                  <th className="py-3 px-3 text-left font-medium">Alertas & Revisão</th>
                  <th className="py-3 px-3 text-right font-medium">Fontes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((m) => {
                  const p = m.plan;
                  const siteUrl = safeExternalUrl(p.sourceUrl);
                  const rulesUrl = safeExternalUrl(p.rulesUrl);
                  const isTrailing = p.ddType === 'Trailing Intradiário';

                  return (
                    <tr key={p.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {p.firm} — {p.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Limite {p.maxContracts} ct
                          {p.ddBonus ? ` · Base ${formatBRL(p.ddBase, false)} + ${formatBRL(p.ddBonus, false)} bônus` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                            isTrailing
                              ? 'text-red-700 dark:text-red-400'
                              : p.ddType === 'Estático'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : p.ddType === 'A Confirmar'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {isTrailing && <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                          {p.ddType}
                        </span>
                        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatBRL(p.drawdown, false)}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {p.dailyStop ? formatBRL(p.dailyStop, false) : 'N/I'}
                      </td>

                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-[160px]">
                        {p.consistencyRule || 'Confirmar'}
                      </td>

                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        <div>{p.maxDays ? `Até ${p.maxDays} dias` : 'Sem prazo'}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Mín.: {p.minDays ? `${p.minDays} dias` : 'N/I'}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 space-y-0.5 max-w-[180px]">
                        <div>Notícias: {p.newsRule || 'Confirmar'}</div>
                        <div>Overnight: {p.overnightRule || 'Confirmar'}</div>
                        <div>Zeragem: {p.closeTime || 'Confirmar'}</div>
                      </td>

                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        <div className="font-mono tabular-nums font-medium">{p.payoutPct}%</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {p.payoutDays || 'Prazo N/I'}
                        </div>
                        {p.activationFee ? (
                          <div className="text-xs text-amber-700 dark:text-amber-400">
                            Ativação: {formatBRL(p.activationFee, false)}
                          </div>
                        ) : null}
                        {p.cashback ? (
                          <div className="text-xs text-emerald-700 dark:text-emerald-400">
                            Cashback: {formatBRL(p.cashback, false)}
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3 px-3 max-w-[230px] space-y-1">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Revisado em {formatDateBR(p.reviewedAt)}
                          {m.isReviewStale && (
                            <span className="ml-1 font-medium text-amber-700 dark:text-amber-400">
                              · Revisar ({m.reviewAgeDays}d)
                            </span>
                          )}
                          {m.isPromoExpired && (
                            <span className="ml-1 font-medium text-red-700 dark:text-red-400">
                              · Promo vencida
                            </span>
                          )}
                        </div>
                        {p.redFlags && p.redFlags.length > 0 ? (
                          <ul className="space-y-0.5 text-xs text-amber-800 dark:text-amber-300">
                            {p.redFlags.map((flag, i) => (
                              <li key={i} className="flex items-start gap-1">
                                <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                                <span>{flag}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-xs text-emerald-700 dark:text-emerald-400">
                            Sem alertas cadastrados
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div className="flex flex-col items-end gap-1">
                          {siteUrl && (
                            <a
                              href={siteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                            >
                              Site <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          )}
                          {rulesUrl && (
                            <a
                              href={rulesUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap"
                            >
                              Regulamento <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditPlan(p)}
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 mt-1 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
