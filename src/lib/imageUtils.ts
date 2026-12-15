import jsQR from 'jsqr';
import QRCode from 'qrcode';

const MAX_COVER_DIMENSION = 1800;

export interface CompressedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
}

export async function compressCoverImage(
  source: File | Blob,
  maxDimension = MAX_COVER_DIMENSION,
  quality = 0.92
): Promise<CompressedImage> {
  const bitmapUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode selected image file.'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    return { dataUrl, base64, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function captureVideoFrame(
  videoEl: HTMLVideoElement,
  quality = 0.92
): CompressedImage {
  const maxDim = MAX_COVER_DIMENSION;
  const vw = videoEl.videoWidth || 1280;
  const vh = videoEl.videoHeight || 720;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const width = Math.round(vw * scale);
  const height = Math.round(vh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable.');
  }
  ctx.drawImage(videoEl, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
}

export interface SampleCoverSpec {
  fileName: string;
  agencyHeader: string;
  unitCode: string;
  seriesTitle: string;
  period: string;
  volume: string;
  preparedBy: string;
  accentColor: string;
}

const SAMPLE_COVER_SPECS: SampleCoverSpec[] = [
  {
    fileName: 'sample_lfps_radai_mar_2026.jpg',
    agencyHeader: 'PROVINCIAL TREASURY & AUDIT OFFICE',
    unitCode: 'SDN',
    seriesTitle: 'LFPS RADAI REPORT',
    period: 'March 1-31, 2026',
    volume: 'Vol. 1 of 2',
    preparedBy: 'Disbursement & Verification Section',
    accentColor: '#EA580C',
  },
  {
    fileName: 'sample_cob_rd_apr_2026.jpg',
    agencyHeader: 'CORPORATE OPERATING BUDGET DIVISION',
    unitCode: 'SDN',
    seriesTitle: 'COB RD VOUCHERS',
    period: 'April 1-30, 2026',
    volume: 'Single Volume',
    preparedBy: 'Budget Execution & Control Unit',
    accentColor: '#2563EB',
  },
  {
    fileName: 'sample_carp_radai_apr_2026.jpg',
    agencyHeader: 'AGRARIAN PROGRAM SUPPORT UNIT',
    unitCode: 'SDN',
    seriesTitle: 'CARP RADAI DAILY AUDIT',
    period: 'April 1-30, 2026',
    volume: '2 of 2',
    preparedBy: 'CARP Records & Compliance Desk',
    accentColor: '#16A34A',
  },
];

export function generateSampleBinderCovers(): Array<{ fileName: string; image: CompressedImage }> {
  return SAMPLE_COVER_SPECS.map((spec) => {
    const canvas = document.createElement('canvas');
    canvas.width = 760;
    canvas.height = 980;
    const ctx = canvas.getContext('2d')!;

    // Desk backdrop
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(0, 0, 760, 980);

    // Physical binder sheet
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(40, 32, 680, 916);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 32, 680, 916);

    // Spine & punch holes
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(40, 32, 56, 916);
    [220, 490, 760].forEach((y) => {
      ctx.beginPath();
      ctx.arc(68, y, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#94A3B8';
      ctx.fill();
    });

    // Top accent bar
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(130, 88, 540, 14);

    // Agency header
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(spec.agencyHeader, 130, 145);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(130, 170);
    ctx.lineTo(670, 170);
    ctx.stroke();

    // Unit + Main Title
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(spec.unitCode, 130, 290);

    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(spec.seriesTitle, 130, 360);

    // Period box
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(130, 440, 520, 130);
    ctx.strokeStyle = '#CBD5E1';
    ctx.strokeRect(130, 440, 520, 130);

    ctx.fillStyle = '#64748B';
    ctx.font = '600 18px monospace';
    ctx.fillText('PERIOD COVERED', 160, 482);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(spec.period, 160, 535);

    // Volume
    ctx.fillStyle = '#1E293B';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`VOLUME: ${spec.volume}`, 130, 645);

    // Footer stamp
    ctx.strokeStyle = '#94A3B8';
    ctx.strokeRect(130, 770, 520, 110);
    ctx.fillStyle = '#475569';
    ctx.font = '600 18px sans-serif';
    ctx.fillText(`PREPARED BY: ${spec.preparedBy}`, 155, 815);
    ctx.font = '16px monospace';
    ctx.fillText('PHYSICAL BINDER COVER · ARCHIVE COPY', 155, 852);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    return {
      fileName: spec.fileName,
      image: {
        dataUrl,
        base64: dataUrl.split(',')[1] || '',
        mimeType: 'image/jpeg',
      },
    };
  });
}

