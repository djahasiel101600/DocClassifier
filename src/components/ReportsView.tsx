import { useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { ReportsSummary } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime } from '../lib/imageUtils';
import { SortDir, SortState, flipSort, matchesSearch, sortRows } from '../lib/listQuery';
import { ListToolbar, SortSelect } from './ListControls';

const CATEGORY_SORT_OPTIONS = [
  { key: 'count', label: 'Count' },
  { key: 'name', label: 'Name' },
  { key: 'codePrefix', label: 'Code Prefix' },
];

const CATEGORY_SORT_DEFAULTS: Record<string, SortDir> = {
  count: 'desc',
  name: 'asc',
  codePrefix: 'asc',
};

const CABINET_SORT_OPTIONS = [
  { key: 'binderCount', label: 'Binders' },
  { key: 'capacity', label: 'Capacity' },
  { key: 'cabinet', label: 'Cabinet' },
];

const CABINET_SORT_DEFAULTS: Record<string, SortDir> = {
  binderCount: 'desc',
  capacity: 'desc',
  cabinet: 'asc',
};

const MOVEMENT_SORT_OPTIONS = [
  { key: 'createdAt', label: 'Timestamp' },
  { key: 'action', label: 'Action' },
  { key: 'binderCode', label: 'Binder ID' },
  { key: 'binderTitle', label: 'Binder' },
  { key: 'actorName', label: 'Handler / Borrower' },
];

const MOVEMENT_SORT_DEFAULTS: Record<string, SortDir> = {
  createdAt: 'desc',
  action: 'asc',
  binderCode: 'asc',
  binderTitle: 'asc',
  actorName: 'asc',
};

