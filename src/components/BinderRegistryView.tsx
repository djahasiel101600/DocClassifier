import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  Download,
  Filter,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Printer,
  ScanLine,
  Search,
  Tag,
  UserPlus,
  X,
} from 'lucide-react';
import { Binder, BinderStatus, CategoryItem, LocationItem } from '../types';
import { api } from '../lib/api';
import { downloadCsv, formatShortDateTime } from '../lib/imageUtils';
import { BINDER_SORT_LIST } from '../lib/listSort';
import {
  countActiveBinderColumnFilters,
  createEmptyBinderColumnFilters,
  hasActiveColumnFilter,
  type BinderColumnFilters,
} from '../lib/binderFilters';
import { CoverThumbnail } from './CoverThumbnail';
import {
  ColumnFilterRow,
  DateRangeFilter,
  FilterSummaryBar,
  LocationColumnFilter,
  MultiSelectFilter,
  PrefixExactColumnFilter,
  SortSelect,
  SortableTh,
  TextColumnFilter,
  type LocationPair,
} from './ListControls';
import { StatusIndicator } from './StatusIndicator';

const STATUS_OPTIONS = [
  { value: 'available', label: 'Available on Shelf' },
  { value: 'borrowed', label: 'Pulled Out / Borrowed' },
  { value: 'relocated', label: 'Relocated' },
  { value: 'missing', label: 'Missing' },
] as const;

type BulkDialogType = 'relocate' | 'status' | 'category' | 'loan' | 'export' | null;

