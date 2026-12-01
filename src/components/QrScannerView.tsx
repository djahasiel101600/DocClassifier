import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Check,
  MapPin,
  QrCode,
  RotateCcw,
  Search,
  VideoOff,
} from 'lucide-react';
import { Binder, CirculationLog, LocationItem } from '../types';
import { api } from '../lib/api';
import { formatShortDateTime } from '../lib/imageUtils';
import { CoverThumbnail } from './CoverThumbnail';
import { StatusIndicator } from './StatusIndicator';

interface QrScannerViewProps {
  locations: LocationItem[];
  onRefresh: () => void;
}

export function QrScannerView({ locations, onRefresh }: QrScannerViewProps) {
  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [resolving, setResolving] = useState(false);

  const [resolvedBinder, setResolvedBinder] = useState<Binder | null>(null);
  const [resolvedLogs, setResolvedLogs] = useState<CirculationLog[]>([]);

  // Circulation inputs
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerDept, setBorrowerDept] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [targetLocId, setTargetLocId] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [actionBanner, setActionBanner] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<string>('');

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const resolveToken = useCallback(async (token: string) => {
    const clean = token.trim();
    if (!clean) return;
    setResolving(true);
    setLookupError('');
    setActionBanner('');
    try {
      const data = await api.getBinderByQr(clean);
      setResolvedBinder(data.binder);
      setResolvedLogs(data.logs);
      setTargetLocId(data.binder.locationId ?? data.binder.homeLocationId ?? locations[0]?.id ?? '');
    } catch (err: unknown) {
      setResolvedBinder(null);
      setResolvedLogs([]);
      setLookupError(err instanceof Error ? err.message : 'Binder not found.');
    } finally {
      setResolving(false);
    }
  }, [locations]);

  const startScanner = async () => {
    setCameraError('');
    lastScannedRef.current = '';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          const scanLoop = () => {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (!video || !canvas || !streamRef.current) return;
            if (video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (code && code.data && code.data !== lastScannedRef.current) {
                  lastScannedRef.current = code.data;
                  setManualCode(code.data);
                  resolveToken(code.data);
                }
              }
            }
            rafRef.current = requestAnimationFrame(scanLoop);
          };
          rafRef.current = requestAnimationFrame(scanLoop);
        }
      }, 60);
    } catch (err: unknown) {
      setCameraError(
        err instanceof Error ? `Camera unavailable: ${err.message}` : 'Unable to start QR camera.'
      );
    }
  };

  const executeCirculation = async (action: 'borrowed' | 'returned' | 'relocated') => {
    if (!resolvedBinder) return;
    setBusyAction(true);
    setLookupError('');
    setActionBanner('');
    try {
      await api.circulateBinder(resolvedBinder.id, {
        action,
        actorName: borrowerName.trim() || 'QR Desk',
        department: borrowerDept.trim(),
        dueDate: dueDate || undefined,
        targetLocationId: targetLocId === '' ? null : Number(targetLocId),
        notes: notes.trim(),
      });
      await resolveToken(resolvedBinder.qrToken);
      setBorrowerName('');
      setBorrowerDept('');
      setDueDate('');
      setNotes('');
      setActionBanner(
        action === 'borrowed'
          ? 'Binder checked out and circulation log updated.'
          : action === 'returned'
          ? 'Binder returned to shelf.'
          : 'Binder relocated to new shelf.'
      );
      onRefresh();
    } catch (err: unknown) {
      setLookupError(err instanceof Error ? err.message : 'Circulation action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Scanner Column */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <QrCode className="w-4 h-4 text-orange-600" />
            <span>QR & Binder ID Scanner</span>
          </div>
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <VideoOff className="w-3.5 h-3.5" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={startScanner}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700"
            >
              <Camera className="w-3.5 h-3.5" />
              Scan with Camera
            </button>
          )}
        </div>

        {cameraError && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
            {cameraError}
          </div>
        )}

        <div className="relative bg-slate-950 rounded-md overflow-hidden aspect-video flex items-center justify-center">
          {cameraActive ? (
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-6 space-y-1">
              <QrCode className="w-8 h-8 text-slate-500 mx-auto" />
              <div className="text-xs text-slate-300">Camera scanner ready</div>
              <div className="text-[11px] text-slate-500">
                Hold a binder QR sticker in front of the lens or enter an ID below
              </div>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Manual or USB Barcode Wedge Lookup */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resolveToken(manualCode);
          }}
          className="space-y-2"
        >
          <label className="block text-xs font-medium text-slate-700">
            Manual Lookup (Binder ID or QR Token)
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="e.g. BND-0001 or y1yvd8b6eu"
                className="w-full pl-8 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            <button
              type="submit"
              disabled={resolving || !manualCode.trim()}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {resolving ? 'Looking up...' : 'Find Binder'}
            </button>
          </div>
        </form>

        <div className="text-[11px] text-slate-500">
          Sample tokens to try: <button type="button" onClick={() => { setManualCode('BND-0009'); resolveToken('BND-0009'); }} className="font-mono underline text-slate-700 hover:text-orange-700">BND-0009</button>{' '}
          · <button type="button" onClick={() => { setManualCode('kzgjud1o58'); resolveToken('kzgjud1o58'); }} className="font-mono underline text-slate-700 hover:text-orange-700">kzgjud1o58</button>
        </div>
      </div>

      {/* Resolved Binder Circulation Desk */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 space-y-5">
        {lookupError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700">{lookupError}</div>
        )}
        {actionBanner && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4" />
            <span>{actionBanner}</span>
          </div>
        )}

        {!resolvedBinder ? (
          <div className="py-16 text-center space-y-2">
            <div className="text-sm font-medium text-slate-900">Scan or Enter a Binder QR Code</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Once scanned, you can immediately pull out a binder for borrowing, return it to its cabinet shelf, or relocate it to another shelf.
            </p>
          </div>
        ) : (
          <>
            <div className="flex gap-4 items-start pb-4 border-b border-slate-200">
              <CoverThumbnail src={resolvedBinder.coverImageUrl} alt={resolvedBinder.title} className="w-20 h-26" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="text-xs font-mono tabular-nums text-slate-500">
                  {resolvedBinder.binderCode} · QR {resolvedBinder.qrToken}
                </div>
                <h3 className="text-base font-semibold text-slate-900">{resolvedBinder.title}</h3>
                <StatusIndicator
                  status={resolvedBinder.status}
                  dueDate={resolvedBinder.dueDate}
                  borrower={resolvedBinder.currentBorrower}
                />
                <div className="flex items-center gap-1.5 text-xs text-slate-600 pt-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {resolvedBinder.locationLabel || `Home Shelf: ${resolvedBinder.homeLocationLabel || 'Unassigned'}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Instant Desk Operations */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {resolvedBinder.status !== 'borrowed' && (
                <div className="p-4 border border-slate-200 rounded-md space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <ArrowUpRight className="w-4 h-4 text-orange-600" />
                    <span>Pull Out / Borrow</span>
                  </div>
                  <input
                    type="text"
                    value={borrowerName}
                    onChange={(e) => setBorrowerName(e.target.value)}
                    placeholder="Borrower name *"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={borrowerDept}
                      onChange={(e) => setBorrowerDept(e.target.value)}
                      placeholder="Department"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || !borrowerName.trim()}
                    onClick={() => executeCirculation('borrowed')}
                    className="w-full py-2 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
                  >
                    Confirm Pull-Out
                  </button>
                </div>
              )}

              <div className="p-4 border border-slate-200 rounded-md space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  {resolvedBinder.status === 'borrowed' ? (
                    <>
                      <RotateCcw className="w-4 h-4 text-emerald-600" />
                      <span>Return to Shelf</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="w-4 h-4 text-blue-600" />
                      <span>Relocate Cabinet / Shelf</span>
                    </>
                  )}
                </div>
                <select
                  value={targetLocId}
                  onChange={(e) => setTargetLocId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="">Select shelf...</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.cabinet} · {loc.shelf} ({loc.zone})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional movement notes"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
                {resolvedBinder.status === 'borrowed' ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => executeCirculation('returned')}
                    className="w-full py-2 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Confirm Return to Shelf
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction || targetLocId === ''}
                    onClick={() => executeCirculation('relocated')}
                    className="w-full py-2 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    Confirm Relocation
                  </button>
                )}
              </div>
            </div>

            {/* Recent Movement History */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Recent Movements</div>
              <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {resolvedLogs.slice(0, 6).map((l) => (
                  <div key={l.id} className="px-3 py-2 text-xs flex items-center justify-between gap-3">
                    <div>
                      <span className="font-medium text-slate-900 capitalize">{l.action.replace('_', ' ')}</span>
                      {l.actorName && <span className="text-slate-600"> · {l.actorName}</span>}
                      {l.toLocationLabel && <span className="text-slate-500"> → {l.toLocationLabel}</span>}
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {formatShortDateTime(l.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
