import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Search, X } from 'lucide-react';
import { SortDir } from '../lib/listQuery';

interface ListToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  inputWidthClass?: string;
  shown: number;
  total: number;
  isFiltered: boolean;
  onClearFilters?: () => void;
  children?: ReactNode;
}

export function ListToolbar({
  query,
  onQueryChange,
  placeholder = 'Search…',
  ariaLabel = 'Search list',
  inputWidthClass = 'w-52 sm:w-64',
  shown,
  total,
  isFiltered,
  onClearFilters,
  children,
}: ListToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <Search
          className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <input
          type="text"
          name="list-search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className={`${inputWidthClass} pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500`}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {children}

      <span className="text-[11px] text-slate-500 tabular-nums">
        Showing {shown} of {total}
      </span>

      {isFiltered && onClearFilters && (
        <button
          type="button"
          onClick={onClearFilters}
          className="text-xs text-orange-700 hover:text-orange-800 font-medium"
        >
          Clear Filters
        </button>
      )}
    </div>
  );
}

interface SortableThProps {
  label: string;
  column: string;
  sortBy: string;
  sortDir: SortDir;
  onSort: (column: string) => void;
  className?: string;
  /** Renders a small dot next to the label when this column has an active filter. */
  hasFilter?: boolean;
}

