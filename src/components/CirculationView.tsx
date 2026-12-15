import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History, RotateCcw } from 'lucide-react';
import { Binder, CirculationLog } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime, isBinderOverdue } from '../lib/imageUtils';
import {
  SortDir,
  SortState,
  flipSort,
  matchesSearch,
  sortRows,
} from '../lib/listQuery';
import { CIRCULATION_SORT_COLUMNS, CIRCULATION_SORT_LIST } from '../lib/listSort';
import { ListToolbar, SortSelect, SortableTh } from './ListControls';
import { StatusIndicator } from './StatusIndicator';

interface CirculationViewProps {
  mode: 'circulation' | 'overdue';
  binders: Binder[];
  onSelectBinder: (binder: Binder) => void;
  onRefresh: () => void;
}

const LOAN_SORT_OPTIONS = [
  { key: 'dueDate', label: 'Due Date' },
  { key: 'title', label: 'Binder' },
  { key: 'binderCode', label: 'Binder ID' },
  { key: 'borrower', label: 'Borrower' },
  { key: 'department', label: 'Department' },
  { key: 'homeLocation', label: 'Home Shelf' },
];

const LOAN_SORT_DEFAULTS: Record<string, SortDir> = {
  title: 'asc',
  binderCode: 'asc',
  borrower: 'asc',
  department: 'asc',
  homeLocation: 'asc',
  dueDate: 'asc',
};

const LOAN_ACCESSORS = {
  title: (b: Binder) => b.title,
  binderCode: (b: Binder) => b.binderCode,
  borrower: (b: Binder) => b.currentBorrower,
  department: (b: Binder) => b.borrowerDept,
  homeLocation: (b: Binder) => b.homeLocationLabel,
  dueDate: (b: Binder) => b.dueDate,
};

const INITIAL_VISIBLE_ROWS = 50;

function circulationDefaultDir(key: string): SortDir {
  const meta = (CIRCULATION_SORT_COLUMNS as Record<string, { defaultDir: SortDir }>)[key];
  return meta?.defaultDir ?? 'desc';
}

