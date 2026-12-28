import React from 'react';

/**
 * Strips non-digit characters and normalizes leading zeros for Rupiah integer strings.
 */
export function parseRupiahDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

/**
 * Formats an integer Rupiah value (or digit string) with Indonesian thousand separators.
 * Example: "58866332" -> "58.866.332", 25000 -> "25.000", "" -> "".
 */
export function formatRupiahDigits(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const str = typeof value === 'number' ? String(Math.max(0, Math.round(value))) : parseRupiahDigits(value);
  if (!str) return '';
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export interface RupiahInputProps {
  value: string | number;
  onValueChange: (rawDigits: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  className?: string;
  inputClassName?: string;
  align?: 'left' | 'right';
}

export function RupiahInput({
  value,
  onValueChange,
  placeholder = '0',
  required = false,
  disabled = false,
  id,
  name,
  'aria-label': ariaLabel,
  className = '',
  inputClassName = '',
  align = 'left',
}: RupiahInputProps) {
  const formatted = formatRupiahDigits(value);

  return (
    <div className={`relative flex items-center w-full min-w-0 ${className}`}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3 text-xs font-bold text-slate-500 select-none"
      >
        Rp
      </span>
      <input
        id={id}
        name={name}
        aria-label={ariaLabel}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={formatted}
        placeholder={placeholder}
        onChange={(e) => onValueChange(parseRupiahDigits(e.target.value))}
        className={`w-full min-w-0 rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/30 focus:border-brand-primary ${
          align === 'right' ? 'text-right' : 'text-left'
        } ${inputClassName}`}
      />
    </div>
  );
}
