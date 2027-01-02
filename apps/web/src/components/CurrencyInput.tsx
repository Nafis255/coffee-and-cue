import type React from 'react';
import { useRef } from 'react';

interface CurrencyInputProps {
  id?: string;
  value: string;
  onValueChange: (digits: string) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
  prefix?: string;
  maxDigits?: number;
}

/**
 * Normalizes user-typed or pasted Rupiah strings into clean integer digits:
 * - Strips Indonesian decimal suffixes (`Rp 28.000,00` -> `28000`) and 1-2 digit dot decimals (`28000.50` -> `28000`)
 * - Preserves 3-digit thousand groups (`28.000` -> `28000`)
 * - Strips leading zeros (`0035000` -> `35000`) and caps length (default 12 digits = up to Rp 999.999.999.999)
 */
export function sanitizeCurrencyDigits(raw: string, maxDigits = 12): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let normalized = trimmed.replace(/,\d*$/, '');
  if (!trimmed.includes(',')) {
    normalized = normalized.replace(/\.\d{1,2}$/, '');
  }
  const digits = normalized.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return '';
  return digits.slice(0, Math.max(1, maxDigits));
}

export function formatRupiahDigits(raw: string, maxDigits = 12): string {
  const digits = sanitizeCurrencyDigits(raw, maxDigits);
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function caretPositionForDigitIndex(formatted: string, targetDigitCount: number): number {
  if (targetDigitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    if (formatted[i]! >= '0' && formatted[i]! <= '9') {
      seen += 1;
      if (seen >= targetDigitCount) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

/**
 * Unified Rupiah currency input that auto-formats thousands with dots (`28.000`),
 * safely normalizes pasted decimals, enforces safe integer bounds, and preserves caret position.
 */
export function CurrencyInput({
  id,
  value,
  onValueChange,
  placeholder = '0',
  disabled = false,
  required = false,
  ariaLabel,
  className = '',
  prefix,
  maxDigits = 12,
}: CurrencyInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const display = formatRupiahDigits(value, maxDigits);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value;
    const caret = e.target.selectionStart ?? rawValue.length;
    const rawBeforeCaret = rawValue.slice(0, caret);
    const digitsBeforeCaret = rawBeforeCaret.replace(/\D/g, '').length;
    const hadLeadingZerosStripped =
      /^0+\d/.test(rawBeforeCaret.replace(/\D/g, '')) && digitsBeforeCaret > 1;
    const cleaned = sanitizeCurrencyDigits(rawValue, maxDigits);
    const nextFormatted = formatRupiahDigits(cleaned, maxDigits);
    onValueChange(cleaned);

    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el || document.activeElement !== el) return;
        const nextPos = hadLeadingZerosStripped
          ? nextFormatted.length
          : caretPositionForDigitIndex(nextFormatted, Math.min(digitsBeforeCaret, cleaned.length));
        try {
          el.setSelectionRange(nextPos, nextPos);
        } catch {
          // Ignore selection errors on unsupported input environments
        }
      });
    }
  };

  if (prefix) {
    return (
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 text-xs font-bold text-[#5e4d41]"
        >
          {prefix}
        </span>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          value={display}
          onChange={handleChange}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          aria-label={ariaLabel}
          className={`${className} pl-10`}
        />
      </div>
    );
  }

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode="numeric"
      value={display}
      onChange={handleChange}
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      aria-label={ariaLabel}
      className={className}
    />
  );
}
