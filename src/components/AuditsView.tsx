import { useEffect, useState } from 'react';
import { Check, CheckSquare, Plus, QrCode, XCircle } from 'lucide-react';
import { AuditDetail, AuditSummary, LocationItem } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime } from '../lib/imageUtils';
import { CoverThumbnail } from './CoverThumbnail';

interface AuditsViewProps {
  locations: LocationItem[];
  onRefresh: () => void;
}

export function AuditsView({ locations, onRefresh }: AuditsViewProps) {
  const [audits, setAudits] = useState<AuditSummary[]>([]);
  const [activeAudit, setActiveAudit] = useState<AuditDetail | null>(null);
  const [title, setTitle] = useState('');
  const [locationId, setLocationId] = useState<number | ''>('');
  const [auditorName, setAuditorName] = useState('Records Officer');
  const [scanToken, setScanToken] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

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
          {audits.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No shelf audits run yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {audits.map((a) => (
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

            <div className="divide-y divide-slate-100">
              {activeAudit.items.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500">
                  No shelved binders expected in this audit scope.
                </div>
              ) : (
                activeAudit.items.map((item) => (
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
