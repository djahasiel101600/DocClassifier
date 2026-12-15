import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, ScanLine, Search } from 'lucide-react';
import { Binder, CategoryItem, LocationItem } from './types';
import { api } from './lib/api';
import { isBinderOverdue } from './lib/imageUtils';
import { BINDER_SORT_COLUMNS, type BinderSortKey } from './lib/listSort';
import {
  applyResidualBinderFilters,
  countActiveBinderColumnFilters,
  normalizeBinderColumnFilters,
  type BinderColumnFilters,
} from './lib/binderFilters';
import { loadFilterState, saveFilterState } from './lib/filterPersistence';
import { NavSection, Sidebar } from './components/Sidebar';
import { QuickFindModal } from './components/QuickFindModal';
import { BinderDetailDrawer } from './components/BinderDetailDrawer';
import { BinderRegistryView } from './components/BinderRegistryView';
import { BatchScannerView } from './components/BatchScannerView';
import { QrScannerView } from './components/QrScannerView';
import { LocationsView } from './components/LocationsView';
import { CategoriesView } from './components/CategoriesView';
import { CirculationView } from './components/CirculationView';
import { AuditsView } from './components/AuditsView';
import { QrLabelsView } from './components/QrLabelsView';
import { ReportsView } from './components/ReportsView';
import { EngineView } from './components/EngineView';

const REGISTRY_FILTER_STORAGE_KEY = 'binders';

type PersistedRegistryFilters = {
  search?: string;
  statusFilter?: string;
  categoryFilter?: number | '';
  cabinetFilter?: string;
  columnFilters?: unknown;
};

type RegistryFilterState = {
  search: string;
  statusFilter: string;
  categoryFilter: number | '';
  cabinetFilter: string;
  columnFilters: BinderColumnFilters;
};

function loadRegistryFilterState(): RegistryFilterState {
  const raw = loadFilterState<PersistedRegistryFilters>(REGISTRY_FILTER_STORAGE_KEY, {});
  return {
    search: typeof raw.search === 'string' ? raw.search : '',
    statusFilter: typeof raw.statusFilter === 'string' ? raw.statusFilter : '',
    categoryFilter: typeof raw.categoryFilter === 'number' ? raw.categoryFilter : '',
    cabinetFilter: typeof raw.cabinetFilter === 'string' ? raw.cabinetFilter : '',
    columnFilters: normalizeBinderColumnFilters(raw.columnFilters),
  };
}

const VIEW_TITLES: Record<NavSection, string> = {
  binders: 'All Binders',
  'batch-scanner': 'Batch Cover OCR',
  'ocr-training': 'Engine & Learning',
  'qr-scanner': 'QR Desk Scanner',
  locations: 'Cabinets & Shelves',
  categories: 'Categories & Rules',
  circulation: 'Circulation Log',
  overdue: 'Overdue Returns',
  audits: 'Shelf Audits',
  labels: 'QR Label Sheets',
  reports: 'Inventory Reports',
};

const NAV_VIEWS = Object.keys(VIEW_TITLES) as NavSection[];

type AppLocationState = RegistryFilterState & {
  view: NavSection;
  sortBy: BinderSortKey;
  sortDir: 'asc' | 'desc';
};

function parseLocationState(fallback: RegistryFilterState): AppLocationState {
  const defaults: AppLocationState = {
    view: 'binders',
    sortBy: 'updatedAt',
    sortDir: 'desc',
    ...fallback,
  };
  if (typeof window === 'undefined') return defaults;
  const params = new URLSearchParams(window.location.search);
  if (params.toString() === '') return defaults;

  const viewParam = params.get('view');
  const view = NAV_VIEWS.includes(viewParam as NavSection)
    ? (viewParam as NavSection)
    : defaults.view;
  const search = params.has('q') ? params.get('q') ?? '' : defaults.search;
  const status = params.get('status');
  const category = params.get('category');
  const cabinet = params.get('cabinet');
  const sortByParam = params.get('sortBy');
  const sortDirParam = params.get('sortDir');
  const columnsParam = params.get('columns');

  let columnFilters = defaults.columnFilters;
  if (columnsParam) {
    try {
      columnFilters = normalizeBinderColumnFilters(JSON.parse(columnsParam));
    } catch {
      columnFilters = defaults.columnFilters;
    }
  }

  return {
    view,
    search,
    statusFilter: status ?? defaults.statusFilter,
    categoryFilter:
      category !== null && category !== '' && Number.isFinite(Number(category))
        ? Number(category)
        : category === null
          ? defaults.categoryFilter
          : '',
    cabinetFilter: cabinet ?? defaults.cabinetFilter,
    columnFilters,
    sortBy:
      sortByParam && Object.prototype.hasOwnProperty.call(BINDER_SORT_COLUMNS, sortByParam)
        ? (sortByParam as BinderSortKey)
        : defaults.sortBy,
    sortDir: sortDirParam === 'asc' || sortDirParam === 'desc' ? sortDirParam : defaults.sortDir,
  };
}

