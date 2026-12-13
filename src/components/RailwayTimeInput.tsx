import React from 'react';
import { Clock } from 'lucide-react';

export const RAILWAY_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidRailwayTime(value: string): boolean {
  return RAILWAY_TIME_REGEX.test(value.trim());
}

export function normalizeRailwayTime(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 4) {
    return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
  }
  const colonMatch = raw.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (colonMatch) {
    const h = colonMatch[1].padStart(2, '0');
    const m = colonMatch[2].padStart(2, '0');
    return `${h}:${m}`;
  }
  return raw.trim();
}

interface RailwayTimeInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  compact?: boolean;
}

export const RailwayTimeInput: React.FC<RailwayTimeInputProps> = ({
  id,
  value,
  onChange,
  disabled = false,
  hasError = false,
  compact = false,
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Allow user to backspace freely
    if (raw.length < value.length) {
      onChange(raw);
      return;
    }

    const cleaned = raw.replace(/[^\d:]/g, '');
    const digitsOnly = cleaned.replace(/:/g, '').slice(0, 4);

    if (cleaned.includes(':')) {
      const [hPart = '', mPart = ''] = cleaned.split(':');
      const h = hPart.slice(0, 2);
      const m = mPart.slice(0, 2);
      onChange(`${h}:${m}`);
      return;
    }

    if (digitsOnly.length <= 2) {
      onChange(digitsOnly);
    } else {
      onChange(`${digitsOnly.slice(0, 2)}:${digitsOnly.slice(2, 4)}`);
    }
  };

  const handleBlur = () => {
    if (!value.trim()) return;
    const normalized = normalizeRailwayTime(value);
    if (normalized !== value) {
      onChange(normalized);
    }
  };

  return (
    <div className="relative">
      <Clock
        className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={5}
        disabled={disabled}
        placeholder="13:30"
        value={value}
        onChange={handleChange}
        onBlur={handleBlur}
        className={`w-full ${
          compact ? 'h-8 text-xs' : 'h-10 text-sm'
        } pl-9 pr-12 font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
          hasError
            ? 'border-red-800 focus:border-red-900'
            : 'border-slate-300 focus:border-red-800'
        }`}
      />
      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-semibold text-slate-400 pointer-events-none">
        24H
      </span>
    </div>
  );
};
