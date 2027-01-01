import React from 'react';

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
}

function formatRupiahDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Unified Rupiah currency input that auto-formats thousands with dots (`28.000`)
 * while keeping clean digit-only state for validation and API submission.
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
}: CurrencyInputProps) {
  const display = formatRupiahDigits(value);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    onValueChange(cleaned);
  };

  if (prefix) {
    return (
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 text-xs font-semibold text-[#5e4d41]"
        >
          {prefix}
        </span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={display}
          onChange={handleChange}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          aria-label={ariaLabel}
          className={`pl-9 ${className}`}
        />
      </div>
    );
  }

  return (
    <input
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
