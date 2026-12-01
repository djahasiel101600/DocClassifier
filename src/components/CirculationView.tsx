import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, History, RotateCcw } from 'lucide-react';
import { Binder, CirculationLog } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime, isBinderOverdue } from '../lib/imageUtils';
import { StatusIndicator } from './StatusIndicator';

interface CirculationViewProps {
  mode: 'circulation' | 'overdue';
  binders: Binder[];
  onSelectBinder: (binder: Binder) => void;
  onRefresh: () => void;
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
  const [returningId, setReturningId] = useState<number | null>(null);

  const borrowedBinders = useMemo(
    () => binders.filter((b) => b.status === 'borrowed'),
    [binders]
  );

  const overdueBinders = useMemo(
    () => borrowedBinders.filter((b) => isBinderOverdue(b.status, b.dueDate)),
    [borrowedBinders]
  );

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      const rows = await api.getCirculationLogs(actionFilter);
      setLogs(rows);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (mode === 'circulation') {
      loadLogs();
    }
  }, [mode, actionFilter, binders]);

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

  const activeLoans = mode === 'overdue' ? overdueBinders : borrowedBinders;

  return (
    <div className="space-y-5">
      {/* Active Borrowed / Overdue Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            {mode === 'overdue' ? (
              <AlertTriangle className="w-4 h-4 text-red-600" />
            ) : (
              <History className="w-4 h-4 text-orange-600" />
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

        {activeLoans.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            {mode === 'overdue'
              ? 'No overdue binders — all loans are within their return window.'
              : 'All physical binders are currently accounted for on shelves.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="px-4 py-2.5">Binder</th>
                  <th className="px-4 py-2.5">Binder ID</th>
                  <th className="px-4 py-2.5">Borrower</th>
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Home Shelf</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {activeLoans.map((b) => (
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
                        <RotateCcw className="w-3 h-3" />
                        {returningId === b.id ? 'Returning...' : 'Return to Shelf'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Movement Ledger */}
      {mode === 'circulation' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-slate-900">Complete Movement Ledger</span>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
            >
              <option value="">All Actions</option>
              <option value="indexed">Indexed</option>
              <option value="borrowed">Pulled Out / Borrowed</option>
              <option value="returned">Returned</option>
              <option value="relocated">Relocated</option>
              <option value="audited">Audited</option>
              <option value="marked_missing">Flagged Missing</option>
            </select>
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
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Loading circulation history...
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No circulation events found.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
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
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