export default function App() {
  const [initialLocation] = useState(() => parseLocationState(loadRegistryFilterState()));
  const [activeView, setActiveView] = useState<NavSection>(initialLocation.view);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core data stores
  const [allBinders, setAllBinders] = useState<Binder[]>([]);
  const [filteredBinders, setFilteredBinders] = useState<Binder[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingBinders, setLoadingBinders] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Registry filters (persisted locally and mirrored into the URL for shareable views)
  const [search, setSearch] = useState(initialLocation.search);
  const [statusFilter, setStatusFilter] = useState(initialLocation.statusFilter);
  const [categoryFilter, setCategoryFilter] = useState<number | ''>(
    initialLocation.categoryFilter,
  );
  const [cabinetFilter, setCabinetFilter] = useState(initialLocation.cabinetFilter);
  const [columnFilters, setColumnFilters] = useState<BinderColumnFilters>(
    initialLocation.columnFilters,
  );
  const [sortBy, setSortBy] = useState<BinderSortKey>(initialLocation.sortBy);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialLocation.sortDir);
  const listRequestSeqRef = useRef(0);

  useEffect(() => {
    saveFilterState(REGISTRY_FILTER_STORAGE_KEY, {
      search,
      statusFilter,
      categoryFilter,
      cabinetFilter,
      columnFilters,
    } satisfies PersistedRegistryFilters);
  }, [search, statusFilter, categoryFilter, cabinetFilter, columnFilters]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (activeView !== 'binders') params.set('view', activeView);
    if (search.trim() !== '') params.set('q', search);
    if (statusFilter) params.set('status', statusFilter);
    if (categoryFilter !== '') params.set('category', String(categoryFilter));
    if (cabinetFilter) params.set('cabinet', cabinetFilter);
    if (countActiveBinderColumnFilters(columnFilters) > 0) {
      params.set('columns', JSON.stringify(columnFilters));
    }
    if (sortBy !== 'updatedAt') params.set('sortBy', sortBy);
    if (sortDir !== 'desc') params.set('sortDir', sortDir);
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [
    activeView,
    search,
    statusFilter,
    categoryFilter,
    cabinetFilter,
    columnFilters,
    sortBy,
    sortDir,
  ]);

  // Modals & Drawers
  const [quickFindOpen, setQuickFindOpen] = useState(false);
  const [inspectedBinderId, setInspectedBinderId] = useState<number | null>(null);
  const [labelSeedIds, setLabelSeedIds] = useState<number[] | undefined>(undefined);

  const loadReferenceData = useCallback(async () => {
    try {
      const [locs, cats, unfiltered] = await Promise.all([
        api.getLocations(),
        api.getCategories(),
        api.getBinders({}),
      ]);
      setLocations(locs);
      setCategories(cats);
      setAllBinders(unfiltered);
      setLoadError('');
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach DocClassifier server.');
    }
  }, []);

  const loadFilteredBinders = useCallback(async () => {
    const seq = ++listRequestSeqRef.current;
    setLoadingBinders(true);
    try {
      const rows = await api.getBinders({
        search,
        status: statusFilter,
        categoryId: categoryFilter,
        cabinet: cabinetFilter,
        statusIn: columnFilters.statuses,
        categoryIds: columnFilters.categoryIds,
        cabinetIn: columnFilters.cabinets,
        shelfIn: columnFilters.shelves,
        dueDateBefore: columnFilters.dueDateBefore,
        dueDateAfter: columnFilters.dueDateAfter,
        dateCoverageContains: columnFilters.dateCoverage.trim(),
        borrowerContains: columnFilters.borrower.trim(),
        qrTokenPrefix: columnFilters.qrToken.trim(),
        binderCodePrefix: columnFilters.binderCode.trim(),
        sortBy,
        sortDir,
      });
      // Discard stale responses so a slow earlier query cannot overwrite a newer one.
      if (seq !== listRequestSeqRef.current) return;
      setFilteredBinders(applyResidualBinderFilters(rows, columnFilters));
      setLoadError('');
    } catch (err: unknown) {
      if (seq !== listRequestSeqRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Failed to load binders.');
    } finally {
      if (seq === listRequestSeqRef.current) setLoadingBinders(false);
    }
  }, [search, statusFilter, categoryFilter, cabinetFilter, columnFilters, sortBy, sortDir]);

  const refreshAll = useCallback(() => {
    loadReferenceData();
    loadFilteredBinders();
  }, [loadReferenceData, loadFilteredBinders]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadFilteredBinders();
    }, 100);
    return () => clearTimeout(timer);
  }, [loadFilteredBinders]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K and Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickFindOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setQuickFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const borrowedCount = useMemo(
    () => allBinders.filter((b) => b.status === 'borrowed').length,
    [allBinders]
  );

  const overdueCount = useMemo(
    () => allBinders.filter((b) => isBinderOverdue(b.status, b.dueDate)).length,
    [allBinders]
  );

  const handleSortChange = (col: string) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else if (Object.prototype.hasOwnProperty.call(BINDER_SORT_COLUMNS, col)) {
      const key = col as BinderSortKey;
      setSortBy(key);
      setSortDir(BINDER_SORT_COLUMNS[key].defaultDir);
    }
  };

  const handleOpenPrintLabels = (targetBinders: Binder[]) => {
    setLabelSeedIds(targetBinders.map((b) => b.id));
    setActiveView('labels');
  };

  const isMacPlatform =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
  const shortcutLabel = isMacPlatform ? '⌘\u00A0K' : 'Ctrl\u00A0K';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F8FAFC] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-orange-600 focus:px-4 focus:py-2 focus:text-xs focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>
      <Sidebar
        activeView={activeView}
        onSelectView={(view) => {
          if (view !== 'labels') setLabelSeedIds(undefined);
          setActiveView(view);
        }}
        totalBinders={allBinders.length}
        overdueCount={overdueCount}
        borrowedCount={borrowedCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Top Bar Contract: Breadcrumb on Left, Quick Find + Primary CTA on Right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-6 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded border border-slate-200"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">Registry</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {VIEW_TITLES[activeView]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setQuickFindOpen(true)}
              aria-keyshortcuts="Control+K Meta+K"
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span className="hidden sm:inline">Quick Find</span>
              <kbd
                aria-hidden="true"
                className="font-mono text-[10px] px-1.5 py-0.5 bg-white border border-slate-200 rounded text-slate-500"
              >
                {shortcutLabel}
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('batch-scanner')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Batch Scan</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Scroll Area */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto p-4 sm:p-6 focus:outline-none focus-visible:outline-none"
        >
          <div className="max-w-[1360px] mx-auto space-y-4">
            {loadError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700 no-print"
              >
                <span>
                  Could not refresh data: {loadError} Check that the server is running, then try again.
                </span>
                <button
                  type="button"
                  onClick={refreshAll}
                  className="rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            )}

            {activeView === 'binders' && (
              <BinderRegistryView
                binders={filteredBinders}
                totalCount={allBinders.length}
                loading={loadingBinders}
                locations={locations}
                categories={categories}
                search={search}
                onSearchChange={setSearch}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={setCategoryFilter}
                cabinetFilter={cabinetFilter}
                onCabinetFilterChange={setCabinetFilter}
                columnFilters={columnFilters}
                onColumnFiltersChange={setColumnFilters}
                sortBy={sortBy}
                sortDir={sortDir}
                onSortChange={handleSortChange}
                onSelectBinder={(b) => setInspectedBinderId(b.id)}
                onStartBatchScan={() => setActiveView('batch-scanner')}
                onPrintSelectedLabels={handleOpenPrintLabels}
                onRefresh={refreshAll}
              />
            )}

            {activeView === 'batch-scanner' && (
              <BatchScannerView
                locations={locations}
                categories={categories}
                onBatchCommitted={(created, openLabels) => {
                  refreshAll();
                  if (openLabels && created.length > 0) {
                    setLabelSeedIds(created.map((c) => c.id));
                    setActiveView('labels');
                  }
                }}
              />
            )}

            {activeView === 'ocr-training' && <EngineView />}

            {activeView === 'qr-scanner' && (
              <QrScannerView locations={locations} onRefresh={refreshAll} />
            )}

            {activeView === 'locations' && (
              <LocationsView
                locations={locations}
                binders={allBinders}
                onSelectBinder={(b) => setInspectedBinderId(b.id)}
                onRefresh={refreshAll}
              />
            )}

            {activeView === 'categories' && (
              <CategoriesView
                categories={categories}
                onFilterByCategory={(catId) => {
                  setCategoryFilter(catId);
                  setActiveView('binders');
                }}
                onRefresh={refreshAll}
              />
            )}

            {(activeView === 'circulation' || activeView === 'overdue') && (
              <CirculationView
                mode={activeView}
                binders={allBinders}
                onSelectBinder={(b) => setInspectedBinderId(b.id)}
                onRefresh={refreshAll}
              />
            )}

            {activeView === 'audits' && (
              <AuditsView locations={locations} onRefresh={refreshAll} />
            )}

            {activeView === 'labels' && (
              <QrLabelsView
                binders={allBinders}
                locations={locations}
                initialSelectedIds={labelSeedIds}
              />
            )}

            {activeView === 'reports' && <ReportsView />}
          </div>
        </main>
      </div>

      <QuickFindModal
        open={quickFindOpen}
        onClose={() => setQuickFindOpen(false)}
        onSelectBinder={(b) => setInspectedBinderId(b.id)}
      />

      <BinderDetailDrawer
        binderId={inspectedBinderId}
        locations={locations}
        categories={categories}
        onClose={() => setInspectedBinderId(null)}
        onUpdated={refreshAll}
        onPrintSingleLabel={(b) => {
          setInspectedBinderId(null);
          handleOpenPrintLabels([b]);
        }}
      />
    </div>
  );
}