export type ParsedFolioQr =
  | { kind: 'shelf'; locationId: number; raw: string }
  | { kind: 'binder'; binderCode: string; qrToken: string; raw: string }
  | { kind: 'generic'; value: string; raw: string };

export function parseFolioQrPayload(raw: string): ParsedFolioQr {
  const clean = raw.trim();
  const shelfMatch = /^FV:SHELF:(\d+)$/i.exec(clean);
  if (shelfMatch) {
    return { kind: 'shelf', locationId: Number(shelfMatch[1]), raw: clean };
  }
  const binderMatch = /^FV:BND:([^:]+):([^:]+)$/i.exec(clean);
  if (binderMatch) {
    return {
      kind: 'binder',
      binderCode: binderMatch[1].trim().toUpperCase(),
      qrToken: binderMatch[2].trim().toLowerCase(),
      raw: clean,
    };
  }
  return { kind: 'generic', value: clean, raw: clean };
}

export async function decodeQrFromDataUrl(dataUrl: string): Promise<string | null> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image for QR scan'));
    el.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return code?.data ?? null;
}

let sharedAudioCtx: AudioContext | null = null;

export function playIntakeTone(kind: 'success' | 'shelf_switch' | 'warning'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const ctx = sharedAudioCtx;
    const now = ctx.currentTime;

    const scheduleNote = (freq: number, startOffset: number, duration: number, type: OscillatorType, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'success') {
      scheduleNote(784, 0, 0.09, 'sine', 0.14);
      scheduleNote(1046.5, 0.08, 0.13, 'sine', 0.16);
    } else if (kind === 'shelf_switch') {
      scheduleNote(587.33, 0, 0.08, 'triangle', 0.14);
      scheduleNote(783.99, 0.07, 0.08, 'triangle', 0.14);
      scheduleNote(1174.66, 0.14, 0.16, 'triangle', 0.16);
    } else {
      scheduleNote(260, 0, 0.12, 'sawtooth', 0.09);
      scheduleNote(220, 0.14, 0.16, 'sawtooth', 0.09);
    }
  } catch {
    // Ignore audio errors if blocked by browser autoplay policy
  }
}

export async function generateSampleStickeredCover(
  binderCode: string,
  qrToken: string,
  index = 0
): Promise<{ fileName: string; image: CompressedImage }> {
  const spec = SAMPLE_COVER_SPECS[index % SAMPLE_COVER_SPECS.length];
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 980;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, 0, 760, 980);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(40, 32, 680, 916);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 32, 680, 916);

  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(40, 32, 56, 916);
  [220, 490, 760].forEach((y) => {
    ctx.beginPath();
    ctx.arc(68, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#94A3B8';
    ctx.fill();
  });

  ctx.fillStyle = spec.accentColor;
  ctx.fillRect(130, 88, 540, 14);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(spec.agencyHeader, 130, 145);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(130, 170);
  ctx.lineTo(670, 170);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText(spec.unitCode, 130, 290);

  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(spec.seriesTitle, 130, 360);

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(130, 440, 520, 130);
  ctx.strokeStyle = '#CBD5E1';
  ctx.strokeRect(130, 440, 520, 130);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px monospace';
  ctx.fillText('PERIOD COVERED', 160, 482);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(spec.period, 160, 535);

  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`VOLUME: ${spec.volume}`, 130, 645);

  // Draw pre-printed QR sticker on bottom-right corner of binder cover
  const qrPayload = `FV:BND:${binderCode}:${qrToken}`;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrPayload, {
    width: 170,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(460, 720, 210, 205);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.strokeRect(460, 720, 210, 205);
  ctx.drawImage(qrCanvas, 480, 730);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(binderCode, 515, 912);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {
    fileName: `handsfree_${binderCode.toLowerCase()}.jpg`,
    image: {
      dataUrl,
      base64: dataUrl.split(',')[1] || '',
      mimeType: 'image/jpeg',
    },
  };
}

export async function generateSampleShelfCardImage(
  locationId: number,
  cabinet: string,
  shelf: string
): Promise<CompressedImage> {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 640, 420);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(24, 24, 592, 372);

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, `FV:SHELF:${locationId}`, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
  ctx.drawImage(qrCanvas, 50, 90);

  ctx.fillStyle = '#EA580C';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('SET TARGET SHELF', 320, 140);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(cabinet, 320, 205);
  ctx.fillText(shelf, 320, 250);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
}

const shortDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return iso;
  return shortDateTimeFormatter.format(date);
}

export function isBinderOverdue(status: string, dueDate: string | null): boolean {
  if (status !== 'borrowed' || !dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dueDate < today;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
