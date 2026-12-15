import { useEffect, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { Binder } from '../types';
import { api } from '../lib/api';
import { CoverThumbnail } from './CoverThumbnail';
import { StatusIndicator } from './StatusIndicator';

interface QuickFindModalProps {
  open: boolean;
  onClose: () => void;
  onSelectBinder: (binder: Binder) => void;
}

type StatusFilter = '' | 'available' | 'borrowed' | 'relocated' | 'missing';

const STATUS_CHIPS: Array<{ value: StatusFilter; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'available', label: 'Available on Shelf' },
  { value: 'borrowed', label: 'Pulled Out / Borrowed' },
  { value: 'relocated', label: 'Relocated' },
  { value: 'missing', label: 'Missing' },
];

export function QuickFindModal({ open, onClose, onSelectBinder }: QuickFindModalProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [results, setResults] = useState<Binder[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setStatus('');
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .getBinders({ search: query, status })
        .then((rows) => {
          if (!cancelled) setResults(rows.slice(0, 12));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, status]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-slate-900/35 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find binder by title, BND code, QR token, date coverage, cabinet, or borrower..."
            className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Close quick find"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-200 bg-slate-50/60">
          {STATUS_CHIPS.map((chip) => (
            <button
              key={chip.value || 'all'}
              type="button"
              aria-pressed={status === chip.value}
              onClick={() => setStatus(chip.value)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-full border transition-colors ${
                status === chip.value
                  ? 'bg-orange-600 border-orange-600 text-white'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
          {loading ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">Searching registry...</div>
          ) : results.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              {query || status
                ? `No physical binders matched the current search${status ? ` (${STATUS_CHIPS.find((c) => c.value === status)?.label})` : ''}.`
                : 'No physical binders in the registry yet.'}
            </div>
          ) : (
            results.map((binder) => (
              <button
                key={binder.id}
                type="button"
                onClick={() => {
                  onSelectBinder(binder);
                  onClose();
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CoverThumbnail src={binder.coverImageUrl} alt={binder.title} className="w-8 h-10" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{binder.title}</div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
                      <span className="font-mono tabular-nums">{binder.binderCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{binder.qrToken}</span>
                      {binder.locationLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-700">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {binder.locationLabel}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <StatusIndicator
                  status={binder.status}
                  dueDate={binder.dueDate}
                  borrower={binder.currentBorrower}
                />
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>Click any result to inspect location & circulation</span>
          <span className="font-mono">ESC to close</span>
        </div>
      </div>
    </div>
  );
}