const INITIAL_VISIBLE_ROWS = 50;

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
  columnFilters: BinderColumnFilters;
  onColumnFiltersChange: (next: BinderColumnFilters) => void;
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
  columnFilters,
  onColumnFiltersChange,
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
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_ROWS);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDialog, setBulkDialog] = useState<BulkDialogType>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [bulkNotes, setBulkNotes] = useState('');
  // Relocate
  const [bulkTargetLocId, setBulkTargetLocId] = useState<number | ''>('');
  // Status change
  const [bulkStatus, setBulkStatus] = useState<BinderStatus>('available');
  const [bulkActorName, setBulkActorName] = useState('');
  const [bulkDepartment, setBulkDepartment] = useState('');
  const [bulkDueDate, setBulkDueDate] = useState('');
  // Category reassignment ('none' clears the category)
  const [bulkCategoryTarget, setBulkCategoryTarget] = useState('');
  // Loan creation
  const [bulkBorrower, setBulkBorrower] = useState('');
  const [bulkLoanDept, setBulkLoanDept] = useState('');
  const [bulkLoanDueDate, setBulkLoanDueDate] = useState('');
  // Success toast
  const [toast, setToast] = useState<{ message: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_ROWS);
  }, [binders]);

  const visibleBinders = useMemo(
    () => binders.slice(0, visibleCount),
    [binders, visibleCount],
  );
  const remainingBinders = Math.max(0, binders.length - visibleBinders.length);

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

  const legacyFilterCount =
    (statusFilter ? 1 : 0) + (categoryFilter !== '' ? 1 : 0) + (cabinetFilter ? 1 : 0);
  const columnFilterCount = countActiveBinderColumnFilters(columnFilters);
  const activeFilterCount = legacyFilterCount + columnFilterCount;
  const summaryFilterCount = activeFilterCount + (search.trim() !== '' ? 1 : 0);

  const updateColumnFilters = (patch: Partial<BinderColumnFilters>) => {
    onColumnFiltersChange({ ...columnFilters, ...patch });
  };

  const clearAllFilters = () => {
    onSearchChange('');
    onStatusFilterChange('');
    onCategoryFilterChange('');
    onCabinetFilterChange('');
    onColumnFiltersChange(createEmptyBinderColumnFilters());
  };

  const statusFacetCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    binders.forEach((b) => {
      counts[b.status] = (counts[b.status] ?? 0) + 1;
    });
    return counts;
  }, [binders]);

  const categoryFacetCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    binders.forEach((b) => {
      if (b.categoryId !== null) {
        counts[b.categoryId] = (counts[b.categoryId] ?? 0) + 1;
      }
    });
    return counts;
  }, [binders]);

  const locationPairs = useMemo<LocationPair[]>(() => {
    const seen = new Map<string, LocationPair>();
    locations.forEach((l) => seen.set(`${l.cabinet}||${l.shelf}`, { cabinet: l.cabinet, shelf: l.shelf }));
    binders.forEach((b) => {
      if (b.cabinet && b.shelf) {
        seen.set(`${b.cabinet}||${b.shelf}`, { cabinet: b.cabinet, shelf: b.shelf });
      }
    });
    return Array.from(seen.values());
  }, [locations, binders]);

  const cabinetFacetCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    binders.forEach((b) => {
      if (b.cabinet) counts[b.cabinet] = (counts[b.cabinet] ?? 0) + 1;
    });
    return counts;
  }, [binders]);

  const shelfFacetCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    binders.forEach((b) => {
      if (b.shelf) counts[b.shelf] = (counts[b.shelf] ?? 0) + 1;
    });
    return counts;
  }, [binders]);

  const exportBindersCsv = (rowsToExport: Binder[]) => {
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

  const handleExportCsv = () => {
    exportBindersCsv(selectedBinders.length > 0 ? selectedBinders : binders);
  };

  const openBulkDialog = (type: Exclude<BulkDialogType, null>) => {
    setBulkError('');
    setBulkNotes('');
    setBulkTargetLocId('');
    setBulkStatus('available');
    setBulkActorName('');
    setBulkDepartment('');
    setBulkDueDate('');
    setBulkCategoryTarget('');
    setBulkBorrower('');
    setBulkLoanDept('');
    setBulkLoanDueDate('');
    setBulkDialog(type);
  };

  const closeBulkDialog = () => {
    if (bulkBusy) return;
    setBulkDialog(null);
    setBulkError('');
  };

  const finishBulkAction = (updatedCount: number, verb: string) => {
    setBulkDialog(null);
    setSelectedIds(new Set());
    onRefresh();
    setToast({
      message: `${verb} ${updatedCount} binder${updatedCount === 1 ? '' : 's'}`,
    });
  };

  const runBulkAction = async (verb: string, action: () => Promise<{ updatedCount: number }>) => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    setBulkError('');
    try {
      const result = await action();
      finishBulkAction(result.updatedCount, verb);
    } catch (err: unknown) {
      setBulkError(err instanceof Error ? err.message : 'Bulk operation failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRelocate = () => {
    if (bulkTargetLocId === '') {
      setBulkError('Choose a destination shelf to continue.');
      return;
    }
    void runBulkAction('Relocated', () =>
      api.bulkRelocate(Array.from(selectedIds), Number(bulkTargetLocId), 'Records Desk', bulkNotes.trim()),
    );
  };

  const handleBulkStatus = () => {
    if (bulkStatus === 'borrowed' && !bulkActorName.trim()) {
      setBulkError('Borrower or handler name is required when marking binders as borrowed.');
      return;
    }
    if (bulkStatus === 'relocated' && bulkTargetLocId === '') {
      setBulkError('Choose a destination shelf for the relocation.');
      return;
    }
    void runBulkAction('Updated the status of', () =>
      api.bulkStatus(Array.from(selectedIds), {
        status: bulkStatus,
        actorName: bulkActorName.trim() || undefined,
        department: bulkDepartment.trim() || undefined,
        dueDate: bulkDueDate || undefined,
        notes: bulkNotes.trim() || undefined,
        targetLocationId:
          bulkStatus === 'relocated' && bulkTargetLocId !== '' ? Number(bulkTargetLocId) : undefined,
      }),
    );
  };

  const handleBulkCategory = () => {
    if (bulkCategoryTarget === '') {
      setBulkError('Choose a target category.');
      return;
    }
    const categoryId = bulkCategoryTarget === 'none' ? null : Number(bulkCategoryTarget);
    void runBulkAction('Reassigned the category of', () =>
      api.bulkCategory(Array.from(selectedIds), {
        categoryId,
        actorName: bulkActorName.trim() || undefined,
        notes: bulkNotes.trim() || undefined,
      }),
    );
  };

  const handleBulkLoan = () => {
    if (!bulkBorrower.trim()) {
      setBulkError('Borrower name is required.');
      return;
    }
    void runBulkAction('Checked out', () =>
      api.bulkLoan(Array.from(selectedIds), {
        borrower: bulkBorrower.trim(),
        department: bulkLoanDept.trim() || undefined,
        dueDate: bulkLoanDueDate || undefined,
        notes: bulkNotes.trim() || undefined,
      }),
    );
  };

  const handleBulkExport = () => {
    if (selectedBinders.length === 0) return;
    exportBindersCsv(selectedBinders);
    setBulkDialog(null);
    setToast({
      message: `Exported ${selectedBinders.length} binder${selectedBinders.length === 1 ? '' : 's'} to CSV`,
    });
  };

  const targetStatusLabel =
    STATUS_OPTIONS.find((option) => option.value === bulkStatus)?.label ?? bulkStatus;
  const relocateTargetLabel =
    bulkTargetLocId === ''
      ? 'Choose a shelf'
      : locations.find((loc) => loc.id === Number(bulkTargetLocId))?.shelf ?? 'Target shelf';
  const categoryTargetLabel =
    bulkCategoryTarget === 'none'
      ? 'Uncategorized'
      : (() => {
          const match = categories.find((c) => c.id === Number(bulkCategoryTarget));
          return match ? `${match.codePrefix} — ${match.name}` : '';
        })();
  const hiddenSelectedCount = Math.max(0, selectedIds.size - selectedBinders.length);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              name="binder-search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search binders, codes, shelves…"
              aria-label="Search binders"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="w-64 sm:w-72 pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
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
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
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
              <List className="w-3.5 h-3.5" aria-hidden="true" />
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
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{selectedBinders.length > 0 ? `Export (${selectedBinders.length})` : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={onStartBatchScan}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 whitespace-nowrap shrink-0"
          >
            <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Batch Scan Covers</span>
          </button>
        </div>
      </div>

      {/* Expandable Filter Row */}
      {showFilters && (
        <div className="p-3 bg-white border border-slate-200 rounded-md flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="registry-status-filter" className="block text-[11px] font-medium text-slate-500 mb-1">
              Status
            </label>
            <select
              id="registry-status-filter"
              name="status"
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
            >
              <option value="">All Statuses</option>
              <option value="available">Available on Shelf</option>
              <option value="borrowed">Pulled Out / Borrowed</option>
              <option value="relocated">Relocated</option>
              <option value="missing">Missing</option>
            </select>
          </div>

          <div>
            <label htmlFor="registry-category-filter" className="block text-[11px] font-medium text-slate-500 mb-1">
              Category
            </label>
            <select
              id="registry-category-filter"
              name="category"
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value ? Number(e.target.value) : '')}
              className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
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
            <label htmlFor="registry-cabinet-filter" className="block text-[11px] font-medium text-slate-500 mb-1">
              Cabinet
            </label>
            <select
              id="registry-cabinet-filter"
              name="cabinet"
              value={cabinetFilter}
              onChange={(e) => onCabinetFilterChange(e.target.value)}
              className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
            >
              <option value="">All Cabinets</option>
              {cabinets.map((cab) => (
                <option key={cab} value={cab}>
                  {cab}
                </option>
              ))}
            </select>
          </div>

          {legacyFilterCount > 0 && (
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
            {hiddenSelectedCount > 0 && (
              <span className="text-slate-400"> ({hiddenSelectedCount} hidden by filters)</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openBulkDialog('relocate')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              Relocate
            </button>
            <button
              type="button"
              onClick={() => openBulkDialog('status')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Change Status
            </button>
            <button
              type="button"
              onClick={() => openBulkDialog('category')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <Tag className="w-3.5 h-3.5" aria-hidden="true" />
              Reassign Category
            </button>
            <button
              type="button"
              onClick={() => openBulkDialog('loan')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Create Loan
            </button>
            <button
              type="button"
              onClick={() => openBulkDialog('export')}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-white text-slate-900 hover:bg-slate-100"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Selected
            </button>
            <button
              type="button"
              onClick={() => onPrintSelectedLabels(selectedBinders)}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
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

      {/* Bulk confirmation dialogs */}
      {bulkDialog === 'relocate' && (
        <BulkDialogShell
          title="Relocate Selected Binders"
          description="Move every selected binder to one cabinet and shelf. Each move is logged to circulation history."
          affectedCount={selectedIds.size}
          hiddenCount={hiddenSelectedCount}
          onClose={closeBulkDialog}
          onConfirm={handleBulkRelocate}
          confirmLabel="Apply Relocation"
          busy={bulkBusy}
          error={bulkError}
        >
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-600">Target cabinet & shelf</span>
            <select
              value={bulkTargetLocId}
              onChange={(e) => setBulkTargetLocId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
            >
              <option value="">Choose destination shelf…</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.zone} — {loc.cabinet} · {loc.shelf}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-slate-600">Notes (optional)</span>
            <input
              type="text"
              value={bulkNotes}
              onChange={(e) => setBulkNotes(e.target.value)}
              placeholder="Reason for relocation…"
              className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
            />
          </label>
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-500">Preview</div>
            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded border border-slate-200 text-xs">
              {selectedBinders.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    <span className="mr-1.5 font-mono text-slate-500">{b.binderCode}</span>
                    {b.title}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    {b.locationLabel || 'Unassigned'} → {relocateTargetLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </BulkDialogShell>
      )}

      {bulkDialog === 'status' && (
        <BulkDialogShell
          title="Change Status of Selected Binders"
          description="Set one status for every selected binder. Each change is logged to circulation history."
          affectedCount={selectedIds.size}
          hiddenCount={hiddenSelectedCount}
          onClose={closeBulkDialog}
          onConfirm={handleBulkStatus}
          confirmLabel="Apply Status"
          busy={bulkBusy}
          error={bulkError}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">New status</span>
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value as BinderStatus)}
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {bulkStatus === 'borrowed' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">Borrower / handler name</span>
                  <input
                    type="text"
                    value={bulkActorName}
                    onChange={(e) => setBulkActorName(e.target.value)}
                    placeholder="e.g. Jane Doe"
                    className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">Department</span>
                  <input
                    type="text"
                    value={bulkDepartment}
                    onChange={(e) => setBulkDepartment(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">Due date</span>
                  <input
                    type="date"
                    value={bulkDueDate}
                    onChange={(e) => setBulkDueDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
                  />
                </label>
              </>
            )}
            {bulkStatus === 'relocated' && (
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-[11px] font-medium text-slate-600">Target cabinet & shelf</span>
                <select
                  value={bulkTargetLocId}
                  onChange={(e) => setBulkTargetLocId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
                >
                  <option value="">Choose destination shelf…</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.zone} — {loc.cabinet} · {loc.shelf}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Notes (optional)</span>
              <input
                type="text"
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                placeholder="Add context for this status change…"
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-500">Preview</div>
            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded border border-slate-200 text-xs">
              {selectedBinders.map((b) => {
                let change = `${b.status} → ${targetStatusLabel}`;
                if (bulkStatus === 'borrowed') {
                  change = `→ borrowed · ${bulkActorName.trim() || 'borrower'}${
                    bulkDueDate ? ` · due ${bulkDueDate}` : ''
                  }`;
                } else if (bulkStatus === 'relocated') {
                  change = `→ relocated · ${relocateTargetLabel}`;
                } else if (bulkStatus === 'missing') {
                  change = '→ missing (shelf cleared)';
                } else {
                  change = '→ available (loan fields cleared)';
                }
                return (
                  <li key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                    <span className="min-w-0 truncate text-slate-700">
                      <span className="mr-1.5 font-mono text-slate-500">{b.binderCode}</span>
                      {b.title}
                    </span>
                    <span className="shrink-0 text-slate-500">{change}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </BulkDialogShell>
      )}

      {bulkDialog === 'category' && (
        <BulkDialogShell
          title="Reassign Category for Selected Binders"
          description="Move every selected binder to one category. Each reassignment is logged to circulation history."
          affectedCount={selectedIds.size}
          hiddenCount={hiddenSelectedCount}
          onClose={closeBulkDialog}
          onConfirm={handleBulkCategory}
          confirmLabel="Reassign Category"
          busy={bulkBusy}
          error={bulkError}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Target category</span>
              <select
                value={bulkCategoryTarget}
                onChange={(e) => setBulkCategoryTarget(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              >
                <option value="">Choose category…</option>
                <option value="none">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codePrefix} — {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Changed by (optional)</span>
              <input
                type="text"
                value={bulkActorName}
                onChange={(e) => setBulkActorName(e.target.value)}
                placeholder="e.g. Records Desk"
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Notes (optional)</span>
              <input
                type="text"
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-500">Preview</div>
            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded border border-slate-200 text-xs">
              {selectedBinders.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    <span className="mr-1.5 font-mono text-slate-500">{b.binderCode}</span>
                    {b.title}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    {b.categoryPrefix || 'Uncategorized'} → {categoryTargetLabel || '…'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </BulkDialogShell>
      )}

      {bulkDialog === 'loan' && (
        <BulkDialogShell
          title="Create Loan for Selected Binders"
          description="Check out every selected binder to one borrower. Each loan is logged to circulation history."
          affectedCount={selectedIds.size}
          hiddenCount={hiddenSelectedCount}
          onClose={closeBulkDialog}
          onConfirm={handleBulkLoan}
          confirmLabel="Create Loan"
          busy={bulkBusy}
          error={bulkError}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Borrower</span>
              <input
                type="text"
                value={bulkBorrower}
                onChange={(e) => setBulkBorrower(e.target.value)}
                placeholder="e.g. Jane Doe"
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Department</span>
              <input
                type="text"
                value={bulkLoanDept}
                onChange={(e) => setBulkLoanDept(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Due date</span>
              <input
                type="date"
                value={bulkLoanDueDate}
                onChange={(e) => setBulkLoanDueDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-slate-600">Notes (optional)</span>
              <input
                type="text"
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                placeholder="Notes for this batch…"
                className="w-full px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              />
            </label>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-500">Preview</div>
            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded border border-slate-200 text-xs">
              {selectedBinders.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    <span className="mr-1.5 font-mono text-slate-500">{b.binderCode}</span>
                    {b.title}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    → borrowed · {bulkBorrower.trim() || 'borrower'}
                    {bulkLoanDueDate ? ` · due ${bulkLoanDueDate}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </BulkDialogShell>
      )}

      {bulkDialog === 'export' && (
        <BulkDialogShell
          title="Export Selected Binders"
          description="Download a CSV containing only the selected binder rows."
          affectedCount={selectedBinders.length}
          onClose={closeBulkDialog}
          onConfirm={handleBulkExport}
          confirmLabel="Download CSV"
        >
          <div>
            <div className="mb-1 text-[11px] font-medium text-slate-500">Selected rows</div>
            <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded border border-slate-200 text-xs">
              {selectedBinders.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    <span className="mr-1.5 font-mono text-slate-500">{b.binderCode}</span>
                    {b.title}
                  </span>
                  <span className="shrink-0 text-slate-500">{b.status}</span>
                </li>
              ))}
            </ul>
          </div>
        </BulkDialogShell>
      )}

      {/* Success toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-md border border-emerald-200 bg-white px-4 py-2.5 text-xs font-medium text-emerald-800 shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="ml-1 shrink-0 text-slate-400 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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
            <span className="text-[11px] text-slate-500">
              Choose a binder name to inspect its cover & circulation
            </span>
          </div>

          <FilterSummaryBar
            activeCount={summaryFilterCount}
            shown={binders.length}
            total={totalCount}
            onClearAll={clearAllFilters}
          />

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
                    hasFilter={hasActiveColumnFilter(columnFilters, 'title')}
                  />
                  <SortableTh
                    label="Binder ID"
                    column="binderCode"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'binderCode')}
                  />
                  <SortableTh
                    label="QR ID"
                    column="qrToken"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'qrToken')}
                  />
                  <SortableTh
                    label="Status"
                    column="status"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'status')}
                  />
                  <SortableTh
                    label="Category"
                    column="category"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'category')}
                  />
                  <SortableTh
                    label="Cabinet & Shelf"
                    column="location"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'location')}
                  />
                  <SortableTh
                    label="Date Coverage"
                    column="dateCoverage"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'dateCoverage')}
                  />
                  <SortableTh
                    label="Due Date"
                    column="dueDate"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'dueDate')}
                  />
                  <SortableTh
                    label="Borrower"
                    column="borrower"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'borrower')}
                  />
                  <SortableTh
                    label="Created"
                    column="createdAt"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'createdAt')}
                  />
                  <SortableTh
                    label="Updated"
                    column="updatedAt"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={onSortChange}
                    className="whitespace-nowrap text-right"
                    hasFilter={hasActiveColumnFilter(columnFilters, 'updatedAt')}
                  />
                </tr>
                <ColumnFilterRow
                  leading={<span aria-hidden="true" />}
                  cells={[
                    {
                      key: 'title',
                      children: (
                        <TextColumnFilter
                          ariaLabel="Filter by binder title"
                          value={columnFilters.title}
                          onChange={(value) => updateColumnFilters({ title: value })}
                          placeholder="Contains…"
                        />
                      ),
                    },
                    {
                      key: 'binderCode',
                      children: (
                        <PrefixExactColumnFilter
                          ariaLabel="Filter by binder code"
                          value={columnFilters.binderCode}
                          onChange={(value) => updateColumnFilters({ binderCode: value })}
                          mode={columnFilters.binderCodeMode}
                          onModeChange={(mode) => updateColumnFilters({ binderCodeMode: mode })}
                          placeholder="Starts with…"
                        />
                      ),
                    },
                    {
                      key: 'qrToken',
                      children: (
                        <PrefixExactColumnFilter
                          ariaLabel="Filter by QR token"
                          value={columnFilters.qrToken}
                          onChange={(value) => updateColumnFilters({ qrToken: value })}
                          mode={columnFilters.qrTokenMode}
                          onModeChange={(mode) => updateColumnFilters({ qrTokenMode: mode })}
                          placeholder="Starts with…"
                        />
                      ),
                    },
                    {
                      key: 'status',
                      children: (
                        <MultiSelectFilter
                          ariaLabel="Filter by status"
                          options={STATUS_OPTIONS.map((option) => ({
                            value: option.value,
                            label: option.label,
                            count: statusFacetCounts[option.value] ?? 0,
                          }))}
                          selected={columnFilters.statuses}
                          onChange={(next) => updateColumnFilters({ statuses: next })}
                          allLabel="All statuses"
                          summaryLabel="statuses"
                        />
                      ),
                    },
                    {
                      key: 'category',
                      children: (
                        <MultiSelectFilter
                          ariaLabel="Filter by category"
                          options={categories.map((c) => ({
                            value: String(c.id),
                            label: `${c.codePrefix} — ${c.name}`,
                            count: categoryFacetCounts[c.id] ?? 0,
                          }))}
                          selected={columnFilters.categoryIds.map(String)}
                          onChange={(next) =>
                            updateColumnFilters({
                              categoryIds: next
                                .map(Number)
                                .filter((n) => Number.isInteger(n) && n > 0),
                            })
                          }
                          allLabel="All categories"
                          summaryLabel="categories"
                        />
                      ),
                    },
                    {
                      key: 'location',
                      children: (
                        <LocationColumnFilter
                          locationPairs={locationPairs}
                          cabinetCounts={cabinetFacetCounts}
                          shelfCounts={shelfFacetCounts}
                          selectedCabinets={columnFilters.cabinets}
                          selectedShelves={columnFilters.shelves}
                          onChange={(next) =>
                            updateColumnFilters({
                              cabinets: next.cabinets,
                              shelves: next.shelves,
                            })
                          }
                        />
                      ),
                    },
                    {
                      key: 'dateCoverage',
                      children: (
                        <TextColumnFilter
                          ariaLabel="Filter by date coverage"
                          value={columnFilters.dateCoverage}
                          onChange={(value) => updateColumnFilters({ dateCoverage: value })}
                          placeholder="Contains…"
                        />
                      ),
                    },
                    {
                      key: 'dueDate',
                      children: (
                        <DateRangeFilter
                          ariaLabel="Filter by due date"
                          fromValue={columnFilters.dueDateAfter}
                          toValue={columnFilters.dueDateBefore}
                          onFromChange={(value) => updateColumnFilters({ dueDateAfter: value })}
                          onToChange={(value) => updateColumnFilters({ dueDateBefore: value })}
                          fromLabel="Due on or after"
                          toLabel="Due on or before"
                        />
                      ),
                    },
                    {
                      key: 'borrower',
                      children: (
                        <TextColumnFilter
                          ariaLabel="Filter by borrower"
                          value={columnFilters.borrower}
                          onChange={(value) => updateColumnFilters({ borrower: value })}
                          placeholder="Contains…"
                        />
                      ),
                    },
                    {
                      key: 'createdAt',
                      children: (
                        <DateRangeFilter
                          ariaLabel="Filter by created date"
                          fromValue={columnFilters.createdAtAfter}
                          toValue={columnFilters.createdAtBefore}
                          onFromChange={(value) => updateColumnFilters({ createdAtAfter: value })}
                          onToChange={(value) => updateColumnFilters({ createdAtBefore: value })}
                          fromLabel="Created on or after"
                          toLabel="Created on or before"
                        />
                      ),
                    },
                    {
                      key: 'updatedAt',
                      children: (
                        <DateRangeFilter
                          ariaLabel="Filter by updated date"
                          fromValue={columnFilters.updatedAtAfter}
                          toValue={columnFilters.updatedAtBefore}
                          onFromChange={(value) => updateColumnFilters({ updatedAtAfter: value })}
                          onToChange={(value) => updateColumnFilters({ updatedAtBefore: value })}
                          fromLabel="Updated on or after"
                          toLabel="Updated on or before"
                        />
                      ),
                    },
                  ]}
                />
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx} className="h-[46px]">
                      <td colSpan={12} className="px-4 py-2">
                        <div className="h-5 bg-slate-100 rounded animate-pulse motion-reduce:animate-none" />
                      </td>
                    </tr>
                  ))
                ) : binders.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-6 py-12 text-center">
                      <div className="text-sm font-medium text-slate-900">No physical binders found</div>
                      <p className="text-xs text-slate-500 mt-1">
                        Adjust your search filters or scan a new batch of binder cover pages.
                      </p>
                      <button
                        type="button"
                        onClick={onStartBatchScan}
                        className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700"
                      >
                        <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                        Batch Scan First Binders
                      </button>
                    </td>
                  </tr>
                ) : (
                  <>
                    {visibleBinders.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/90 transition-colors">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(b.id)}
                            onChange={() => toggleOne(b.id)}
                            aria-label={`Select ${b.title}`}
                            className="rounded border-slate-300 accent-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-3 min-w-[240px]">
                            <CoverThumbnail src={b.coverImageUrl} alt={b.title} className="w-8 h-10" />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onSelectBinder(b)}
                                className="block max-w-[300px] truncate text-left font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-orange-700"
                              >
                                {b.title}
                              </button>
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
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {b.dueDate || '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">
                        {b.currentBorrower ? (
                          <span>
                            {b.currentBorrower}
                            {b.borrowerDept && (
                              <span className="text-slate-400"> · {b.borrowerDept}</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatShortDateTime(b.createdAt)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatShortDateTime(b.updatedAt)}
                      </td>
                      </tr>
                    ))}
                    {remainingBinders > 0 && (
                      <tr>
                        <td colSpan={12} className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => setVisibleCount((count) => count + INITIAL_VISIBLE_ROWS)}
                            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Show More Binders ({remainingBinders} remaining)
                          </button>
                        </td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibleBinders.map((b) => (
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
          {remainingBinders > 0 && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + INITIAL_VISIBLE_ROWS)}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Show More Binders ({remainingBinders} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface BulkDialogShellProps {
  title: string;
  description: ReactNode;
  affectedCount: number;
  hiddenCount?: number;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  busy?: boolean;
  error?: string;
  children: ReactNode;
}

function BulkDialogShell({
  title,
  description,
  affectedCount,
  hiddenCount = 0,
  onClose,
  onConfirm,
  confirmLabel,
  busy = false,
  error = '',
  children,
}: BulkDialogShellProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);

  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  });

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    if (!node) return;
    const focusableSelector =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusTarget =
      node.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled])') ??
      node.querySelector<HTMLElement>(focusableSelector);
    focusTarget?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!busyRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (el) => el.offsetParent !== null,
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy}
        className="max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto overscroll-contain rounded-lg bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-balance text-sm font-semibold text-slate-900">
              {title}
            </h2>
            <p id={descriptionId} className="mt-1 text-balance text-xs text-slate-500">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
            className="text-slate-400 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="rounded border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 tabular-nums">
          <strong className="font-semibold">{affectedCount}</strong> binder
          {affectedCount === 1 ? '' : 's'} will be affected
          {hiddenCount > 0 && (
            <span className="text-orange-700"> ({hiddenCount} selected hidden by filters)</span>
          )}
        </div>
        {children}
        {error && (
          <div
            role="alert"
            className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy}
            className="inline-flex items-center gap-1.5 rounded bg-orange-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {busy && (
              <Loader2
                className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            )}
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
