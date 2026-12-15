import { useMemo, useState } from 'react';
import { Layers, MapPin, Plus, Trash2 } from 'lucide-react';
import { Binder, LocationItem } from '../types';
import { api } from '../lib/api';
import { SortDir, SortState, flipSort, matchesSearch, sortRows } from '../lib/listQuery';
import { ListToolbar, SortSelect } from './ListControls';

const SHELF_SORT_OPTIONS = [
  { key: 'cabinet', label: 'Cabinet' },
  { key: 'shelf', label: 'Shelf' },
  { key: 'binderCount', label: 'Binders (count)' },
];

const SHELF_SORT_DEFAULTS: Record<string, SortDir> = {
  cabinet: 'asc',
  shelf: 'asc',
  binderCount: 'desc',
};

const SHELF_ACCESSORS = {
  cabinet: (l: LocationItem) => `${l.zone} ${l.cabinet}`,
  shelf: (l: LocationItem) => l.shelf,
  binderCount: (l: LocationItem) => l.binderCount ?? 0,
};

const BINDER_SORT_OPTIONS = [
  { key: 'title', label: 'Binder' },
  { key: 'binderCode', label: 'Binder ID' },
  { key: 'dateCoverage', label: 'Date Coverage' },
];

const BINDER_ACCESSORS = {
  title: (b: Binder) => b.title,
  binderCode: (b: Binder) => b.binderCode,
  dateCoverage: (b: Binder) => b.dateCoverage,
};

const BINDER_SORT_DEFAULTS: Record<string, SortDir> = {
  title: 'asc',
  binderCode: 'asc',
  dateCoverage: 'asc',
};

interface LocationsViewProps {
  locations: LocationItem[];
  binders: Binder[];
  onSelectBinder: (binder: Binder) => void;
  onRefresh: () => void;
}