export function SortableTh({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className = '',
  hasFilter = false,
}: SortableThProps) {
  const active = sortBy === column;
  const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th className={`px-3 py-2.5 ${className}`.trim()} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 hover:text-slate-900 ${active ? 'text-slate-900' : ''}`}
      >
        <span>{label}</span>
        {hasFilter && (
          <>
            <span
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500"
              aria-hidden="true"
              title="Filter active"
            />
            <span className="sr-only">(filter active)</span>
          </>
        )}
        {active ? (
          sortDir === 'asc' ? (
            <ArrowUp className="w-3 h-3" aria-hidden="true" />
          ) : (
            <ArrowDown className="w-3 h-3" aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-slate-300" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}

interface SortOption {
  key: string;
  label: string;
}

interface SortSelectProps {
  sortBy: string;
  sortDir: SortDir;
  options: ReadonlyArray<SortOption>;
  onSortChange: (key: string) => void;
  onDirToggle: () => void;
  label?: string;
}

export function SortSelect({
  sortBy,
  sortDir,
  options,
  onSortChange,
  onDirToggle,
  label = 'Sort',
}: SortSelectProps) {
  const selectId = useId();
  return (
    <div className="flex items-end gap-1.5">
      <div>
        <label htmlFor={selectId} className="block text-[11px] font-medium text-slate-500 mb-1">
          {label}
        </label>
        <select
          id={selectId}
          name="sort-by"
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value)}
          className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
        >
          {options.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        onClick={onDirToggle}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-700 hover:bg-slate-50"
        title={`Sort ${sortDir === 'asc' ? 'descending' : 'ascending'}`}
        aria-label={`Sort ${sortDir === 'asc' ? 'descending' : 'ascending'}`}
      >
        {sortDir === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        <span>{sortDir === 'asc' ? 'Asc' : 'Desc'}</span>
      </button>
    </div>
  );
}

interface FilterSelectOption {
  value: string;
  label: string;
}

interface FilterSelectProps {
  label: string;
  value: string;
  options: ReadonlyArray<FilterSelectOption>;
  onChange: (value: string) => void;
  className?: string;
}

export function FilterSelect({
  label,
  value,
  options,
  onChange,
  className = '',
}: FilterSelectProps) {
  const selectId = useId();
  const selectName =
    label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'list-filter';
  return (
    <div className={className}>
      <label htmlFor={selectId} className="block text-[11px] font-medium text-slate-500 mb-1">
        {label}
      </label>
      <select
        id={selectId}
        name={selectName}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-column filter controls (shared by any list with a header row)   */
/* ------------------------------------------------------------------ */

export type TextMatchMode = 'prefix' | 'exact';

interface FilterPopoverProps {
  label: string;
  ariaLabel: string;
  active: boolean;
  widthClass?: string;
  children: (close: () => void) => ReactNode;
}

function FilterPopover({
  label,
  ariaLabel,
  active,
  widthClass = 'w-56',
  children,
}: FilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        title={ariaLabel}
        className={`inline-flex w-full max-w-[150px] items-center justify-between gap-1 rounded border px-1.5 py-1 text-left text-[10px] leading-tight transition-colors ${
          active
            ? 'border-orange-300 bg-orange-50 text-orange-900'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={ariaLabel}
          className={`absolute left-0 top-full z-40 mt-1 ${widthClass} overscroll-contain rounded-md border border-slate-200 bg-white p-2 text-[11px] text-slate-700 shadow-lg`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

interface TextColumnFilterProps {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  name?: string;
}

export function TextColumnFilter({
  ariaLabel,
  value,
  onChange,
  placeholder = 'Filter…',
  name,
}: TextColumnFilterProps) {
  const inputName =
    name ??
    (ariaLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'column-filter');
  return (
    <div className="relative">
      <input
        type="text"
        name={inputName}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className={`w-full max-w-[150px] rounded border px-1.5 py-1 pr-5 text-[10px] leading-tight placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
          value.trim()
            ? 'border-orange-300 bg-orange-50/60 text-orange-950'
            : 'border-slate-200 bg-white text-slate-700'
        }`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={`Clear ${ariaLabel}`}
          className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

interface PrefixExactColumnFilterProps {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  mode: TextMatchMode;
  onModeChange: (mode: TextMatchMode) => void;
  placeholder?: string;
  name?: string;
}

export function PrefixExactColumnFilter({
  ariaLabel,
  value,
  onChange,
  mode,
  onModeChange,
  placeholder = 'Starts with…',
  name,
}: PrefixExactColumnFilterProps) {
  const inputName =
    name ??
    (ariaLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'column-filter');
  return (
    <div className="flex max-w-[190px] items-center gap-1">
      <div className="relative min-w-0 flex-1">
        <input
          type="text"
          name={inputName}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={ariaLabel}
          placeholder={mode === 'exact' ? 'Exact value…' : placeholder}
          autoComplete="off"
          spellCheck={false}
          className={`w-full rounded border px-1.5 py-1 pr-5 text-[10px] leading-tight placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
            value.trim()
              ? 'border-orange-300 bg-orange-50/60 text-orange-950'
              : 'border-slate-200 bg-white text-slate-700'
          }`}
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={`Clear ${ariaLabel}`}
            className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onModeChange(mode === 'prefix' ? 'exact' : 'prefix')}
        aria-label={`Match mode: ${mode}. Click to switch to ${mode === 'prefix' ? 'exact' : 'prefix'} match.`}
        title="Toggle prefix / exact match"
        className={`shrink-0 rounded border px-1 py-1 text-[9px] font-semibold uppercase ${
          mode === 'exact'
            ? 'border-orange-300 bg-orange-100 text-orange-900'
            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
        }`}
      >
        {mode === 'exact' ? 'Exact' : 'Prefix'}
      </button>
    </div>
  );
}

export interface MultiSelectOption {
  value: string;
  label: string;
  count?: number;
}

interface MultiSelectFilterProps {
  ariaLabel: string;
  options: ReadonlyArray<MultiSelectOption>;
  selected: ReadonlyArray<string>;
  onChange: (next: string[]) => void;
  allLabel?: string;
  summaryLabel?: string;
  widthClass?: string;
}

export function MultiSelectFilter({
  ariaLabel,
  options,
  selected,
  onChange,
  allLabel = 'All',
  summaryLabel = 'selected',
  widthClass = 'w-56',
}: MultiSelectFilterProps) {
  const label =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? options.find((option) => option.value === selected[0])?.label ?? selected[0]
        : `${selected.length} ${summaryLabel}`;
  const active = selected.length > 0;
  const toggle = (value: string) => {
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    );
  };
  return (
    <FilterPopover label={label} ariaLabel={ariaLabel} active={active} widthClass={widthClass}>
      {() => (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
            <span className="font-medium text-slate-500">{ariaLabel}</span>
            {active && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[10px] font-medium text-orange-700 hover:text-orange-800"
              >
                Clear
              </button>
            )}
          </div>
          <div className="max-h-56 space-y-0.5 overflow-y-auto overscroll-contain">
            {options.length === 0 ? (
              <div className="px-1 py-1 text-slate-400">No Options</div>
            ) : (
              options.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(option.value)}
                    onChange={() => toggle(option.value)}
                    className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1"
                  />
                  <span className="flex-1 truncate" title={option.label}>
                    {option.label}
                  </span>
                  {option.count !== undefined && (
                    <span className="tabular-nums text-slate-400">{option.count}</span>
                  )}
                </label>
              ))
            )}
          </div>
        </div>
      )}
    </FilterPopover>
  );
}

interface DateRangeFilterProps {
  ariaLabel: string;
  fromValue: string;
  toValue: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  fromLabel?: string;
  toLabel?: string;
}

