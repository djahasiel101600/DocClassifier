import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  MapPin,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { Binder, CategoryItem, CirculationLog, LocationItem } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime } from '../lib/imageUtils';
import { CoverThumbnail } from './CoverThumbnail';
import { QrCodeImage } from './QrCodeSvg';
import { StatusIndicator } from './StatusIndicator';

interface BinderDetailDrawerProps {
  binderId: number | null;
  locations: LocationItem[];
  categories: CategoryItem[];
  onClose: () => void;
  onUpdated: () => void;
  onPrintSingleLabel: (binder: Binder) => void;
}

type ActionPanel = 'none' | 'borrow' | 'return' | 'relocate';

export function BinderDetailDrawer({
  binderId,
  locations,
  categories,
  onClose,
  onUpdated,
  onPrintSingleLabel,
}: BinderDetailDrawerProps) {
  const [binder, setBinder] = useState<Binder | null>(null);
  const [logs, setLogs] = useState<CirculationLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Metadata edit state
  const [title, setTitle] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [seriesCode, setSeriesCode] = useState('');
  const [dateCoverage, setDateCoverage] = useState('');
  const [volumeInfo, setVolumeInfo] = useState('');
  const [customMetadata, setCustomMetadata] = useState<Record<string, string>>({});
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Circulation action panel
  const [panel, setPanel] = useState<ActionPanel>('none');
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerDept, setBorrowerDept] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [targetLocId, setTargetLocId] = useState<number | ''>('');
  const [actionNotes, setActionNotes] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDetail = async (id: number) => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getBinderById(id);
      setBinder(data.binder);
      setLogs(data.logs);
      setTitle(data.binder.title);
      setUnitCode(data.binder.unitCode || '');
      setSeriesCode(data.binder.seriesCode || '');
      setDateCoverage(data.binder.dateCoverage || '');
      setVolumeInfo(data.binder.volumeInfo || '');
      setCustomMetadata(data.binder.metadata || {});
      setCategoryId(data.binder.categoryId ?? '');
      setNotes(data.binder.notes || '');
      setTargetLocId(data.binder.locationId ?? data.binder.homeLocationId ?? '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load binder details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!binderId) {
      setBinder(null);
      setPanel('none');
      setConfirmDelete(false);
      return;
    }
    loadDetail(binderId);
  }, [binderId]);

  if (!binderId) return null;

  const handleSaveMetadata = async () => {
    if (!binder || !title.trim()) return;
    setSavingMeta(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        unitCode: unitCode.trim() || null,
        seriesCode: seriesCode.trim() || null,
        dateCoverage: dateCoverage.trim() || null,
        volumeInfo: volumeInfo.trim() || null,
        categoryId: categoryId === '' ? null : Number(categoryId),
        notes: notes.trim() || null,
        ...(binder.documentType && binder.schemaVersion
          ? { metadata: customMetadata }
          : {}),
      };
      await api.updateBinder(binder.id, payload);
      await loadDetail(binder.id);
      onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleCirculate = async (action: 'borrowed' | 'returned' | 'relocated' | 'marked_missing') => {
    if (!binder) return;
    setSubmittingAction(true);
    setError('');
    try {
      await api.circulateBinder(binder.id, {
        action,
        actorName: borrowerName.trim() || 'Records Desk',
        department: borrowerDept.trim(),
        dueDate: dueDate || undefined,
        targetLocationId: targetLocId === '' ? null : Number(targetLocId),
        notes: actionNotes.trim(),
      });
      setPanel('none');
      setBorrowerName('');
      setBorrowerDept('');
      setDueDate('');
      setActionNotes('');
      await loadDetail(binder.id);
      onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Circulation update failed.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDelete = async () => {
    if (!binder) return;
    try {
      await api.deleteBinder(binder.id);
      onUpdated();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 no-print" onClick={onClose}>
      <div
        className="w-full max-w-[540px] h-full bg-white border-l border-slate-200 flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {binder ? `${binder.binderCode} · QR ${binder.qrToken}` : 'Loading...'}
            </div>
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {binder?.title || 'Binder Inspector'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {loading && !binder ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading binder record...</div>
          ) : error && !binder ? (
            <div className="p-3 border border-red-200 bg-red-50 text-sm text-red-700 rounded">{error}</div>
          ) : binder ? (
            <>
              {error && (
                <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-700 rounded">
                  {error}
                </div>
              )}

              {/* Cover + QR + Status Header */}
              <div className="flex gap-4 items-start pb-5 border-b border-slate-200">
                <CoverThumbnail
                  src={binder.coverImageUrl}
                  alt={binder.title}
                  className="w-24 h-32"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <StatusIndicator
                    status={binder.status}
                    dueDate={binder.dueDate}
                    borrower={binder.currentBorrower}
                  />
                  <div className="text-xs text-slate-600 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium text-slate-900">
                        {binder.locationLabel || (binder.status === 'borrowed' ? `Checked out from ${binder.homeLocationLabel || 'shelf'}` : 'Unassigned')}
                      </span>
                    </div>
                    {binder.currentBorrower && (
                      <div className="text-slate-600">
                        Held by <span className="font-medium text-slate-900">{binder.currentBorrower}</span>
                        {binder.borrowerDept ? ` (${binder.borrowerDept})` : ''}
                        {binder.dueDate ? ` · Due ${binder.dueDate}` : ''}
                      </div>
                    )}
                    <div className="text-slate-500">
                      Category: <span className="text-slate-700">{binder.categoryName || 'Uncategorized'}</span>
                    </div>
                  </div>
                </div>
                <div className="shrink-0 flex flex-col items-center gap-1.5 border border-slate-200 rounded p-2 bg-white">
                  <QrCodeImage value={binder.qrToken} size={68} />
                  <span className="font-mono text-[10px] text-slate-500">{binder.qrToken}</span>
                </div>
              </div>

              {/* Circulation Quick Actions */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-700">Circulation Operations</div>
                <div className="flex flex-wrap gap-2">
                  {binder.status !== 'borrowed' && (
                    <button
                      type="button"
                      onClick={() => setPanel(panel === 'borrow' ? 'none' : 'borrow')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      Pull Out / Borrow
                    </button>
                  )}
                  {binder.status !== 'available' && (
                    <button
                      type="button"
                      onClick={() => setPanel(panel === 'return' ? 'none' : 'return')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Return to Shelf
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPanel(panel === 'relocate' ? 'none' : 'relocate')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Relocate Shelf
                  </button>
                  <button
                    type="button"
                    onClick={() => onPrintSingleLabel(binder)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print QR Label
                  </button>
                  {binder.status !== 'missing' && (
                    <button
                      type="button"
                      onClick={() => handleCirculate('marked_missing')}
                      disabled={submittingAction}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-red-200 bg-white text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Flag Missing
                    </button>
                  )}
                </div>

                {panel === 'borrow' && (
                  <div className="p-4 border border-slate-200 rounded-md bg-slate-50 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">Record Pull-Out / Loan</div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Borrower / Staff Name *
                        </label>
                        <input
                          type="text"
                          value={borrowerName}
                          onChange={(e) => setBorrowerName(e.target.value)}
                          placeholder="e.g. Elena Santos"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Department / Unit
                        </label>
                        <input
                          type="text"
                          value={borrowerDept}
                          onChange={(e) => setBorrowerDept(e.target.value)}
                          placeholder="e.g. Internal Audit"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Expected Return Date
                        </label>
                        <input
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Purpose / Notes
                        </label>
                        <input
                          type="text"
                          value={actionNotes}
                          onChange={(e) => setActionNotes(e.target.value)}
                          placeholder="Audit review, signature..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPanel('none')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submittingAction || !borrowerName.trim()}
                        onClick={() => handleCirculate('borrowed')}
                        className="px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                      >
                        {submittingAction ? 'Saving...' : 'Confirm Pull-Out'}
                      </button>
                    </div>
                  </div>
                )}

                {panel === 'return' && (
                  <div className="p-4 border border-slate-200 rounded-md bg-slate-50 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">Return Binder to Shelf</div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Destination Cabinet & Shelf
                      </label>
                      <select
                        value={targetLocId}
                        onChange={(e) => setTargetLocId(e.target.value ? Number(e.target.value) : '')}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      >
                        <option value="">Select shelf...</option>
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.zone} — {loc.cabinet} · {loc.shelf}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Return Notes</label>
                      <input
                        type="text"
                        value={actionNotes}
                        onChange={(e) => setActionNotes(e.target.value)}
                        placeholder="Returned complete and intact"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPanel('none')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submittingAction}
                        onClick={() => handleCirculate('returned')}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Confirm Return
                      </button>
                    </div>
                  </div>
                )}

                {panel === 'relocate' && (
                  <div className="p-4 border border-slate-200 rounded-md bg-slate-50 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">Relocate to New Cabinet / Shelf</div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        New Cabinet & Shelf *
                      </label>
                      <select
                        value={targetLocId}
                        onChange={(e) => setTargetLocId(e.target.value ? Number(e.target.value) : '')}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      >
                        <option value="">Select destination shelf...</option>
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.zone} — {loc.cabinet} · {loc.shelf}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">Reason</label>
                      <input
                        type="text"
                        value={actionNotes}
                        onChange={(e) => setActionNotes(e.target.value)}
                        placeholder="Shelf consolidation, archive shift..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPanel('none')}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submittingAction || targetLocId === ''}
                        onClick={() => handleCirculate('relocated')}
                        className="px-3.5 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Confirm Relocation
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Indexed Metadata Editor */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Indexed Cover Metadata</span>
                  <button
                    type="button"
                    onClick={handleSaveMetadata}
                    disabled={savingMeta}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingMeta ? 'Saving...' : 'Save Metadata'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Binder Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Unit / Office Code</label>
                      <input
                        type="text"
                        value={unitCode}
                        onChange={(e) => setUnitCode(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Series Code</label>
                      <input
                        type="text"
                        value={seriesCode}
                        onChange={(e) => setSeriesCode(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Date Coverage</label>
                      <input
                        type="text"
                        value={dateCoverage}
                        onChange={(e) => setDateCoverage(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Volume / Part</label>
                      <input
                        type="text"
                        value={volumeInfo}
                        onChange={(e) => setVolumeInfo(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Category</label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.codePrefix} — {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Notes</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  {binder.metadataSchema.length > 0 && (
                    <div className="space-y-3 border-t border-slate-100 pt-3">
                      <div className="text-[11px] font-semibold text-slate-700">
                        {binder.metadataSchema.map((field) => (
                          <div key={field.key} className="mb-3 last:mb-0">
                            <label className="mb-1 block font-medium text-slate-500">
                              {field.label}{field.required ? ' *' : ''}
                            </label>
                            {field.type === 'select' || field.type === 'boolean' ? (
                              <select
                                value={customMetadata[field.key] || ''}
                                onChange={(event) => setCustomMetadata((current) => ({
                                  ...current,
                                  [field.key]: event.target.value,
                                }))}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                              >
                                <option value="">Not specified</option>
                                {(field.type === 'boolean' ? ['Yes', 'No'] : field.options).map((option) => (
                                  <option key={option} value={option}>{option}</option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={field.type === 'number' ? 'number' : 'text'}
                                value={customMetadata[field.key] || ''}
                                onChange={(event) => setCustomMetadata((current) => ({
                                  ...current,
                                  [field.key]: event.target.value,
                                }))}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-2 focus:ring-orange-500"
                              />
                            )}
                            {field.helpText && <p className="mt-1 text-[10px] text-slate-500">{field.helpText}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Circulation History Timeline */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="text-xs font-semibold text-slate-700">Circulation History</div>
                {logs.length === 0 ? (
                  <div className="text-xs text-slate-500">No circulation movements recorded yet.</div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {logs.map((log) => (
                      <div key={log.id} className="px-3 py-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 capitalize">
                            {log.action.replace('_', ' ')}
                            {log.actorName ? ` · ${log.actorName}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500">
                            {formatShortDateTime(log.createdAt)}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          {log.fromLocationLabel && <span>From {log.fromLocationLabel} </span>}
                          {log.toLocationLabel && <span>→ To {log.toLocationLabel}</span>}
                          {log.department && <span> · {log.department}</span>}
                          {log.dueDate && <span> · Due {log.dueDate}</span>}
                        </div>
                        {log.notes && <div className="text-slate-500">{log.notes}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Danger zone */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-xs text-red-600 hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Binder Record
                  </button>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-red-700 font-medium">Confirm delete?</span>
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="px-2.5 py-1 text-xs font-medium bg-red-600 text-white rounded hover:bg-red-700"
                    >
                      Yes, Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
