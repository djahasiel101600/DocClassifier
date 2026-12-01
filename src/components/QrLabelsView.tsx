import { useEffect, useMemo, useState } from 'react';
import { MapPin, Plus, Printer, QrCode, Tags } from 'lucide-react';
import { Binder, LocationItem, ReservedSticker } from '../types';
import { api } from '../lib/api';
import { QrCodeImage } from './QrCodeSvg';

interface QrLabelsViewProps {
  binders: Binder[];
  locations: LocationItem[];
  initialSelectedIds?: number[];
}

type LabelsTab = 'indexed' | 'preprint' | 'shelf-cards';

export function QrLabelsView({ binders, locations, initialSelectedIds }: QrLabelsViewProps) {
  const [activeTab, setActiveTab] = useState<LabelsTab>('indexed');

  // Indexed Binder Labels state
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => {
    if (initialSelectedIds && initialSelectedIds.length > 0) {
      return new Set(initialSelectedIds);
    }
    return new Set(binders.slice(0, 6).map((b) => b.id));
  });

  // Pre-print Blank Sequential Stickers state
  const [reserveCount, setReserveCount] = useState<number>(24);
  const [reserving, setReserving] = useState(false);
  const [reserveError, setReserveError] = useState('');
  const [reservedPool, setReservedPool] = useState<ReservedSticker[]>([]);
  const [activeBatchStickers, setActiveBatchStickers] = useState<ReservedSticker[]>([]);
  const [availableCount, setAvailableCount] = useState(0);

  // Shelf-Switch QR Cards selection
  const [selectedLocIds, setSelectedLocIds] = useState<Set<number>>(
    () => new Set(locations.map((l) => l.id))
  );

  useEffect(() => {
    setSelectedLocIds(new Set(locations.map((l) => l.id)));
  }, [locations]);

  const loadReserved = async () => {
    try {
      const data = await api.getReservedStickers();
      setAvailableCount(data.availableCount);
      const onlyReserved = data.stickers.filter((s) => s.status === 'reserved');
      setReservedPool(onlyReserved);
      if (activeBatchStickers.length === 0 && onlyReserved.length > 0) {
        setActiveBatchStickers(onlyReserved.slice(0, 24));
      }
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    if (activeTab === 'preprint') {
      loadReserved();
    }
  }, [activeTab]);

  const selectedBinders = useMemo(
    () => binders.filter((b) => selectedIds.has(b.id)),
    [binders, selectedIds]
  );

  const selectedLocations = useMemo(
    () => locations.filter((l) => selectedLocIds.has(l.id)),
    [locations, selectedLocIds]
  );

  const toggleId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLocId = (id: number) => {
    setSelectedLocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleReserveStickers = async () => {
    setReserving(true);
    setReserveError('');
    try {
      const result = await api.reserveStickers(reserveCount);
      setActiveBatchStickers(result.stickers);
      await loadReserved();
    } catch (err: unknown) {
      setReserveError(err instanceof Error ? err.message : 'Unable to reserve sequential stickers.');
    } finally {
      setReserving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Segmented Tabs (Hidden during Print) */}
      <div className="bg-white border border-slate-200 rounded-md p-4 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Tags className="w-4 h-4 text-orange-600" />
              <span>QR Sticker Sheets & Shelf-Switch Cards</span>
            </div>
            <p className="text-xs text-slate-500">
              Print labels for cataloged binders, reserve sequential blank stickers for standing 250/day intake, or print Shelf-Switch QR cards.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('indexed')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'indexed'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Indexed Binders ({binders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preprint')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'preprint'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pre-Print Blank Stickers
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shelf-cards')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'shelf-cards'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Shelf-Switch Cards ({locations.length})
            </button>
          </div>
        </div>

        {/* Tab-Specific Controls */}
        {activeTab === 'indexed' && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Choose Cataloged Binders</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(binders.map((b) => b.id)))}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  Select All ({binders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={selectedBinders.length === 0}
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print {selectedBinders.length} Labels
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
              {binders.map((b) => {
                const checked = selectedIds.has(b.id);
                return (
                  <label
                    key={b.id}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded border text-xs cursor-pointer transition-colors ${
                      checked ? 'border-orange-300 bg-orange-50/50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(b.id)}
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    <span className="font-mono text-slate-500 shrink-0">{b.binderCode}</span>
                    <span className="truncate font-medium text-slate-900">{b.title}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'preprint' && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Batch Size to Reserve (Sequential BND Codes)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[24, 50, 100, 250].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setReserveCount(n)}
                        className={`px-3 py-1.5 text-xs font-mono font-medium rounded border ${
                          reserveCount === n
                            ? 'border-orange-600 bg-orange-50 text-orange-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={reserving}
                  onClick={handleReserveStickers}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {reserving ? 'Reserving...' : `Reserve Next ${reserveCount} Stickers`}
                </button>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-600 tabular-nums">
                  Unused reserved pool: <strong className="font-mono text-slate-900">{availableCount}</strong>
                </span>
                {reservedPool.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveBatchStickers(reservedPool)}
                    className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    Load All Unused ({reservedPool.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={activeBatchStickers.length === 0}
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print {activeBatchStickers.length} Blank Stickers
                </button>
              </div>
            </div>

            {reserveError && (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700">
                {reserveError}
              </div>
            )}

            <p className="text-xs text-slate-500">
              Peel and stick these onto incoming binder covers as you pick them up. When scanned in <strong>Hands-Free Continuous Desk Mode</strong>, each cover photo automatically binds to its pre-printed BND code.
            </p>
          </div>
        )}

        {activeTab === 'shelf-cards' && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                Keep these laminated QR cards on your intake table. Flashing a card under the overhead camera switches the active Cabinet & Shelf hands-free.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedLocIds(new Set(locations.map((l) => l.id)))}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  Select All
                </button>
                <button
                  type="button"
                  disabled={selectedLocations.length === 0}
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print {selectedLocations.length} Shelf Cards
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
              {locations.map((loc) => {
                const checked = selectedLocIds.has(loc.id);
                return (
                  <label
                    key={loc.id}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded border text-xs cursor-pointer ${
                      checked ? 'border-orange-300 bg-orange-50/50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleLocId(loc.id)}
                      className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    <span className="font-medium text-slate-900 truncate">
                      {loc.cabinet} · {loc.shelf}
                    </span>
                    <span className="text-slate-500 truncate">({loc.zone})</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Print Sheet Output */}
      <div className="print-only-area">
        {activeTab === 'indexed' && (
          selectedBinders.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-md p-12 text-center text-xs text-slate-500 no-print">
              Select at least one binder above to preview printable QR labels.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2 print:gap-3">
              {selectedBinders.map((b) => (
                <div
                  key={b.id}
                  className="qr-label-card bg-white border border-slate-300 rounded-md p-3.5 flex items-center gap-3.5"
                >
                  <QrCodeImage value={`FV:BND:${b.binderCode}:${b.qrToken}`} size={84} className="shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{b.binderCode}</span>
                      <span className="font-mono text-[10px] text-slate-500">{b.qrToken}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                      {b.title}
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {b.homeLocationLabel || b.locationLabel || 'Unassigned Shelf'}
                    </div>
                    {b.dateCoverage && (
                      <div className="text-[10px] font-mono text-slate-500 truncate">{b.dateCoverage}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'preprint' && (
          activeBatchStickers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-md p-12 text-center space-y-2 no-print">
              <QrCode className="w-7 h-7 text-slate-300 mx-auto" />
              <div className="text-xs font-medium text-slate-900">No blank stickers in preview yet</div>
              <p className="text-xs text-slate-500">
                Choose a quantity above and click <strong>Reserve Next Stickers</strong> to generate sequential QR stickers for your shift.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 print:grid-cols-3 print:gap-2.5">
              {activeBatchStickers.map((s) => (
                <div
                  key={s.id}
                  className="qr-label-card bg-white border border-slate-300 rounded-md p-3 flex items-center gap-3"
                >
                  <QrCodeImage value={`FV:BND:${s.binderCode}:${s.qrToken}`} size={76} className="shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-mono text-sm font-bold text-slate-900">{s.binderCode}</div>
                    <div className="font-mono text-[10px] text-slate-500">{s.qrToken}</div>
                    <div className="pt-1 border-t border-dashed border-slate-300 text-[9px] text-slate-400">
                      PRE-PRINTED STICKER
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'shelf-cards' && (
          selectedLocations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-md p-12 text-center text-xs text-slate-500 no-print">
              Select at least one shelf location above to preview Shelf-Switch QR cards.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2 print:gap-3">
              {selectedLocations.map((loc) => (
                <div
                  key={loc.id}
                  className="qr-label-card bg-white border-2 border-slate-900 rounded-md p-4 flex items-center gap-4"
                >
                  <QrCodeImage value={`FV:SHELF:${loc.id}`} size={96} className="shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-orange-700">
                      <MapPin className="w-3 h-3" />
                      <span>SET TARGET SHELF</span>
                    </div>
                    <div className="text-base font-display font-bold text-slate-900 leading-tight">
                      {loc.cabinet}
                    </div>
                    <div className="text-sm font-semibold text-slate-800">{loc.shelf}</div>
                    <div className="text-[11px] text-slate-500 truncate">{loc.zone}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
