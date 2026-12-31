import { useEffect, useState } from 'react';

interface NumericInputProps {
  id?: string;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  className?: string;
  placeholder?: string;
  'aria-label'?: string;
}

function formatInputValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(value).replace('.', ',');
}

function parseLocaleNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Controlled numeric input that lets users freely clear or type multi-digit
 * values (e.g. "65" or "30") without clamping mid-keystroke.
 */
export function NumericInput({
  id,
  value,
  onChange,
  min,
  max,
  step,
  integer = false,
  className,
  placeholder,
  'aria-label': ariaLabel,
}: NumericInputProps) {
  const [draft, setDraft] = useState<string>(() => formatInputValue(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatInputValue(value));
    }
  }, [value, focused]);

  const clamp = (n: number): number => {
    let next = integer ? Math.round(n) : n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return next;
  };

  const commit = (raw: string) => {
    const parsed = parseLocaleNumber(raw);
    if (parsed === null) {
      setDraft(formatInputValue(value));
      return;
    }
    const clamped = clamp(parsed);
    if (clamped !== value) {
      onChange(clamped);
    }
    setDraft(formatInputValue(clamped));
  };

  return (
    <input
      id={id}
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      data-step={step}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const nextRaw = e.target.value;
        if (!/^-?\d*(?:[.,]\d*)?$/.test(nextRaw)) return;
        setDraft(nextRaw);
        const parsed = parseLocaleNumber(nextRaw);
        if (parsed === null) return;
        const withinMin = min === undefined || parsed >= min;
        const withinMax = max === undefined || parsed <= max;
        if (withinMin && withinMax) {
          const committed = integer ? Math.round(parsed) : parsed;
          if (committed !== value) {
            onChange(committed);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = (step ?? 1) * (e.key === 'ArrowUp' ? 1 : -1);
          const base = parseLocaleNumber(draft) ?? value;
          const next = clamp(Number((base + delta).toFixed(4)));
          if (next !== value) {
            onChange(next);
          }
          setDraft(formatInputValue(next));
        }
      }}
      className={className}
    />
  );
}
