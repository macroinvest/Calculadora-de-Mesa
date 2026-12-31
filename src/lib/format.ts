const BRL_2 = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const BRL_0 = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const NUM_FORMATTERS = new Map<number, Intl.NumberFormat>();

function getNumberFormatter(decimals: number): Intl.NumberFormat {
  let fmt = NUM_FORMATTERS.get(decimals);
  if (!fmt) {
    fmt = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    NUM_FORMATTERS.set(decimals, fmt);
  }
  return fmt;
}

export function formatBRL(value: number | null | undefined, showDecimals = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/I';
  return (showDecimals ? BRL_2 : BRL_0).format(value);
}

export function formatNumber(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/I';
  return getNumberFormatter(decimals).format(value);
}

export function formatPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/I';
  return `${getNumberFormatter(decimals).format(value)}%`;
}

export function formatPts(value: number | null | undefined, asset: 'WDO' | 'WIN' | 'CUSTOM'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/I';
  const decimals = asset === 'WIN' ? 0 : 1;
  return `${formatNumber(value, decimals)} pts`;
}

export function formatDateBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getTodayLocalIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function safeExternalUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function slugifyPlanId(firm: string, name: string): string {
  const raw = `${firm}-${name}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return raw || `plano-${Date.now()}`;
}
