import { useEffect, useMemo, useState } from 'react';
import { Check, CheckSquare, Plus, QrCode, XCircle } from 'lucide-react';
import { AuditDetail, AuditSummary, LocationItem } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime } from '../lib/imageUtils';
import { SortDir, SortState, flipSort, matchesSearch, sortRows } from '../lib/listQuery';
import { CoverThumbnail } from './CoverThumbnail';
import { FilterSelect, ListToolbar, SortSelect } from './ListControls';

interface AuditsViewProps {
  locations: LocationItem[];
  onRefresh: () => void;
}

const RUN_SORT_OPTIONS = [
  { key: 'createdAt', label: 'Created' },
  { key: 'title', label: 'Title' },
  { key: 'status', label: 'Status' },
  { key: 'verifiedCount', label: 'Verified Count' },
];

const RUN_SORT_DEFAULTS: Record<string, SortDir> = {
  createdAt: 'desc',
  title: 'asc',
  status: 'asc',
  verifiedCount: 'desc',
};

const RUN_ACCESSORS = {
  createdAt: (a: AuditSummary) => a.createdAt,
  title: (a: AuditSummary) => a.title,
  status: (a: AuditSummary) => a.status,
  verifiedCount: (a: AuditSummary) => a.verifiedCount,
};

const ITEM_SORT_OPTIONS = [
  { key: '', label: 'Server order (pending first)' },
  { key: 'binderCode', label: 'Binder ID' },
  { key: 'title', label: 'Binder' },
  { key: 'result', label: 'Result' },
  { key: 'expectedLocationLabel', label: 'Expected Shelf' },
];

const ITEM_SORT_DEFAULTS: Record<string, SortDir> = {
  binderCode: 'asc',
  title: 'asc',
  result: 'asc',
  expectedLocationLabel: 'asc',
};

const ITEM_ACCESSORS = {
  binderCode: (i: AuditDetail['items'][number]) => i.binderCode,
  title: (i: AuditDetail['items'][number]) => i.title,
  result: (i: AuditDetail['items'][number]) => i.result,
  expectedLocationLabel: (i: AuditDetail['items'][number]) => i.expectedLocationLabel,
};

type RunStatusFilter = 'all' | 'in_progress' | 'completed';
type ItemResultFilter = 'all' | 'pending' | 'verified' | 'missing' | 'misplaced';

