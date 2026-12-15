import { useMemo, useState } from 'react';
import {
  Download,
  Filter,
  LayoutGrid,
  List,
  MapPin,
  Printer,
  ScanLine,
  Search,
  X,
} from 'lucide-react';
import { Binder, CategoryItem, LocationItem } from '../types';
import { api } from '../lib/api';
import { downloadCsv, formatShortDateTime } from '../lib/imageUtils';
import { BINDER_SORT_LIST } from '../lib/listSort';
import { CoverThumbnail } from './CoverThumbnail';
import { SortSelect, SortableTh } from './ListControls';
import { StatusIndicator } from './StatusIndicator';

interface BinderRegistryViewProps {
  binders: Binder[];
  totalCount?: number;
  loading: boolean;
  locations: LocationItem[];
  categories: CategoryItem[];
  search: string;
  onSearchChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  categoryFilter: number | '';
  onCategoryFilterChange: (val: number | '') => void;
  cabinetFilter: string;
  onCabinetFilterChange: (val: string) => void;
  sortBy: string;
  sortDir: 'asc' | 'desc';
  onSortChange: (col: string) => void;
  onSelectBinder: (binder: Binder) => void;
  onStartBatchScan: () => void;
  onPrintSelectedLabels: (selectedBinders: Binder[]) => void;
  onRefresh: () => void;
}

