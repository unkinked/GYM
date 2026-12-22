import React from 'react';
import { useAppStore } from '@/state/useAppStore';
import { parseDecimal } from '@/utils/numbers';
import { useDraft } from '@/utils/useDraft';

interface SetNumberInputProps {
  label: string;
  value: number | null;
  max: number;
  integer?: boolean;
  placeholder?: string;
  className?: string;
  onSave: (value: number | null) => void;
}

/** Casilla numérica de la tabla de series: admite coma decimal y no guarda valores imposibles. */
export const SetNumberInput: React.FC<SetNumberInputProps> = ({ label, value, max, integer, placeholder, className = '', onSave }) => {
  const showToast = useAppStore((s) => s.showToast);
  const read = (text: string): number | null | undefined => {
    if (!text.trim()) return null;
    const n = parseDecimal(text);
    return n === null || n < 0 || n > max || (integer && !Number.isInteger(n)) ? undefined : n;
  };
  const draft = useDraft(value === null ? '' : String(value), (text) => {
    const n = read(text);
    if (n === undefined) return false;
    if (n !== value) onSave(n);
    return true;
  });
  const invalid = read(draft.value) === undefined;
  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      aria-label={label}
      aria-invalid={invalid}
      placeholder={placeholder}
      {...draft}
      onBlur={() => {
        if (invalid) showToast(`${label}: escribe un número${integer ? ' entero' : ''} de 0 a ${max}.`, 'warning');
        draft.onBlur();
      }}
      className={`${className} ${invalid ? '!border-[#FF5C65] !text-[#FF5C65]' : ''}`}
    />
  );
};
