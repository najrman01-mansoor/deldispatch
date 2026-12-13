import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  subtitle?: string;
}

interface SearchableSelectProps {
  id?: string;
  label: string;
  required?: boolean;
  placeholder?: string;
  value: string;
  onChange: (newValue: string) => void;
  options: SearchableOption[];
  emptyMessage?: string;
  disabled?: boolean;
  error?: string;
  hint?: string;
}

const MAX_VISIBLE_OPTIONS = 80;

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  id,
  label,
  required = false,
  placeholder = 'Type to search...',
  value,
  onChange,
  options,
  emptyMessage = 'No matching record found',
  disabled = false,
  error,
  hint,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Sync display query whenever committed external value changes
  useEffect(() => {
    setQuery(value);
  }, [value]);

  // Close on outside click and revert invalid manual entry (unless master list is empty)
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setQuery((prev) => {
          const trimmed = prev.trim();
          if (!trimmed) {
            if (value !== '') onChange('');
            return '';
          }
          if (options.length === 0) {
            if (trimmed !== value) onChange(trimmed);
            return trimmed;
          }
          const exact = options.find(
            (opt) => opt.value.toLowerCase() === trimmed.toLowerCase()
          );
          if (exact) {
            if (exact.value !== value) onChange(exact.value);
            return exact.value;
          }
          // Reject invalid manual entry by reverting to last valid selection
          return value;
        });
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [options, value, onChange]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // If the dropdown is opened and query matches current committed value, allow browsing all options easily
    if (!q || (isOpen && q === value.toLowerCase() && query === value)) {
      return options;
    }
    const prefixMatches: SearchableOption[] = [];
    const partialMatches: SearchableOption[] = [];
    for (const opt of options) {
      const valLower = opt.value.toLowerCase();
      const subLower = (opt.subtitle || '').toLowerCase();
      if (valLower.startsWith(q)) {
        prefixMatches.push(opt);
      } else if (valLower.includes(q) || subLower.includes(q)) {
        partialMatches.push(opt);
      }
    }
    return [...prefixMatches, ...partialMatches];
  }, [options, query, isOpen, value]);

  const visibleOptions = useMemo(
    () => filtered.slice(0, MAX_VISIBLE_OPTIONS),
    [filtered]
  );

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query, isOpen]);

  // Keep active keyboard-navigated item scrolled into view
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.children[highlightedIndex] as
      | HTMLElement
      | undefined;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const selectOption = (opt: SearchableOption) => {
    onChange(opt.value);
    setQuery(opt.value);
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
    setQuery('');
    setIsOpen(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        visibleOptions.length === 0 ? 0 : (prev + 1) % visibleOptions.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        visibleOptions.length === 0
          ? 0
          : (prev - 1 + visibleOptions.length) % visibleOptions.length
      );
    } else if (e.key === 'Enter') {
      if (isOpen && visibleOptions[highlightedIndex]) {
        e.preventDefault();
        selectOption(visibleOptions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery(value);
    } else if (e.key === 'Tab') {
      if (isOpen) {
        const trimmed = query.trim();
        if (options.length === 0 && trimmed) {
          onChange(trimmed);
          setQuery(trimmed);
        } else {
          const exact = options.find(
            (o) => o.value.toLowerCase() === trimmed.toLowerCase()
          );
          if (exact) {
            onChange(exact.value);
            setQuery(exact.value);
          } else {
            setQuery(value);
          }
        }
        setIsOpen(false);
      }
    }
  };

  const renderHighlighted = (text: string) => {
    const q = query.trim();
    if (!q || (q.toLowerCase() === value.toLowerCase() && query === value)) {
      return text;
    }
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-red-100 text-red-900 rounded-xs px-0.5 font-semibold">
          {text.slice(idx, idx + q.length)}
        </mark>
        {text.slice(idx + q.length)}
      </>
    );
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <label
        htmlFor={id}
        className="block text-xs font-medium text-slate-700 mb-1.5"
      >
        {label}
        {required && <span className="text-red-800 ml-0.5">*</span>}
      </label>

      <div className="relative">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) setIsOpen(true);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            if (!isOpen) setIsOpen(true);
            if (options.length === 0) {
              onChange(val);
            } else if (val === '' && value !== '') {
              onChange('');
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-full h-10 pl-9 pr-16 text-sm bg-white border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-red-800/20 ${
            error
              ? 'border-red-800 focus:border-red-900'
              : 'border-slate-300 focus:border-red-800'
          } ${disabled ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : 'text-slate-900'}`}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {(query || value) && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={`Clear ${label}`}
              className="p-1 text-red-800 hover:text-white hover:bg-red-800 rounded transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              setIsOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            aria-label={`Toggle ${label} suggestions`}
            className="p-1 text-red-800 hover:text-white hover:bg-red-800 rounded transition-colors"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {isOpen && !disabled && (
        <div className="absolute z-40 mt-1.5 w-full bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          {visibleOptions.length === 0 ? (
            <div className="px-3.5 py-4 text-sm text-slate-500 text-center">
              {options.length === 0
                ? 'Master list not synced yet. Type manually or tap Refresh Master Data.'
                : emptyMessage}
            </div>
          ) : (
            <>
              <ul
                ref={listRef}
                role="listbox"
                className="max-h-60 overflow-y-auto divide-y divide-slate-100"
              >
                {visibleOptions.map((opt, index) => {
                  const isSelected =
                    opt.value.toLowerCase() === value.toLowerCase();
                  const isHighlighted = index === highlightedIndex;
                  return (
                    <li
                      key={opt.value}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(index)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectOption(opt);
                      }}
                      className={`px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-3 text-sm transition-colors ${
                        isHighlighted
                          ? 'bg-red-50 text-red-900'
                          : isSelected
                          ? 'bg-slate-50 text-slate-900 font-medium'
                          : 'text-slate-800 hover:bg-red-50/50'
                      }`}
                    >
                      <span className="truncate">{renderHighlighted(opt.value)}</span>
                      {opt.subtitle && (
                        <span className="text-xs text-slate-500 shrink-0 truncate max-w-[140px]">
                          {opt.subtitle}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between tabular-nums">
                <span>
                  {filtered.length > MAX_VISIBLE_OPTIONS
                    ? `Showing ${MAX_VISIBLE_OPTIONS} of ${filtered.length} matches`
                    : `${filtered.length} matching record${filtered.length === 1 ? '' : 's'}`}
                </span>
                <span>Use Up/Down + Enter</span>
              </div>
            </>
          )}
        </div>
      )}

      {error ? (
        <p className="mt-1 text-xs text-red-800">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
};
