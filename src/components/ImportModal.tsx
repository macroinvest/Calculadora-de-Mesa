import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import type { ExtractedPlanDraft, PropPlan, TraderProfile } from '../types';
import { EXTERNAL_AI_PROMPT, parseImportJsonApi } from '../lib/api';
import { formatBRL } from '../lib/format';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  existingPlans: PropPlan[];
  profile: TraderProfile;
  onApply: (drafts: ExtractedPlanDraft[], winRatePct: number, payoff: number) => void;
}

interface AttachedImage {
  id: string;
  name: string;
  mimeType: string;
  data: string; // base64 without prefix
  previewUrl: string;
}

export function ImportModal({
  open,
  onClose,
  existingPlans,
  profile,
  onApply,
}: ImportModalProps) {
  const [mode, setMode] = useState<'auto' | 'json'>('auto');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [winRatePct, setWinRatePct] = useState(profile.winRatePct);
  const [payoff, setPayoff] = useState(profile.payoff);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<ExtractedPlanDraft[]>([]);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (open) {
      setWinRatePct(profile.winRatePct);
      setPayoff(profile.payoff);
      setError(null);
      setWarnings([]);
    }
  }, [open, profile.winRatePct, profile.payoff]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const allowed = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 4);
    for (const file of allowed) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const match = result.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) return;
        setImages((prev) =>
          prev.length >= 4
            ? prev
            : [
                ...prev,
                {
                  id: `${Date.now()}-${Math.random()}`,
                  name: file.name || 'print.png',
                  mimeType: match[1],
                  data: match[2],
                  previewUrl: result,
                },
              ],
        );
      };
      reader.readAsDataURL(file);
    }
  }, []);

  useEffect(() => {
    if (!open || mode !== 'auto') return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.files;
      if (items && items.length > 0) {
        addFiles(items);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, mode, addFiles]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleExtract = async () => {
    setError(null);
    setWarnings([]);
    setDrafts([]);

    if (!url.trim() && !text.trim() && images.length === 0) {
      setError('Cole um print (Ctrl+V), envie uma imagem, cole o texto do regulamento ou informe uma URL.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim() || undefined,
          text: text.trim() || undefined,
          images: images.map((i) => ({ data: i.data, mimeType: i.mimeType })),
          existingPlans,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Falha ao extrair os dados da mesa.');
      }
      const normalized = Array.isArray(data?.plans) ? (data.plans as ExtractedPlanDraft[]) : [];
      if (normalized.length === 0) {
        setError('Nenhum plano completo (mesa, nome, meta e drawdown) foi identificado. Tente um print mais nítido ou cole o texto da tabela.');
        return;
      }
      setDrafts(normalized);
      if (Array.isArray(data?.warnings)) {
        setWarnings(data.warnings.map(String));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado ao processar.');
    } finally {
      setLoading(false);
    }
  };

  const handleParseJson = async () => {
    setError(null);
    setDrafts([]);
    if (!jsonInput.trim()) {
      setError('Cole o JSON retornado pela sua IA.');
      return;
    }
    setLoading(true);
    try {
      const normalized = await parseImportJsonApi(jsonInput, existingPlans);
      setDrafts(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON inválido.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(EXTERNAL_AI_PROMPT);
      setCopiedPrompt(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPrompt(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie o prompt manualmente.');
    }
  };

  const handleConfirm = () => {
    if (drafts.length === 0) return;
    onApply(drafts, winRatePct, payoff);
    setDrafts([]);
    setImages([]);
    setText('');
    setUrl('');
    setJsonInput('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="import-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Importar ou atualizar planos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Planos com mesma mesa + nome são atualizados automaticamente sem duplicar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de importação"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Mode Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('auto');
                setError(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'auto'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Print, texto ou URL (automático)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('json');
                setError(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'json'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Colar JSON manual
            </button>
          </div>

          {/* Trader Win Rate / Payoff inputs (explicit requirement!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sua taxa de assertividade (%)
              </span>
              <input
                type="number"
                min={10}
                max={95}
                value={winRatePct}
                onChange={(e) => setWinRatePct(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payoff padrão (Gain : 1)
              </span>
              <input
                type="number"
                min={0.5}
                max={5}
                step={0.1}
                value={payoff}
                onChange={(e) => setPayoff(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </label>
          </div>

          {mode === 'auto' ? (
            <div className="space-y-4">
              {/* Screenshot Drop / Paste zone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
                }}
                className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center space-y-3"
              >
                <div className="flex flex-col items-center gap-2">
                  <ImagePlus className="w-6 h-6 text-slate-400" aria-hidden="true" />
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    Arraste prints da página de planos/cupons, pressione <kbd className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 dark:bg-slate-800 rounded">Ctrl+V</kbd> ou selecione arquivos
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Selecionar imagens ({images.length}/4)
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={(e) => {
                      if (e.target.files) addFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {images.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                    {images.map((img) => (
                      <div key={img.id} className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                        <img
                          src={img.previewUrl}
                          alt={`Print anexado ${img.name}`}
                          className="w-full h-20 object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <button
                          type="button"
                          onClick={() => setImages((prev) => prev.filter((x) => x.id !== img.id))}
                          aria-label={`Remover print ${img.name}`}
                          className="absolute top-1 right-1 p-1 rounded bg-slate-900/80 text-white hover:bg-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  URL da página da mesa ou regulamento (opcional)
                </span>
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://lvltrading.com.br/planos"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Texto do regulamento ou tabela copiada (opcional)
                </span>
                <textarea
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Cole aqui o texto copiado da página de planos, cupons ou PDF do regulamento..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>

              <button
                type="button"
                disabled={loading}
                onClick={handleExtract}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {loading ? 'Lendo planos e regras...' : 'Extrair planos e regras'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Copie o prompt, envie junto com o print/regulamento na sua IA preferida e cole o JSON abaixo.
                </p>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      Prompt copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copiar prompt
                    </>
                  )}
                </button>
              </div>

              <textarea
                rows={7}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='{ "plans": [ { "firm": "LVL Trading", "name": "Start", "fee": 330, "target": 1050, "drawdown": 1200 } ] }'
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />

              <button
                type="button"
                onClick={handleParseJson}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
              >
                Validar JSON e pré-visualizar
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-300">
              {error}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="px-4 py-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              {warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}

          {/* Preview extracted drafts */}
          {drafts.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pré-visualização ({drafts.length} {drafts.length === 1 ? 'plano encontrado' : 'planos encontrados'})
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3 text-left font-medium">Ação</th>
                      <th className="py-2 px-3 text-left font-medium">Mesa / Plano</th>
                      <th className="py-2 px-3 text-right font-medium">Taxa</th>
                      <th className="py-2 px-3 text-right font-medium">Meta</th>
                      <th className="py-2 px-3 text-right font-medium">Drawdown</th>
                      <th className="py-2 px-3 text-left font-medium">Tipo DD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {drafts.map((d, i) => {
                      const isUpdate = Boolean(d.isExistingMatch);
                      return (
                        <tr key={i}>
                          <td className={`py-2 px-3 font-medium ${isUpdate ? 'text-teal-700 dark:text-teal-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                            {isUpdate ? 'Atualizar' : 'Novo'}
                          </td>
                          <td className="py-2 px-3 text-slate-900 dark:text-slate-100">
                            {d.firm} — {d.name}
                            {d.coupon && <span className="ml-1 text-slate-500">({d.coupon})</span>}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatBRL(d.fee)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatBRL(d.target, false)}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{formatBRL(d.drawdown, false)}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{d.ddType || 'A Confirmar'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={drafts.length === 0}
            onClick={handleConfirm}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-40 cursor-pointer"
          >
            Aplicar {drafts.length > 0 ? `${drafts.length} plano(s)` : ''} ao catálogo
          </button>
        </div>
      </div>
    </div>
  );
}
