import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useId, useState } from 'react';
import { CloseIcon, FilterIcon } from '../components/StudioIcons.js';
import { SearchIcon, SortIcon } from './icons.js';
import { SPRING } from './motion.js';

export interface ToolbarOption<T extends string> {
  id: T;
  label: string;
}

/**
 * Eine Zeile für Suchen, Sortieren und Filtern. Alle weiteren Filter klappen
 * erst bei Bedarf auf, damit auf dem Handy die Musik im Vordergrund bleibt.
 */
export function CatalogToolbar<S extends string>({
  searchLabel,
  placeholder,
  query,
  onQueryChange,
  sortLabel,
  sortValue,
  sortOptions,
  onSortChange,
  activeFilterCount,
  onReset,
  children,
}: {
  searchLabel: string;
  placeholder: string;
  query: string;
  onQueryChange: (next: string) => void;
  sortLabel: string;
  sortValue: S;
  sortOptions: readonly ToolbarOption<S>[];
  onSortChange: (next: S) => void;
  activeFilterCount: number;
  onReset: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const activeSort = sortOptions.find((option) => option.id === sortValue);

  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            size={18}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--st-text-2)]"
          />
          <input
            type="search"
            aria-label={searchLabel}
            placeholder={placeholder}
            value={query}
            onChange={(event) => {
              onQueryChange(event.target.value);
            }}
            className="sn-input h-12 rounded-full pl-10 pr-10 text-[16px] [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Eingabe leeren"
              onClick={() => {
                onQueryChange('');
              }}
              className="st-focus absolute right-0.5 top-0.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[var(--st-text-2)]"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Das native Auswahlfeld liegt unsichtbar über dem Knopf */}
        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--st-fill)] focus-within:outline-2 focus-within:outline-[var(--st-accent)] sm:w-auto sm:px-4">
          <SortIcon size={20} />
          <span className="hidden text-[14px] font-medium sm:inline">
            {activeSort?.label}
          </span>
          <select
            aria-label={sortLabel}
            title={activeSort?.label}
            value={sortValue}
            onChange={(event) => {
              const next = sortOptions.find(
                (option) => option.id === event.target.value,
              );
              if (next) onSortChange(next.id);
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          >
            {sortOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <motion.button
          type="button"
          aria-label={
            activeFilterCount > 0
              ? `Filter (${String(activeFilterCount)} aktiv)`
              : 'Filter'
          }
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => {
            setOpen((prev) => !prev);
          }}
          whileTap={{ scale: 0.88 }}
          transition={SPRING.bouncy}
          className="st-focus relative flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full"
          style={{
            background: open ? 'var(--st-text)' : 'var(--st-fill)',
            color: open ? 'var(--st-bg)' : 'var(--st-text)',
            transition: 'background 240ms ease, color 240ms ease',
          }}
        >
          <FilterIcon className="h-[18px] w-[18px]" />
          <AnimatePresence>
            {activeFilterCount > 0 ? (
              <motion.span
                key="count"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                transition={SPRING.bouncy}
                className="st-tabular absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--st-accent)] px-1 text-[11px] font-bold text-[var(--sn-accent-contrast)]"
              >
                {String(activeFilterCount)}
              </motion.span>
            ) : null}
          </AnimatePresence>
        </motion.button>
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="filters"
            id={panelId}
            role="group"
            aria-label="Filter"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING.soft}
            className="overflow-hidden"
          >
            <div className="space-y-4 pt-4">
              {children}
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={onReset}
                  className="st-focus h-11 cursor-pointer rounded-full text-[14px] font-medium text-[var(--st-accent)]"
                >
                  Filter zurücksetzen
                </button>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Beschriftete Reihe von Filterpillen. */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly ToolbarOption<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-[13px] text-[var(--st-text-2)]">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <motion.button
            key={option.id || 'alle'}
            type="button"
            aria-pressed={option.id === value}
            onClick={() => {
              onChange(option.id);
            }}
            whileTap={{ scale: 0.92 }}
            transition={SPRING.bouncy}
            className={`sn-filter-pill ${
              option.id === value ? 'sn-filter-pill--active' : ''
            }`}
          >
            {option.label}
          </motion.button>
        ))}
      </div>
    </div>
  );
}