export function BinderRegistryView({
  binders,
  totalCount,
  loading,
  locations,
  categories,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  cabinetFilter,
  onCabinetFilterChange,
  sortBy,
  sortDir,
  onSortChange,
  onSelectBinder,
  onStartBatchScan,
  onPrintSelectedLabels,
  onRefresh,
}: BinderRegistryViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkRelocateOpen, setBulkRelocateOpen] = useState(false);
  const [bulkTargetLocId, setBulkTargetLocId] = useState<number | ''>('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState('');

  const cabinets = useMemo(() => {
    const set = new Set<string>();
    locations.forEach((l) => set.add(l.cabinet));
    return Array.from(set).sort();
  }, [locations]);

  const allSelected = binders.length > 0 && binders.every((b) => selectedIds.has(b.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(binders.map((b) => b.id)));
    }
  };

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedBinders = useMemo(
    () => binders.filter((b) => selectedIds.has(b.id)),
    [binders, selectedIds]
  );

  const activeFilterCount =
    (statusFilter ? 1 : 0) + (categoryFilter !== '' ? 1 : 0) + (cabinetFilter ? 1 : 0);

  const handleExportCsv = () => {
    const rowsToExport = selectedBinders.length > 0 ? selectedBinders : binders;
    downloadCsv(
      `docclassifier-binders-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Binder Code',
        'QR Token',
        'Title',
        'Unit Code',
        'Series Code',
        'Date Coverage',
        'Volume',
        'Category',
        'Location',
        'Status',
        'Borrower',
        'Due Date',
        'Updated At',
      ],
      rowsToExport.map((b) => [
        b.binderCode,
        b.qrToken,
        b.title,
        b.unitCode,
        b.seriesCode,
        b.dateCoverage,
        b.volumeInfo,
        b.categoryName,
        b.locationLabel || b.homeLocationLabel,
        b.status,
        b.currentBorrower,
        b.dueDate,
        b.updatedAt,
      ])
    );
  };

  const handleBulkRelocate = async () => {
    if (bulkTargetLocId === '' || selectedIds.size === 0) return;
    setBulkBusy(true);
    setBulkError('');
    try {
      await api.bulkRelocate(Array.from(selectedIds), Number(bulkTargetLocId));
      setBulkRelocateOpen(false);
      setSelectedIds(new Set());
      onRefresh();
    } catch (err: unknown) {
      setBulkError(err instanceof Error ? err.message : 'Bulk relocate failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search binders, codes, shelves..."
              className="w-64 sm:w-72 pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showFilters || activeFilterCount > 0
                ? 'border-orange-300 bg-orange-50 text-orange-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>

          <SortSelect
            sortBy={sortBy}
            sortDir={sortDir}
            options={BINDER_SORT_LIST}
            onSortChange={onSortChange}
            onDirToggle={() => onSortChange(sortBy)}
          />

          <div className="flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Table registry view"
              aria-label="Table view"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded ${
                viewMode === 'grid' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Cover gallery view"
              aria-label="Grid view"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{selectedBinders.length > 0 ? `Export (${selectedBinders.length})` : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={onStartBatchScan}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 whitespace-nowrap shrink-0"
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>Batch Scan Covers</span>
          </button>
        </div>
      </div>

      {/* Expandable Filter Row */}
      {showFilters && (
        <div className="p-3 bg-white border border-slate-200 rounded-md flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
            >
              <option value="">All Statuses</option>
              <option value="available">Available on Shelf</option>
              <option value="borrowed">Pulled Out / Borrowed</option>
              <option value="relocated">Relocated</option>
              <option value="missing">Missing</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Category</label>
            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value ? Number(e.target.value) : '')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codePrefix} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cabinet</label>
            <select
              value={cabinetFilter}
              onChange={(e) => onCabinetFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
            >
              <option value="">All Cabinets</option>
              {cabinets.map((cab) => (
                <option key={cab} value={cab}>
                  {cab}
                </option>
              ))}
            </select>
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onStatusFilterChange('');
                onCategoryFilterChange('');
                onCabinetFilterChange('');
              }}
              className="mt-4 text-xs text-orange-700 hover:text-orange-800 font-medium"
            >
              Clear Filters
            </button>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedBinders.length > 0 && (
        <div className="px-4 py-2.5 bg-slate-900 text-white rounded-md flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium tabular-nums">
            {selectedBinders.length} binder{selectedBinders.length > 1 ? 's' : ''} selected
            {selectedIds.size > selectedBinders.length && (
              <span className="text-slate-400">
                {' '}({selectedIds.size - selectedBinders.length} hidden by filters)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBulkRelocateOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <MapPin className="w-3.5 h-3.5" />
              Relocate Selected
            </button>
            <button
              type="button"
              onClick={() => onPrintSelectedLabels(selectedBinders)}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700"
            >
              <Printer className="w-3.5 h-3.5" />
              Print QR Labels
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2.5 py-1 text-xs text-slate-300 hover:text-white"
            >
              Deselect
            </button>
          </div>
        </div>
      )}

      {bulkRelocateOpen && selectedBinders.length > 0 && (
        <div className="p-3 bg-white border border-slate-200 rounded-md flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Target Cabinet & Shelf for {selectedBinders.length} binders
            </label>
            <select
              value={bulkTargetLocId}
              onChange={(e) => setBulkTargetLocId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            >
              <option value="">Choose destination shelf...</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.zone} — {loc.cabinet} · {loc.shelf}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={bulkBusy || bulkTargetLocId === ''}
            onClick={handleBulkRelocate}
            className="px-3.5 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {bulkBusy ? 'Moving...' : 'Apply Relocation'}
          </button>
          {bulkError && <span className="text-xs text-red-600">{bulkError}</span>}
        </div>
      )}

      {/* Main Table or Grid */}
      {viewMode === 'table' ? (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-900 tabular-nums">
              {binders.length} physical binder{binders.length === 1 ? '' : 's'}
              {totalCount !== undefined && totalCount > binders.length && (
                <span className="text-slate-500 font-normal"> of {totalCount}</span>
              )}
            </span>
            <span className="text-[11px] text-slate-500">Click any row to inspect cover & circulation</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all binders"
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                  </th>
                  <SortableTh
                    label="Binder Name"
                    column="title"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                  />
                  <SortableTh
                    label="Binder ID"
                    column="binderCode"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                  />
                  <th className="px-3 py-2.5 whitespace-nowrap">QR ID</th>
                  <SortableTh
                    label="Status"
                    column="status"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                  />
                  <SortableTh
                    label="Category"
                    column="category"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                  />
                  <SortableTh
                    label="Cabinet & Shelf"
                    column="location"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                  />
                  <SortableTh
                    label="Date Coverage"
                    column="dateCoverage"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                  />
                  <SortableTh
                    label="Updated"
                    column="updatedAt"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap text-right"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="h-[46px]">
                      <td colSpan={9} className="px-4 py-2">
                        <div className="h-5 bg-slate-100 rounded animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : binders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center">
                      <div className="text-sm font-medium text-slate-900">No physical binders found</div>
                      <p className="text-xs text-slate-500 mt-1">
                        Adjust your search filters or scan a new batch of binder cover pages.
                      </p>
                      <button
                        type="button"
                        onClick={onStartBatchScan}
                        className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        Batch Scan First Binders
                      </button>
                    </td>
                  </tr>
                ) : (
                  binders.map((b) => (
                    <tr
                      key={b.id}
                      onClick={() => onSelectBinder(b)}
                      className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                    >
                      <td
                        className="px-3 py-2"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={selectedIds.has(b.id)}
                          onChange={() => toggleOne(b.id)}
                          aria-label={`Select ${b.title}`}
                          className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-3 min-w-[240px]">
                          <CoverThumbnail src={b.coverImageUrl} alt={b.title} className="w-8 h-10" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 hover:text-orange-700 underline decoration-slate-300 underline-offset-2 truncate max-w-[300px]">
                              {b.title}
                            </div>
                            {b.volumeInfo && b.volumeInfo !== 'Single Volume' && (
                              <div className="text-[11px] text-slate-500">{b.volumeInfo}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {b.binderCode}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {b.qrToken}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <StatusIndicator
                          status={b.status}
                          dueDate={b.dueDate}
                          borrower={b.currentBorrower}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">
                        {b.categoryPrefix || '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">
                        {b.locationLabel ? (
                          <span>{b.locationLabel}</span>
                        ) : b.status === 'borrowed' ? (
                          <span className="text-slate-400">Out ({b.homeLocationLabel || 'No home'})</span>
                        ) : (
                          <span className="text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 whitespace-nowrap">
                        {b.dateCoverage || '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatShortDateTime(b.updatedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {binders.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBinder(b)}
              className="text-left bg-white border border-slate-200 rounded-md p-3.5 hover:border-slate-300 transition-colors flex gap-3.5"
            >
              <CoverThumbnail src={b.coverImageUrl} alt={b.title} className="w-16 h-22" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {b.binderCode} · {b.qrToken}
                </div>
                <div className="text-sm font-medium text-slate-900 line-clamp-2">{b.title}</div>
                <StatusIndicator status={b.status} dueDate={b.dueDate} borrower={b.currentBorrower} />
                <div className="text-xs text-slate-600 truncate">
                  {b.locationLabel || b.homeLocationLabel || 'Unassigned shelf'}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
