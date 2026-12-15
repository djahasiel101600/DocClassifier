import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, ScanLine, Search } from 'lucide-react';
import { Binder, CategoryItem, LocationItem } from './types';
import { api } from './lib/api';
import { isBinderOverdue } from './lib/imageUtils';
import { BINDER_SORT_COLUMNS, type BinderSortKey } from './lib/listSort';
import {
  applyResidualBinderFilters,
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

function loadRegistryFilterState() {
  const raw = loadFilterState<PersistedRegistryFilters>(REGISTRY_FILTER_STORAGE_KEY, {});
  return {
    search: typeof raw.search === 'string' ? raw.search : '',
    statusFilter: typeof raw.statusFilter === 'string' ? raw.statusFilter : '',
    categoryFilter: typeof raw.categoryFilter === 'number' ? raw.categoryFilter : ('' as const),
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

export default function App() {
  const [activeView, setActiveView] = useState<NavSection>('binders');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core data stores
  const [allBinders, setAllBinders] = useState<Binder[]>([]);
  const [filteredBinders, setFilteredBinders] = useState<Binder[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingBinders, setLoadingBinders] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Registry filters (persisted per view so users return to their configuration)
  const [initialRegistryFilters] = useState(loadRegistryFilterState);
  const [search, setSearch] = useState(initialRegistryFilters.search);
  const [statusFilter, setStatusFilter] = useState(initialRegistryFilters.statusFilter);
  const [categoryFilter, setCategoryFilter] = useState<number | ''>(
    initialRegistryFilters.categoryFilter,
  );
  const [cabinetFilter, setCabinetFilter] = useState(initialRegistryFilters.cabinetFilter);
  const [columnFilters, setColumnFilters] = useState<BinderColumnFilters>(
    initialRegistryFilters.columnFilters,
  );
  const [sortBy, setSortBy] = useState<BinderSortKey>('updatedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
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

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F8FAFC] text-[#0F172A]">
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
              <Menu className="w-4 h-4" />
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
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Quick find</span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 bg-white border border-slate-200 rounded text-slate-500">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('batch-scanner')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>New Batch Scan</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Scroll Area */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-[1360px] mx-auto space-y-4">
            {loadError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700 no-print">
                {loadError}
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