export function CirculationView({
  mode,
  binders,
  onSelectBinder,
  onRefresh,
}: CirculationViewProps) {
  const [logs, setLogs] = useState<CirculationLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [actionFilter, setActionFilter] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logSort, setLogSort] = useState<SortState>({ by: 'createdAt', dir: 'desc' });
  const [loanQuery, setLoanQuery] = useState('');
  const [loanSort, setLoanSort] = useState<SortState>({ by: 'dueDate', dir: 'asc' });
  const [returningId, setReturningId] = useState<number | null>(null);
  const [visibleLoanCount, setVisibleLoanCount] = useState(INITIAL_VISIBLE_ROWS);
  const [visibleLogCount, setVisibleLogCount] = useState(INITIAL_VISIBLE_ROWS);
  const logRequestSeqRef = useRef(0);

  const borrowedBinders = useMemo(
    () => binders.filter((b) => b.status === 'borrowed'),
    [binders]
  );

  const overdueBinders = useMemo(
    () => borrowedBinders.filter((b) => isBinderOverdue(b.status, b.dueDate)),
    [borrowedBinders]
  );

  useEffect(() => {
    if (mode !== 'circulation') return;
    const seq = ++logRequestSeqRef.current;
    setLoadingLogs(true);
    api
      .getCirculationLogs(actionFilter, {
        search: logSearch,
        sortBy: logSort.by,
        sortDir: logSort.dir,
      })
      .then((rows) => {
        if (seq === logRequestSeqRef.current) setLogs(rows);
      })
      .catch(() => {
        if (seq === logRequestSeqRef.current) setLogs([]);
      })
      .finally(() => {
        if (seq === logRequestSeqRef.current) setLoadingLogs(false);
      });
  }, [mode, actionFilter, logSearch, logSort.by, logSort.dir, binders]);

  const handleQuickReturn = async (binder: Binder) => {
    setReturningId(binder.id);
    try {
      await api.circulateBinder(binder.id, {
        action: 'returned',
        targetLocationId: binder.homeLocationId,
        notes: 'Returned from circulation desk',
      });
      onRefresh();
    } finally {
      setReturningId(null);
    }
  };

  const totalLoans = mode === 'overdue' ? overdueBinders.length : borrowedBinders.length;
  const loanBase = mode === 'overdue' ? overdueBinders : borrowedBinders;

  const activeLoans = useMemo(() => {
    const filtered = loanBase.filter((b) =>
      matchesSearch(
        loanQuery,
        b.title,
        b.binderCode,
        b.currentBorrower,
        b.borrowerDept,
        b.homeLocationLabel
      )
    );
    return sortRows(filtered, loanSort.by, loanSort.dir, LOAN_ACCESSORS);
  }, [loanBase, loanQuery, loanSort]);

  const visibleLoans = activeLoans.slice(0, visibleLoanCount);
  const remainingLoans = Math.max(0, activeLoans.length - visibleLoans.length);
  const visibleLogs = useMemo(() => logs.slice(0, visibleLogCount), [logs, visibleLogCount]);
  const remainingLogs = Math.max(0, logs.length - visibleLogs.length);

  useEffect(() => {
    setVisibleLoanCount(INITIAL_VISIBLE_ROWS);
  }, [activeLoans]);

  useEffect(() => {
    setVisibleLogCount(INITIAL_VISIBLE_ROWS);
  }, [logs]);

  const handleLoanSort = (column: string) => {
    setLoanSort((prev) => flipSort(prev, column, LOAN_SORT_DEFAULTS[column] ?? 'asc'));
  };

  const activeLoansEmptyMessage =
    loanQuery.trim() !== ''
      ? `No binders match "${loanQuery.trim()}".`
      : mode === 'overdue'
        ? 'No overdue binders — all loans are within their return window.'
        : 'All physical binders are currently accounted for on shelves.';

  return (
    <div className="space-y-5">
      {/* Active Borrowed / Overdue Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            {mode === 'overdue' ? (
              <AlertTriangle className="w-4 h-4 text-red-600" aria-hidden="true" />
            ) : (
              <History className="w-4 h-4 text-orange-600" aria-hidden="true" />
            )}
            <span>
              {mode === 'overdue'
                ? `Overdue Binders (${overdueBinders.length})`
                : `Currently Checked Out (${borrowedBinders.length})`}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Immediate pull-out & borrower visibility
          </span>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/40">
          <ListToolbar
            query={loanQuery}
            onQueryChange={setLoanQuery}
            placeholder="Search title, ID, borrower, shelf…"
            ariaLabel="Search active loans"
            shown={activeLoans.length}
            total={totalLoans}
            isFiltered={loanQuery.trim() !== ''}
            onClearFilters={() => setLoanQuery('')}
          >
            <SortSelect
              sortBy={loanSort.by}
              sortDir={loanSort.dir}
              options={LOAN_SORT_OPTIONS}
              onSortChange={handleLoanSort}
              onDirToggle={() => handleLoanSort(loanSort.by)}
            />
          </ListToolbar>
        </div>

        {activeLoans.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            {activeLoansEmptyMessage}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <SortableTh
                    label="Binder"
                    column="title"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <SortableTh
                    label="Binder ID"
                    column="binderCode"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <SortableTh
                    label="Borrower"
                    column="borrower"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <SortableTh
                    label="Department"
                    column="department"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <SortableTh
                    label="Home Shelf"
                    column="homeLocation"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <SortableTh
                    label="Due Date"
                    column="dueDate"
                    sortBy={loanSort.by}
                    sortDir={loanSort.dir}
                    onSort={handleLoanSort}
                  />
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleLoans.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectBinder(b)}
                        className="font-medium text-slate-900 hover:text-orange-700 text-left"
                      >
                        {b.title}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">{b.binderCode}</td>
                    <td className="px-4 py-2.5">
                      <StatusIndicator status={b.status} dueDate={b.dueDate} borrower={b.currentBorrower} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{b.borrowerDept || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{b.homeLocationLabel || 'Unassigned'}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700">{b.dueDate || 'No due date'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={returningId === b.id}
                        onClick={() => handleQuickReturn(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        {returningId === b.id ? 'Returning…' : 'Return to Shelf'}
                      </button>
                    </td>
                  </tr>
                ))}
                {remainingLoans > 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLoanCount((count) => count + INITIAL_VISIBLE_ROWS)}
                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Show More Loans ({remainingLoans} remaining)
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Movement Ledger */}
      {mode === 'circulation' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900">Complete Movement Ledger</span>
              <span className="text-[11px] text-slate-500">Latest 250 events</span>
            </div>
            <ListToolbar
              query={logSearch}
              onQueryChange={setLogSearch}
              placeholder="Search ledger (binder, actor, notes)…"
              ariaLabel="Search circulation ledger"
              inputWidthClass="w-60 sm:w-72"
              shown={logs.length}
              total={logs.length}
              isFiltered={actionFilter !== '' || logSearch.trim() !== ''}
              onClearFilters={() => {
                setActionFilter('');
                setLogSearch('');
              }}
            >
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                aria-label="Filter ledger by action"
                className="px-2.5 py-1.5 text-xs text-slate-900 border border-slate-200 rounded bg-white"
              >
                <option value="">All Actions</option>
                <option value="indexed">Indexed</option>
                <option value="borrowed">Pulled Out / Borrowed</option>
                <option value="returned">Returned</option>
                <option value="relocated">Relocated</option>
                <option value="audited">Audited</option>
                <option value="marked_missing">Flagged Missing</option>
                <option value="categorized">Category Changed</option>
              </select>
              <SortSelect
                sortBy={logSort.by}
                sortDir={logSort.dir}
                options={CIRCULATION_SORT_LIST}
                onSortChange={(key) =>
                  setLogSort((prev) => flipSort(prev, key, circulationDefaultDir(key)))
                }
                onDirToggle={() =>
                  setLogSort((prev) => flipSort(prev, prev.by, circulationDefaultDir(prev.by)))
                }
              />
            </ListToolbar>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Binder</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Handler / Borrower</th>
                  <th className="px-4 py-2.5">Movement</th>
                  <th className="px-4 py-2.5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loadingLogs ? (
                  <tr>
                    <td
                      colSpan={6}
                      aria-live="polite"
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Loading circulation history…
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No circulation events found.
                    </td>
                  </tr>
                ) : (
                  visibleLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                        {formatShortDateTime(log.createdAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-slate-500 mr-2">{log.binderCode}</span>
                        <span className="font-medium text-slate-900">{log.binderTitle}</span>
                      </td>
                      <td className="px-4 py-2.5 capitalize font-medium text-slate-800 whitespace-nowrap">
                        {log.action.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {log.actorName || '—'}
                        {log.department ? ` · ${log.department}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {log.fromLocationLabel || log.toLocationLabel ? (
                          <span>
                            {log.fromLocationLabel || 'External'} → {log.toLocationLabel || 'Out'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 max-w-[240px] truncate">
                        {log.notes || '—'}
                      </td>
                    </tr>
                  ))
                )}
                {!loadingLogs && remainingLogs > 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleLogCount((count) => count + INITIAL_VISIBLE_ROWS)}
                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Show More Events ({remainingLogs} remaining)
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