export function DateRangeFilter({
  ariaLabel,
  fromValue,
  toValue,
  onFromChange,
  onToChange,
  fromLabel = 'On or after',
  toLabel = 'On or before',
}: DateRangeFilterProps) {
  const active = fromValue !== '' || toValue !== '';
  const summary =
    fromValue && toValue
      ? `${fromValue} → ${toValue}`
      : fromValue
        ? `≥ ${fromValue}`
        : toValue
          ? `≤ ${toValue}`
          : 'Any date';
  return (
    <FilterPopover label={summary} ariaLabel={ariaLabel} active={active} widthClass="w-48">
      {(close) => (
        <div className="space-y-2">
          <label className="block">
            <span className="mb-0.5 block font-medium text-slate-500">{fromLabel}</span>
            <input
              type="date"
              name="date-from"
              value={fromValue}
              onChange={(e) => onFromChange(e.target.value)}
              autoComplete="off"
              className="w-full rounded border border-slate-200 px-1.5 py-1 text-[11px] text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            />
          </label>
          <label className="block">
            <span className="mb-0.5 block font-medium text-slate-500">{toLabel}</span>
            <input
              type="date"
              name="date-to"
              value={toValue}
              onChange={(e) => onToChange(e.target.value)}
              autoComplete="off"
              className="w-full rounded border border-slate-200 px-1.5 py-1 text-[11px] text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            />
          </label>
          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => {
                onFromChange('');
                onToChange('');
              }}
              className="text-[10px] font-medium text-orange-700 hover:text-orange-800"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={close}
              className="text-[10px] font-medium text-slate-600 hover:text-slate-900"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </FilterPopover>
  );
}

export interface LocationPair {
  cabinet: string;
  shelf: string;
}

interface LocationColumnFilterProps {
  locationPairs: ReadonlyArray<LocationPair>;
  cabinetCounts: Record<string, number>;
  shelfCounts: Record<string, number>;
  selectedCabinets: ReadonlyArray<string>;
  selectedShelves: ReadonlyArray<string>;
  onChange: (next: { cabinets: string[]; shelves: string[] }) => void;
}

export function LocationColumnFilter({
  locationPairs,
  cabinetCounts,
  shelfCounts,
  selectedCabinets,
  selectedShelves,
  onChange,
}: LocationColumnFilterProps) {
  const cabinets = Array.from(new Set(locationPairs.map((pair) => pair.cabinet))).sort();
  const shelfPool = Array.from(
    new Set(
      locationPairs
        .filter((pair) => selectedCabinets.length === 0 || selectedCabinets.includes(pair.cabinet))
        .map((pair) => pair.shelf),
    ),
  ).sort();
  const cabinetOptions = cabinets.map((cabinet) => ({
    value: cabinet,
    label: cabinet,
    count: cabinetCounts[cabinet] ?? 0,
  }));
  const shelfOptions = shelfPool.map((shelf) => ({
    value: shelf,
    label: shelf,
    count: shelfCounts[shelf] ?? 0,
  }));

  const handleCabinetsChange = (nextCabinets: string[]) => {
    if (nextCabinets.length === 0) {
      onChange({ cabinets: nextCabinets, shelves: [...selectedShelves] });
      return;
    }
    const allowedShelves = new Set(
      locationPairs
        .filter((pair) => nextCabinets.includes(pair.cabinet))
        .map((pair) => pair.shelf),
    );
    onChange({
      cabinets: nextCabinets,
      shelves: selectedShelves.filter((shelf) => allowedShelves.has(shelf)),
    });
  };

  return (
    <div className="flex flex-col gap-1">
      <MultiSelectFilter
        ariaLabel="Filter by cabinet"
        options={cabinetOptions}
        selected={selectedCabinets}
        onChange={handleCabinetsChange}
        allLabel="All cabinets"
        summaryLabel="cabinets"
      />
      <MultiSelectFilter
        ariaLabel="Filter by shelf"
        options={shelfOptions}
        selected={selectedShelves}
        onChange={(nextShelves) =>
          onChange({ cabinets: [...selectedCabinets], shelves: nextShelves })
        }
        allLabel="All shelves"
        summaryLabel="shelves"
      />
    </div>
  );
}

export interface ColumnFilterCell {
  key: string;
  children: ReactNode;
  className?: string;
}

interface ColumnFilterRowProps {
  cells: ReadonlyArray<ColumnFilterCell>;
  leading?: ReactNode;
  trailing?: ReactNode;
}

/**
 * Second table header row holding one filter control per column. Pair each
 * cell's `key` with its column so any list can adopt the same filter row.
 */
export function ColumnFilterRow({ cells, leading, trailing }: ColumnFilterRowProps) {
  return (
    <tr className="border-b border-slate-200 bg-slate-50/40 align-top">
      {leading !== undefined && <td className="px-3 py-1.5">{leading}</td>}
      {cells.map((cell) => (
        <td key={cell.key} className={`px-2 py-1.5 font-normal ${cell.className ?? ''}`.trim()}>
          {cell.children}
        </td>
      ))}
      {trailing !== undefined && <td className="px-2 py-1.5">{trailing}</td>}
    </tr>
  );
}

interface FilterSummaryBarProps {
  activeCount: number;
  shown: number;
  total?: number;
  onClearAll: () => void;
}

export function FilterSummaryBar({
  activeCount,
  shown,
  total,
  onClearAll,
}: FilterSummaryBarProps) {
  if (activeCount <= 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-orange-50/60 px-4 py-2 text-xs text-slate-700">
      <span className="tabular-nums">
        <strong className="font-semibold text-orange-900">{activeCount}</strong> filter
        {activeCount === 1 ? '' : 's'} active
        {' · '}
        <strong className="font-semibold text-slate-900">{shown}</strong> matching binder
        {shown === 1 ? '' : 's'}
        {total !== undefined && total > shown && (
          <span className="text-slate-500"> of {total}</span>
        )}
      </span>
      <button
        type="button"
        onClick={onClearAll}
        className="text-xs font-medium text-orange-700 hover:text-orange-800"
      >
        Clear All
      </button>
    </div>
  );
}
