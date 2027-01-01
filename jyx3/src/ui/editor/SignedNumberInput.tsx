import React, { useEffect, useState } from 'react';

const VALID_DRAFT_RE = /^-?\d*(?:\.\d*)?$/;
const INCOMPLETE_DRAFT_SET = new Set(['', '-', '.', '-.', '-0', '-0.']);

function normalizeMinus(raw: string): string {
  return raw.replace(/[\uFF0D\u2212]/g, '-').trim();
}

export function normalizeZero(n: number): number {
  return Object.is(n, -0) || Math.abs(n) === 0 ? 0 : n;
}

export function clampRounded(n: number, min: number, max: number, precision = 3): number {
  const clamped = Math.max(min, Math.min(max, n));
  const factor = 10 ** precision;
  return normalizeZero(Math.round(clamped * factor) / factor);
}

/**
 * Validates and parses a user draft string while typing.
 * Returns:
 *  - `null` if the string contains disallowed characters (caller should ignore the keystroke)
 *  - `{ draft, value: undefined }` for valid intermediate typing states (`""`, `"-"`, `"-."`, `"-0"`, `"12."`)
 *  - `{ draft, value: clamped }` when the draft represents a complete finite number
 */
export function parseSignedAngleDraft(
  raw: string,
  min = -180,
  max = 180,
  precision = 3
): { draft: string; value?: number } | null {
  const normalized = normalizeMinus(raw);
  if (!VALID_DRAFT_RE.test(normalized)) return null;
  if (INCOMPLETE_DRAFT_SET.has(normalized) || normalized.endsWith('.')) {
    return { draft: normalized, value: undefined };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { draft: normalized, value: undefined };
  }
  return { draft: normalized, value: clampRounded(num, min, max, precision) };
}

/**
 * Commits a draft string on blur or Enter.
 * Empty or incomplete drafts (`""`, `"-"`, `"."`, `"-."`) clear to `undefined` when `allowEmpty` is true,
 * otherwise normalize to `clampRounded(fallback, min, max, precision)`.
 */
export function commitSignedAngleDraft(
  raw: string,
  min = -180,
  max = 180,
  fallback = 0,
  allowEmpty = false,
  precision = 3
): { draft: string; value: number | undefined } {
  const normalized = normalizeMinus(raw);
  if (!normalized || normalized === '-' || normalized === '.' || normalized === '-.') {
    if (allowEmpty) return { draft: '', value: undefined };
    const v = clampRounded(fallback, min, max, precision);
    return { draft: String(v), value: v };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    if (allowEmpty) return { draft: '', value: undefined };
    const v = clampRounded(fallback, min, max, precision);
    return { draft: String(v), value: v };
  }
  const v = clampRounded(num, min, max, precision);
  return { draft: String(v), value: v };
}

export interface SignedNumberInputProps {
  value: number | undefined;
  onChange: (next: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  allowEmpty?: boolean;
  emptyFallback?: number;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}

/**
 * Text-based signed numeric input (`inputMode="decimal"`) that preserves intermediate states
 * such as `"-"`, `"-0"`, and `"12."` while typing (avoiding Chromium's controlled `<input type="number">`
 * swallowing minus signs).
 */
export const SignedNumberInput: React.FC<SignedNumberInputProps> = ({
  value,
  onChange,
  min = -180,
  max = 180,
  step = 1,
  precision = 2,
  allowEmpty = false,
  emptyFallback = 0,
  placeholder,
  className,
  'aria-label': ariaLabel,
  'data-testid': dataTestId,
}) => {
  const format = (v: number | undefined) =>
    v === undefined || !Number.isFinite(v) ? '' : String(clampRounded(v, min, max, precision));

  const [draft, setDraft] = useState(() => format(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(format(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, min, max, precision]);

  const commit = () => {
    const res = commitSignedAngleDraft(draft, min, max, emptyFallback, allowEmpty, precision);
    setDraft(res.draft);
    onChange(res.value);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={dataTestId}
      className={className}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onChange={(e) => {
        const parsed = parseSignedAngleDraft(e.target.value, min, max, precision);
        if (!parsed) return;
        setDraft(parsed.draft);
        if (parsed.value !== undefined) {
          onChange(parsed.value);
        } else if (allowEmpty && parsed.draft === '') {
          onChange(undefined);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(format(value));
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 1 : -1;
          const mult = e.shiftKey ? 5 : e.altKey ? 0.1 : 1;
          const base = Number(normalizeMinus(draft));
          const cur = Number.isFinite(base) ? base : value ?? 0;
          const next = clampRounded(cur + dir * step * mult, min, max, precision);
          setDraft(String(next));
          onChange(next);
        }
      }}
    />
  );
};
