import { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import { SortDir } from '../lib/listQuery';

interface ListToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  placeholder?: string;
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
  placeholder = 'Search...',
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
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputWidthClass} pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500`}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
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
          Clear filters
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
}

export function SortableTh({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className = '',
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
        {active ? (
          sortDir === 'asc' ? (
            <ArrowUp className="w-3 h-3" />
          ) : (
            <ArrowDown className="w-3 h-3" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-slate-300" />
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
  return (
    <div className="flex items-end gap-1.5">
      <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1">{label}</label>
        <select
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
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
        {sortDir === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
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
  return (
    <div className={className}>
      <label className="block text-[11px] font-medium text-slate-500 mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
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