export function LocationsView({
  locations,
  binders,
  onSelectBinder,
  onRefresh,
}: LocationsViewProps) {
  const [zone, setZone] = useState('Main Records Room');
  const [cabinet, setCabinet] = useState('');
  const [shelf, setShelf] = useState('');
  const [capacity, setCapacity] = useState(30);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeLocId, setActiveLocId] = useState<number | null>(locations[0]?.id ?? null);
  const [mapQuery, setMapQuery] = useState('');
  const [mapSort, setMapSort] = useState<SortState>({ by: 'cabinet', dir: 'asc' });
  const [shelfQuery, setShelfQuery] = useState('');
  const [shelfSort, setShelfSort] = useState<SortState>({ by: 'title', dir: 'asc' });

  const visibleLocations = useMemo(() => {
    const filtered = locations.filter((loc) =>
      matchesSearch(mapQuery, loc.zone, loc.cabinet, loc.shelf, loc.description)
    );
    return sortRows(filtered, mapSort.by, mapSort.dir, SHELF_ACCESSORS);
  }, [locations, mapQuery, mapSort]);

  const groupedByCabinet = useMemo(() => {
    const map = new Map<string, { zone: string; cabinet: string; shelves: LocationItem[] }>();
    for (const loc of visibleLocations) {
      const key = `${loc.zone}::${loc.cabinet}`;
      const existing = map.get(key) ?? { zone: loc.zone, cabinet: loc.cabinet, shelves: [] };
      existing.shelves.push(loc);
      map.set(key, existing);
    }
    return Array.from(map.values());
  }, [visibleLocations]);

  const activeLocation = useMemo(
    () => locations.find((l) => l.id === activeLocId) ?? null,
    [locations, activeLocId]
  );

  // Resolve the active shelf against the full list; filtering only hides rows in the map.
  const baseShelfBinders = useMemo(
    () => binders.filter((b) => b.locationId === activeLocId),
    [binders, activeLocId]
  );

  const shelfBinders = useMemo(() => {
    const filtered = baseShelfBinders.filter((b) =>
      matchesSearch(shelfQuery, b.title, b.binderCode, b.dateCoverage, b.qrToken)
    );
    return sortRows(filtered, shelfSort.by, shelfSort.dir, BINDER_ACCESSORS);
  }, [baseShelfBinders, shelfQuery, shelfSort]);

  const handleMapSort = (key: string) => {
    setMapSort((prev) => flipSort(prev, key, SHELF_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleShelfSort = (key: string) => {
    setShelfSort((prev) => flipSort(prev, key, BINDER_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cabinet.trim() || !shelf.trim()) return;
    setSaving(true);
    setError('');
    try {
      const created = await api.createLocation({
        zone: zone.trim(),
        cabinet: cabinet.trim(),
        shelf: shelf.trim(),
        capacity,
        description: description.trim(),
      });
      setCabinet('');
      setShelf('');
      setDescription('');
      setActiveLocId(created.id);
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to add shelf.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLocation = async (id: number) => {
    setError('');
    try {
      await api.deleteLocation(id);
      if (activeLocId === id) setActiveLocId(null);
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete shelf.');
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Cabinet & Shelf Map */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-md px-3 py-2.5">
            <ListToolbar
              query={mapQuery}
              onQueryChange={setMapQuery}
              placeholder="Search zone, cabinet, shelf, notes..."
              shown={visibleLocations.length}
              total={locations.length}
              isFiltered={mapQuery.trim() !== ''}
              onClearFilters={() => setMapQuery('')}
            >
              <SortSelect
                sortBy={mapSort.by}
                sortDir={mapSort.dir}
                options={SHELF_SORT_OPTIONS}
                onSortChange={handleMapSort}
                onDirToggle={() => handleMapSort(mapSort.by)}
              />
            </ListToolbar>
          </div>

          {locations.length > 0 && visibleLocations.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-md px-4 py-8 text-center text-xs text-slate-500">
              No shelves match the current filters.
            </div>
          )}

          {groupedByCabinet.map((group) => (
            <div key={`${group.zone}-${group.cabinet}`} className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-slate-500" />
                  <span className="text-xs font-semibold text-slate-900">{group.cabinet}</span>
                  <span className="text-xs text-slate-500">· {group.zone}</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {group.shelves.length} shelves
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {group.shelves.map((loc) => {
                  const count = loc.binderCount ?? 0;
                  const pct = Math.min(100, Math.round((count / Math.max(1, loc.capacity)) * 100));
                  const isSelected = activeLocId === loc.id;
                  return (
                    <div
                      key={loc.id}
                      onClick={() => setActiveLocId(loc.id)}
                      className={`px-4 py-3 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                        isSelected ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900">{loc.shelf}</span>
                          {loc.description && (
                            <span className="text-xs text-slate-500 truncate">· {loc.description}</span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2.5">
                          <div className="w-36 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${
                                pct > 85 ? 'bg-amber-600' : 'bg-orange-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-600">
                            {count} / {loc.capacity} binders
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLocation(loc.id);
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        title="Delete empty shelf"
                        aria-label={`Delete ${loc.cabinet} ${loc.shelf}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Right Column: Shelf Contents & Add Shelf Form */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-orange-600" />
                <span className="text-xs font-semibold text-slate-900">
                  {activeLocation ? `${activeLocation.cabinet} · ${activeLocation.shelf}` : 'Select a Shelf'}
                </span>
              </div>
              {activeLocation && (
                <span className="font-mono tabular-nums text-xs text-slate-500">
                  {baseShelfBinders.length} on shelf
                </span>
              )}
            </div>

            {activeLocation && baseShelfBinders.length > 0 && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/40">
                <ListToolbar
                  query={shelfQuery}
                  onQueryChange={setShelfQuery}
                  placeholder="Search binders on shelf..."
                  inputWidthClass="w-40 sm:w-48"
                  shown={shelfBinders.length}
                  total={baseShelfBinders.length}
                  isFiltered={shelfQuery.trim() !== ''}
                  onClearFilters={() => setShelfQuery('')}
                >
                  <SortSelect
                    sortBy={shelfSort.by}
                    sortDir={shelfSort.dir}
                    options={BINDER_SORT_OPTIONS}
                    onSortChange={handleShelfSort}
                    onDirToggle={() => handleShelfSort(shelfSort.by)}
                  />
                </ListToolbar>
              </div>
            )}

            {!activeLocation ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                Click any shelf on the left to inspect its physical binders.
              </div>
            ) : baseShelfBinders.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                This shelf currently holds no binders.
              </div>
            ) : shelfBinders.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No binders match the current filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {shelfBinders.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBinder(b)}
                    className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">{b.title}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {b.binderCode} · {b.dateCoverage || 'No date'}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">{b.qrToken}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Add Shelf Form */}
          <form onSubmit={handleAddLocation} className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <Plus className="w-4 h-4 text-orange-600" />
              <span>Register New Cabinet / Shelf</span>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Zone / Room</label>
              <input
                type="text"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                required
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Cabinet *</label>
                <input
                  type="text"
                  value={cabinet}
                  onChange={(e) => setCabinet(e.target.value)}
                  placeholder="e.g. Cabinet E"
                  required
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Shelf *</label>
                <input
                  type="text"
                  value={shelf}
                  onChange={(e) => setShelf(e.target.value)}
                  placeholder="e.g. Shelf 1"
                  required
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Capacity</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value) || 30)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Label / Notes</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional shelf contents note"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Adding Shelf...' : 'Add Cabinet Shelf'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