export function AuditsView({ locations, onRefresh }: AuditsViewProps) {
  const [audits, setAudits] = useState<AuditSummary[]>([]);
  const [activeAudit, setActiveAudit] = useState<AuditDetail | null>(null);
  const [title, setTitle] = useState('');
  const [locationId, setLocationId] = useState<number | ''>('');
  const [auditorName, setAuditorName] = useState('Records Officer');
  const [scanToken, setScanToken] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [runQuery, setRunQuery] = useState('');
  const [runStatus, setRunStatus] = useState<RunStatusFilter>('all');
  const [runSort, setRunSort] = useState<SortState>({ by: 'createdAt', dir: 'desc' });
  const [itemQuery, setItemQuery] = useState('');
  const [itemResult, setItemResult] = useState<ItemResultFilter>('all');
  const [itemSort, setItemSort] = useState<SortState>({ by: '', dir: 'asc' });

  const visibleAudits = useMemo(() => {
    const filtered = audits.filter(
      (a) =>
        (runStatus === 'all' || a.status === runStatus) &&
        matchesSearch(runQuery, a.title, a.auditorName, a.locationLabel)
    );
    return sortRows(filtered, runSort.by, runSort.dir, RUN_ACCESSORS);
  }, [audits, runQuery, runStatus, runSort]);

  const visibleItems = useMemo(() => {
    if (!activeAudit) return [];
    const filtered = activeAudit.items.filter(
      (item) =>
        (itemResult === 'all' || item.result === itemResult) &&
        matchesSearch(
          itemQuery,
          item.title,
          item.binderCode,
          item.qrToken,
          item.expectedLocationLabel
        )
    );
    return sortRows(filtered, itemSort.by, itemSort.dir, ITEM_ACCESSORS);
  }, [activeAudit, itemQuery, itemResult, itemSort]);

  const handleRunSort = (key: string) => {
    setRunSort((prev) => flipSort(prev, key, RUN_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleItemSort = (key: string) => {
    setItemSort((prev) => flipSort(prev, key, ITEM_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const loadAudits = async () => {
    try {
      const list = await api.getAudits();
      setAudits(list);
      if (activeAudit) {
        const detail = await api.getAuditDetail(activeAudit.id);
        setActiveAudit(detail);
      } else if (list.length > 0 && !activeAudit) {
        const detail = await api.getAuditDetail(list[0].id);
        setActiveAudit(detail);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load audits.');
    }
  };

  useEffect(() => {
    loadAudits();
  }, []);

  const handleCreateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    try {
      const created = await api.createAudit({
        title: title.trim() || `Shelf Audit ${new Date().toISOString().slice(0, 10)}`,
        locationId: locationId === '' ? null : Number(locationId),
        auditorName: auditorName.trim() || 'Records Officer',
      });
      setTitle('');
      const detail = await api.getAuditDetail(created.id);
      setActiveAudit(detail);
      const list = await api.getAudits();
      setAudits(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create audit.');
    } finally {
      setCreating(false);
    }
  };

  const handleScanToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAudit || !scanToken.trim()) return;
    setError('');
    try {
      await api.scanAuditItem(activeAudit.id, { token: scanToken.trim(), result: 'verified' });
      setScanToken('');
      const detail = await api.getAuditDetail(activeAudit.id);
      setActiveAudit(detail);
      const list = await api.getAudits();
      setAudits(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Binder token not recognized.');
    }
  };

  const handleMarkItem = async (binderId: number, result: 'verified' | 'missing' | 'pending') => {
    if (!activeAudit) return;
    setError('');
    try {
      await api.scanAuditItem(activeAudit.id, { binderId, result });
      const detail = await api.getAuditDetail(activeAudit.id);
      setActiveAudit(detail);
      const list = await api.getAudits();
      setAudits(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update item.');
    }
  };

  const handleCompleteAudit = async () => {
    if (!activeAudit) return;
    setError('');
    try {
      await api.completeAudit(activeAudit.id);
      const detail = await api.getAuditDetail(activeAudit.id);
      setActiveAudit(detail);
      const list = await api.getAudits();
      setAudits(list);
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to finalize audit.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Start Audit + History */}
      <div className="lg:col-span-4 space-y-4">
        <form onSubmit={handleCreateAudit} className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Plus className="w-4 h-4 text-orange-600" />
            <span>Start Shelf Audit</span>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Audit Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Shelf Audit ${new Date().toISOString().slice(0, 10)}`}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Target Shelf</label>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="">All Shelved Binders</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.cabinet} · {loc.shelf} ({loc.binderCount ?? 0} binders)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Auditor Name</label>
            <input
              type="text"
              value={auditorName}
              onChange={(e) => setAuditorName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full py-2 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {creating ? 'Starting...' : 'Create Audit Checklist'}
          </button>
        </form>

        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-900">
            Audit Runs ({audits.length})
          </div>
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/40">
            <ListToolbar
              query={runQuery}
              onQueryChange={setRunQuery}
              placeholder="Search title, auditor, shelf..."
              inputWidthClass="w-44 sm:w-48"
              shown={visibleAudits.length}
              total={audits.length}
              isFiltered={runQuery.trim() !== '' || runStatus !== 'all'}
              onClearFilters={() => {
                setRunQuery('');
                setRunStatus('all');
              }}
            >
              <FilterSelect
                label="Status"
                value={runStatus}
                onChange={(value) => setRunStatus(value as RunStatusFilter)}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'in_progress', label: 'In Progress' },
                  { value: 'completed', label: 'Completed' },
                ]}
              />
              <SortSelect
                sortBy={runSort.by}
                sortDir={runSort.dir}
                options={RUN_SORT_OPTIONS}
                onSortChange={handleRunSort}
                onDirToggle={() => handleRunSort(runSort.by)}
              />
            </ListToolbar>
          </div>
          {audits.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No shelf audits run yet.
            </div>
          ) : visibleAudits.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No audits match the current filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleAudits.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={async () => {
                    const detail = await api.getAuditDetail(a.id);
                    setActiveAudit(detail);
                  }}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    activeAudit?.id === a.id ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">{a.title}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        a.status === 'completed' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {a.status === 'completed' ? 'Completed' : 'In Progress'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {a.locationLabel} · Verified {a.verifiedCount}/{a.expectedCount}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Active Audit Verification Checklist */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
        {error && (
          <div className="m-4 p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700">
            {error}
          </div>
        )}

        {!activeAudit ? (
          <div className="px-6 py-16 text-center space-y-2">
            <CheckSquare className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-900">Select or Start a Shelf Audit</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Verify physical binders sitting on a cabinet shelf by scanning their QR tokens or marking them off one by one.
            </p>
          </div>
        ) : (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{activeAudit.title}</h3>
                <div className="text-xs text-slate-500">
                  {activeAudit.locationLabel} · Auditor: {activeAudit.auditorName} ·{' '}
                  <span className="font-mono tabular-nums">
                    {activeAudit.verifiedCount}/{activeAudit.expectedCount} verified
                  </span>
                </div>
              </div>
              {activeAudit.status === 'in_progress' ? (
                <button
                  type="button"
                  onClick={handleCompleteAudit}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Check className="w-3.5 h-3.5" />
                  Finalize Audit
                </button>
              ) : (
                <span className="text-xs font-medium text-emerald-700">
                  Completed {formatShortDateTime(activeAudit.completedAt)}
                </span>
              )}
            </div>

            {activeAudit.status === 'in_progress' && (
              <form
                onSubmit={handleScanToken}
                className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex gap-2"
              >
                <div className="relative flex-1">
                  <QrCode className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={scanToken}
                    onChange={(e) => setScanToken(e.target.value)}
                    placeholder="Scan QR token or enter BND-XXXX to verify on shelf..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!scanToken.trim()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  Verify Scan
                </button>
              </form>
            )}

            <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/40">
              <ListToolbar
                query={itemQuery}
                onQueryChange={setItemQuery}
                placeholder="Search binder, ID, token, shelf..."
                shown={visibleItems.length}
                total={activeAudit.items.length}
                isFiltered={itemQuery.trim() !== '' || itemResult !== 'all'}
                onClearFilters={() => {
                  setItemQuery('');
                  setItemResult('all');
                }}
              >
                <FilterSelect
                  label="Result"
                  value={itemResult}
                  onChange={(value) => setItemResult(value as ItemResultFilter)}
                  options={[
                    { value: 'all', label: 'All Results' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'verified', label: 'Verified' },
                    { value: 'missing', label: 'Missing' },
                    { value: 'misplaced', label: 'Misplaced' },
                  ]}
                />
                <SortSelect
                  sortBy={itemSort.by}
                  sortDir={itemSort.dir}
                  options={ITEM_SORT_OPTIONS}
                  onSortChange={handleItemSort}
                  onDirToggle={() => handleItemSort(itemSort.by)}
                />
              </ListToolbar>
            </div>

            <div className="divide-y divide-slate-100">
              {visibleItems.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500">
                  {activeAudit.items.length === 0
                    ? 'No shelved binders expected in this audit scope.'
                    : 'No audit items match the current filters.'}
                </div>
              ) : (
                visibleItems.map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <CoverThumbnail src={item.coverImageUrl} alt={item.title} className="w-8 h-10" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">{item.title}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {item.binderCode} · {item.qrToken} · {item.expectedLocationLabel || 'Unassigned'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.result === 'verified' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <Check className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      ) : item.result === 'missing' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                          <XCircle className="w-3.5 h-3.5" />
                          Missing
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">Pending</span>
                      )}

                      {activeAudit.status === 'in_progress' && (
                        <div className="flex items-center gap-1 ml-2">
                          <button
                            type="button"
                            onClick={() => handleMarkItem(item.binderId, 'verified')}
                            className="px-2 py-1 text-[11px] font-medium rounded border border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          >
                            Present
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkItem(item.binderId, 'missing')}
                            className="px-2 py-1 text-[11px] font-medium rounded border border-red-200 text-red-700 hover:bg-red-50"
                          >
                            Missing
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