export function ReportsView() {
  const [report, setReport] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [categorySort, setCategorySort] = useState<SortState>({ by: 'count', dir: 'desc' });
  const [cabinetSort, setCabinetSort] = useState<SortState>({ by: 'binderCount', dir: 'desc' });
  const [movementQuery, setMovementQuery] = useState('');
  const [movementSort, setMovementSort] = useState<SortState>({ by: 'createdAt', dir: 'desc' });

  useEffect(() => {
    api
      .getReports()
      .then((data) => setReport(data))
      .finally(() => setLoading(false));
  }, []);

  const sortedCategories = useMemo(() => {
    if (!report) return [];
    return sortRows(report.byCategory, categorySort.by, categorySort.dir, {
      count: (c) => c.count,
      name: (c) => c.name,
      codePrefix: (c) => c.codePrefix,
    });
  }, [report, categorySort]);

  const sortedCabinets = useMemo(() => {
    if (!report) return [];
    return sortRows(report.byCabinet, cabinetSort.by, cabinetSort.dir, {
      binderCount: (c) => c.binderCount,
      capacity: (c) => c.capacity,
      cabinet: (c) => c.cabinet,
    });
  }, [report, cabinetSort]);

  const visibleMovements = useMemo(() => {
    if (!report) return [];
    const filtered = report.recentMovements.filter((m) =>
      matchesSearch(movementQuery, m.binderCode, m.binderTitle, m.action, m.actorName)
    );
    return sortRows(filtered, movementSort.by, movementSort.dir, {
      createdAt: (m) => m.createdAt,
      action: (m) => m.action,
      binderCode: (m) => m.binderCode,
      binderTitle: (m) => m.binderTitle,
      actorName: (m) => m.actorName,
    });
  }, [report, movementQuery, movementSort]);

  const handleCategorySort = (key: string) => {
    setCategorySort((prev) => flipSort(prev, key, CATEGORY_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleCabinetSort = (key: string) => {
    setCabinetSort((prev) => flipSort(prev, key, CABINET_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleMovementSort = (key: string) => {
    setMovementSort((prev) => flipSort(prev, key, MOVEMENT_SORT_DEFAULTS[key] ?? 'asc'));
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center text-xs text-slate-500">
        Generating inventory & circulation report...
      </div>
    );
  }

  if (!report) return null;

  const { totals, recentMovements } = report;
  const maxCategoryCount = Math.max(1, ...sortedCategories.map((c) => c.count));

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Total Indexed Binders</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {totals.totalBinders}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Across {totals.totalLocations} shelf locations
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">On Shelf (Ready to Pull)</div>
          <div className="text-2xl font-display font-bold text-emerald-700 tabular-nums mt-1">
            {totals.availableCount + totals.relocatedCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {totals.relocatedCount} relocated to overflow
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Currently Checked Out</div>
          <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
            {totals.borrowedCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {totals.overdueCount} overdue return{totals.overdueCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Missing / Unaccounted</div>
          <div className="text-2xl font-display font-bold text-red-700 tabular-nums mt-1">
            {totals.missingCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {totals.totalCategories} active document categories
          </div>
        </div>
      </div>

      {/* Category & Cabinet Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <BarChart3 className="w-4 h-4 text-orange-600" />
              <span>Binders by Document Category</span>
            </div>
            <SortSelect
              sortBy={categorySort.by}
              sortDir={categorySort.dir}
              options={CATEGORY_SORT_OPTIONS}
              onSortChange={handleCategorySort}
              onDirToggle={() => handleCategorySort(categorySort.by)}
            />
          </div>
          <div className="space-y-3">
            {sortedCategories.map((cat) => {
              const widthPct = Math.round((cat.count / maxCategoryCount) * 100);
              return (
                <div key={cat.codePrefix} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate pr-3">
                      <span className="font-mono text-slate-500 mr-1.5">{cat.codePrefix}</span>
                      {cat.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700 shrink-0">{cat.count}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-orange-600" style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900">Cabinet Storage Capacity</div>
            <SortSelect
              sortBy={cabinetSort.by}
              sortDir={cabinetSort.dir}
              options={CABINET_SORT_OPTIONS}
              onSortChange={handleCabinetSort}
              onDirToggle={() => handleCabinetSort(cabinetSort.by)}
            />
          </div>
          <div className="space-y-3">
            {sortedCabinets.map((cab) => {
              const pct = Math.min(100, Math.round((cab.binderCount / Math.max(1, cab.capacity)) * 100));
              return (
                <div key={`${cab.zone}-${cab.cabinet}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {cab.cabinet} <span className="text-slate-500 font-normal">· {cab.zone} ({cab.shelfCount} shelves)</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {cab.binderCount} / {cab.capacity}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${pct > 85 ? 'bg-amber-600' : 'bg-slate-800'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-slate-900">Recent Desk Circulation Activity</span>
          <ListToolbar
            query={movementQuery}
            onQueryChange={setMovementQuery}
            placeholder="Search binder, action, handler..."
            inputWidthClass="w-48 sm:w-56"
            shown={visibleMovements.length}
            total={recentMovements.length}
            isFiltered={movementQuery.trim() !== ''}
            onClearFilters={() => setMovementQuery('')}
          >
            <SortSelect
              sortBy={movementSort.by}
              sortDir={movementSort.dir}
              options={MOVEMENT_SORT_OPTIONS}
              onSortChange={handleMovementSort}
              onDirToggle={() => handleMovementSort(movementSort.by)}
            />
          </ListToolbar>
        </div>
        <div className="divide-y divide-slate-100">
          {visibleMovements.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              {recentMovements.length === 0
                ? 'No recent circulation activity.'
                : 'No activity matches the current filters.'}
            </div>
          ) : (
            visibleMovements.map((m) => (
              <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-mono text-slate-500 mr-2">{m.binderCode}</span>
                  <span className="font-medium text-slate-900">{m.binderTitle}</span>
                  <span className="text-slate-500 capitalize"> — {m.action.replace('_', ' ')}</span>
                  {m.actorName && <span className="text-slate-600"> by {m.actorName}</span>}
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                  {formatShortDateTime(m.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
