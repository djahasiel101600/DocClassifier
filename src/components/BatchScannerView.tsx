import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  FileUp,
  Loader2,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  Sparkles,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BatchStagedItem, Binder, CategoryItem, LocationItem } from "../types";
import { api, type EngineConfig } from "../lib/api";
import {
  captureVideoFrame,
  compressCoverImage,
  generateSampleBinderCovers,
  generateSampleShelfCardImage,
  generateSampleStickeredCover,
  parseFolioQrPayload,
  playIntakeTone,
} from "../lib/imageUtils";
import {
  loadStagedQueue,
  saveStagedQueue,
} from "../lib/stagedQueueStorage";
import { ReviewLinePanel } from "./ReviewLinePanel";

interface BatchScannerViewProps {
  locations: LocationItem[];
  categories: CategoryItem[];
  onBatchCommitted: (created: Binder[], openLabels: boolean) => void;
}

type IntakeMode = "standard" | "handsfree";
type QueueFilterTab = "all" | "exceptions" | "ready";
type AutoShutterPhase =
  | "idle"
  | "waiting_swap"
  | "motion_detected"
  | "settling"
  | "captured"
  | "awaiting_qr";
type DupMatches = Record<
  string,
  NonNullable<BatchStagedItem["duplicateMatches"]>
>;

const DEFAULT_OCR_CONCURRENCY = 1;
const LIVE_QR_MAX_WIDTH = 1280; // live frames are scanned at (up to) full camera resolution
const QR_RESCAN_INTERVAL_MS = 300;
const CAPTURE_COOLDOWN_MS = 1300;
const MANUAL_SNAP_MIN_GAP_MS = 500;

/* ------------------------------------------------------------------ */
/* QR decode helpers (self-contained, so imageUtils does not change)   */
/* ------------------------------------------------------------------ */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode image for QR scan"));
    el.src = src;
  });
}

/**
 * Decodes a QR code from an image source (data URL or blob URL).
 * Tries the native size first, then progressively smaller sizes, because very large
 * flatbed scans sometimes fail jsQR at full size but succeed when downscaled.
 */
async function decodeQrRobust(src: string): Promise<string | null> {
  const img = await loadImage(src);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) return null;

  const widths = Array.from(
    new Set([naturalW, 1600, 1000, 640].filter((w) => w <= naturalW)),
  );
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  for (const w of widths) {
    const h = Math.max(1, Math.round((naturalH * w) / naturalW));
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const code = jsQR(data.data, w, h, { inversionAttempts: "attemptBoth" });
    if (code?.data) return code.data;
  }
  return null;
}

/** Decode straight from the original uploaded file (before lossy JPEG compression). */
async function decodeQrFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    return await decodeQrRobust(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const metaSignature = (i: BatchStagedItem) =>
  `${i.title}|${i.dateCoverage}|${i.unitCode}|${i.seriesCode}|${i.volumeInfo}`;

export function BatchScannerView({
  locations,
  categories,
  onBatchCommitted,
}: BatchScannerViewProps) {
  const [intakeMode, setIntakeMode] = useState<IntakeMode>("handsfree");
  const [queueFilter, setQueueFilter] = useState<QueueFilterTab>("all");
  const [ocrConcurrency, setOcrConcurrency] = useState(
    DEFAULT_OCR_CONCURRENCY,
  );
  const [ocrConfig, setOcrConfig] = useState<EngineConfig | null>(null);
  const [warmupState, setWarmupState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [warmupMessage, setWarmupMessage] = useState("");

  const [queue, setQueue] = useState<BatchStagedItem[]>([]);
  const [queueHydrated, setQueueHydrated] = useState(false);
  const [queueStorageError, setQueueStorageError] = useState("");
  const [defaultLocationId, setDefaultLocationId] = useState<number | "">(
    locations[0]?.id ?? "",
  );
  const [operatorName, setOperatorName] = useState("Records Intake Desk");
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState("");
  const [commitSuccess, setCommitSuccess] = useState<{
    count: number;
    binders: Binder[];
  } | null>(null);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [pendingCommitPrompt, setPendingCommitPrompt] = useState<{
    openLabelsAfter: boolean;
  } | null>(null);

  // Camera & Hands-Free Auto-Shutter state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [settleMs, setSettleMs] = useState<number>(700);
  // In Hands-Free mode, scan the sticker separately after capturing the cover.
  const [requireQrAfterCover, setRequireQrAfterCover] = useState(true);
  const [pendingQrTempId, setPendingQrTempId] = useState<string | null>(null);
  const [shutterPhase, setShutterPhase] = useState<AutoShutterPhase>("idle");
  const [sessionScanCount, setSessionScanCount] = useState(0);
  const [shelfSwitchBanner, setShelfSwitchBanner] = useState("");
  const [scanNotice, setScanNotice] = useState("");
  const [sampleCounter, setSampleCounter] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Lifecycle guards
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const bannerTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  // Motion-stability detector refs
  const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const phaseRef = useRef<AutoShutterPhase>("idle");
  const stableSinceRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const lastQrScanAtRef = useRef<number>(0);
  const lastManualSnapAtRef = useRef<number>(0);
  const pendingQrTempIdRef = useRef<string | null>(null);
  const lastInvalidQrNoticeAtRef = useRef<number>(0);

  // Concurrency tracker
  const activeWorkersRef = useRef<number>(0);
  const scanningIdsRef = useRef<Set<string>>(new Set());

  // Refs that are ALWAYS written synchronously, so timer callbacks and back-to-back
  // async calls never read a stale value.
  const defaultLocRef = useRef<number | "">(defaultLocationId);
  const audioRef = useRef<boolean>(audioEnabled);
  const settleRef = useRef<number>(settleMs);
  const queueRef = useRef<BatchStagedItem[]>([]);
  const locationsRef = useRef<LocationItem[]>(locations);
  const categoriesRef = useRef<CategoryItem[]>(categories);

  const persistQueue = useCallback(
    (items: BatchStagedItem[], pendingTempId: string | null) => {
      void saveStagedQueue(items, pendingTempId).then(
        () => {
          if (mountedRef.current) setQueueStorageError("");
        },
        (err: unknown) => {
          console.error("Failed to persist staged covers in this browser:", err);
          if (mountedRef.current) {
            setQueueStorageError(
              "Staged covers could not be saved in this browser. Keep this page open or resolve the storage issue before reloading.",
            );
          }
        },
      );
    },
    [],
  );

  useEffect(() => {
    audioRef.current = audioEnabled;
  }, [audioEnabled]);
  useEffect(() => {
    settleRef.current = settleMs;
  }, [settleMs]);
  useEffect(() => {
    locationsRef.current = locations;
  }, [locations]);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  useEffect(() => {
    let active = true;
    api.getEngineConfig().then(
      (config) => {
        if (!active) return;
        setOcrConfig(config);
        if (Number.isInteger(config.concurrency) && config.concurrency > 0) {
          setOcrConcurrency(config.concurrency);
        }
      },
      (err: unknown) => {
        console.error(
          "Failed to load engine concurrency settings; using one worker:",
          err,
        );
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Load the models into memory before the first cover so a cold start does not
  // look like a failed scan. On CPU this is the single biggest wait of a shift.
  const preloadOcrModel = useCallback(async () => {
    setWarmupState("loading");
    setWarmupMessage("Loading the recognition models on the engine host...");
    try {
      const result = await api.warmEngine();
      if (!mountedRef.current) return;
      setWarmupState("ready");
      setWarmupMessage(
        `Engine is loaded (${(result.ms / 1000).toFixed(1)}s) and ready for fast scans.`,
      );
    } catch (err) {
      console.error("Failed to preload the engine:", err);
      if (!mountedRef.current) return;
      setWarmupState("error");
      setWarmupMessage(
        err instanceof Error ? err.message : "Unable to preload the engine.",
      );
    }
  }, []);

  // Single entry point for every queue change: updates the ref synchronously, then React state.
  const updateQueue = useCallback(
    (fn: (prev: BatchStagedItem[]) => BatchStagedItem[]) => {
      if (!mountedRef.current) return;
      const next = fn(queueRef.current);
      queueRef.current = next;
      setQueue(next);
      persistQueue(next, pendingQrTempIdRef.current);
    },
    [persistQueue],
  );

  // Single entry point for the active shelf: ref first (sync), then state.
  const setDefaultLocation = useCallback((id: number | "") => {
    defaultLocRef.current = id;
    setDefaultLocationId(id);
  }, []);

  const setPendingQr = useCallback((tempId: string | null) => {
    pendingQrTempIdRef.current = tempId;
    setPendingQrTempId(tempId);
    persistQueue(queueRef.current, tempId);
  }, [persistQueue]);

  useEffect(() => {
    let active = true;
    loadStagedQueue()
      .then(({ items, pendingQrTempId: restoredPendingQrTempId }) => {
        if (!active) return;
        const restoredPendingItem = restoredPendingQrTempId
          ? items.find((item) => item.tempId === restoredPendingQrTempId)
          : undefined;
        const pendingTempId =
          restoredPendingItem?.qrDetected === false
            ? restoredPendingQrTempId
            : null;
        queueRef.current = items;
        setQueue(items);
        pendingQrTempIdRef.current = pendingTempId;
        setPendingQrTempId(pendingTempId);
        if (pendingTempId) {
          phaseRef.current = "awaiting_qr";
          setShutterPhase("awaiting_qr");
        }
      })
      .catch((err: unknown) => {
        console.error("Failed to restore staged covers from this browser:", err);
        if (active) {
          setQueueStorageError(
            "Previously staged covers could not be restored from this browser's storage.",
          );
        }
      })
      .finally(() => {
        if (active) setQueueHydrated(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (defaultLocationId === "" && locations.length > 0) {
      setDefaultLocation(locations[0].id);
    }
  }, [locations, defaultLocationId, setDefaultLocation]);

  const flashNotice = useCallback((message: string) => {
    setScanNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setScanNotice(""), 2500);
  }, []);

  const showShelfBanner = useCallback((message: string) => {
    setShelfSwitchBanner(message);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(
      () => setShelfSwitchBanner(""),
      8000,
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  /* -------------------------- Camera lifecycle -------------------------- */

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevGrayRef.current = null;
    phaseRef.current = "idle";
    setShutterPhase("idle");
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const startCamera = async () => {
    // Guard against double-clicks and a second stream while one is active/pending
    if (startingRef.current || streamRef.current) return;
    startingRef.current = true;
    setCameraError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      // Component unmounted while the permission prompt was open: release the camera immediately
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      prevGrayRef.current = null;
      cooldownUntilRef.current = 0;
      lastQrScanAtRef.current = 0;
      phaseRef.current = pendingQrTempIdRef.current
        ? "awaiting_qr"
        : "waiting_swap";
      setShutterPhase(phaseRef.current);
      setCameraActive(true);

      // Drop focus from the clicked button so the Spacebar shortcut works
      (document.activeElement as HTMLElement | null)?.blur?.();
    } catch (err: unknown) {
      setCameraError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}`
          : "Unable to access camera. Check browser permissions.",
      );
    } finally {
      startingRef.current = false;
    }
  };

  // Attach the stream to whichever <video> is currently mounted (also fixes the black
  // video when switching between Hands-Free and Standard modes while the camera is on).
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!cameraActive || !video || !stream) return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    video.play().catch(() => {
      /* autoplay can be interrupted by a re-render; the muted autoplay attribute covers it */
    });
  }, [cameraActive, intakeMode]);

  /* ----------------------------- QR detection ---------------------------- */

  // Decodes ONCE from the live video frame and returns the payload (not just a boolean),
  // so the exact same payload that passed the gate is the one that gets staged.
  const detectQrInVideo = useCallback(
    (video: HTMLVideoElement): string | null => {
      if (video.videoWidth === 0 || video.videoHeight === 0) return null;
      if (!qrCanvasRef.current) {
        qrCanvasRef.current = document.createElement("canvas");
      }
      const canvas = qrCanvasRef.current;
      const scale = Math.min(1, LIVE_QR_MAX_WIDTH / video.videoWidth);
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;

      ctx.drawImage(video, 0, 0, width, height);
      const image = ctx.getImageData(0, 0, width, height);
      const data = jsQR(image.data, width, height, {
        inversionAttempts: "attemptBoth",
      })?.data;
      return data ? data : null;
    },
    [],
  );

  /* ---------------------------- Staging a cover --------------------------- */

  const buildStagedItem = useCallback(
    (
      captured: { dataUrl: string; base64: string; mimeType: string },
      fileName: string,
      extra: Partial<BatchStagedItem> = {},
    ): BatchStagedItem => ({
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName,
      previewDataUrl: captured.dataUrl,
      imageBase64: captured.base64,
      mimeType: captured.mimeType,
      ocrState: "queued",
      title: "Captured Binder Cover",
      unitCode: "",
      seriesCode: "",
      dateCoverage: "",
      volumeInfo: "Single Volume",
      rawCoverText: "",
      confidence: "medium",
      confidenceReason: "",
      metadata: {},
      metadataSchema: [],
      categoryId: null,
      locationId:
        defaultLocRef.current === "" ? null : Number(defaultLocRef.current),
      notes: "",
      ...extra,
    }),
    [],
  );

  /**
   * knownQrRaw:
   *   string    -> payload already decoded from the live frame / original file (no re-decode)
   *   null      -> already scanned, definitely no QR (no re-decode)
   *   undefined -> not scanned yet; decode from the captured image
   */
  const processCapturedCover = useCallback(
    async (
      captured: { dataUrl: string; base64: string; mimeType: string },
      fileName: string,
      requireStickerCheck: boolean,
      knownQrRaw?: string | null,
      stagedTempId?: string,
    ) => {
      setCommitSuccess(null);

      let qrRaw: string | null;
      if (knownQrRaw !== undefined) {
        qrRaw = knownQrRaw;
      } else {
        try {
          qrRaw = await decodeQrRobust(captured.dataUrl);
        } catch {
          qrRaw = null;
        }
      }

      if (qrRaw) {
        const parsed = parseFolioQrPayload(qrRaw);

        // 1. Shelf-Switch QR card
        if (parsed.kind === "shelf") {
          const matchedLoc = locationsRef.current.find(
            (l) => l.id === parsed.locationId,
          );
          if (matchedLoc) {
            setDefaultLocation(matchedLoc.id); // ref updated synchronously
            showShelfBanner(
              `Active shelf switched to ${matchedLoc.cabinet} · ${matchedLoc.shelf} (${matchedLoc.zone})`,
            );
            if (audioRef.current) playIntakeTone("shelf_switch");
          } else {
            showShelfBanner(
              `Scanned shelf card #${parsed.locationId}, but location was not found.`,
            );
            if (audioRef.current) playIntakeTone("warning");
          }
          return;
        }

        // 2. A QR code was found, but it is not a Folio sticker (URL, product code, etc.)
        //    Stage as an exception with NO token so junk never reaches the backend.
        if (parsed.kind === "generic") {
          updateQueue((prev) => [
            buildStagedItem(captured, fileName, { qrDetected: false }),
            ...prev,
          ]);
          setSessionScanCount((c) => c + 1);
          if (audioRef.current) playIntakeTone("warning");
          return;
        }

        // 3. Pre-printed Folio binder sticker
        const preCode = parsed.binderCode;
        const preToken = parsed.qrToken;

        const isDuplicateInQueue = queueRef.current.some(
          (item) =>
            item.preAssignedBinderCode === preCode ||
            item.preAssignedQrToken === preToken,
        );

        updateQueue((prev) => [
          buildStagedItem(captured, fileName, {
            title: `Cover ${preCode}`,
            qrDetected: true,
            preAssignedBinderCode: preCode,
            preAssignedQrToken: preToken,
            duplicateWarning: isDuplicateInQueue
              ? `Sticker ${preCode} already appears in this batch queue.`
              : undefined,
          }),
          ...prev,
        ]);
        setSessionScanCount((c) => c + 1);
        if (audioRef.current)
          playIntakeTone(isDuplicateInQueue ? "warning" : "success");
        return;
      }

      // 4. No QR on the frame at all
      updateQueue((prev) => [
        buildStagedItem(captured, fileName, {
          ...(stagedTempId ? { tempId: stagedTempId } : {}),
          qrDetected: requireStickerCheck ? false : undefined,
        }),
        ...prev,
      ]);
      setSessionScanCount((c) => c + 1);
      if (
        requireStickerCheck &&
        pendingQrTempIdRef.current !== stagedTempId &&
        audioRef.current
      ) {
        playIntakeTone("warning");
      }
    },
    [buildStagedItem, setDefaultLocation, showShelfBanner, updateQueue],
  );

  const finishQrStep = useCallback(() => {
    setPendingQr(null);
    phaseRef.current = "captured";
    setShutterPhase("captured");
    stableSinceRef.current = 0;
    cooldownUntilRef.current = Date.now() + CAPTURE_COOLDOWN_MS;
  }, [setPendingQr]);

  const attachQrToPendingCover = useCallback(
    (qrRaw: string) => {
      const tempId = pendingQrTempIdRef.current;
      if (!tempId) return;

      const parsed = parseFolioQrPayload(qrRaw);
      if (parsed.kind !== "binder") {
        const now = Date.now();
        if (now - lastInvalidQrNoticeAtRef.current >= 2500) {
          lastInvalidQrNoticeAtRef.current = now;
          flashNotice(
            parsed.kind === "shelf"
              ? "That is a shelf QR. Scan the binder sticker for this cover."
              : "QR detected, but it is not a DocClassifier binder sticker.",
          );
        }
        return;
      }

      const target = queueRef.current.find((item) => item.tempId === tempId);
      if (!target) {
        finishQrStep();
        return;
      }

      const isDuplicateInQueue = queueRef.current.some(
        (item) =>
          item.tempId !== tempId &&
          (item.preAssignedBinderCode === parsed.binderCode ||
            item.preAssignedQrToken === parsed.qrToken),
      );
      updateQueue((prev) =>
        prev.map((item) =>
          item.tempId === tempId
            ? {
                ...item,
                qrDetected: true,
                preAssignedBinderCode: parsed.binderCode,
                preAssignedQrToken: parsed.qrToken,
                duplicateWarning: isDuplicateInQueue
                  ? `Sticker ${parsed.binderCode} already appears in this batch queue.`
                  : undefined,
              }
            : item,
        ),
      );
      finishQrStep();
      flashNotice(
        isDuplicateInQueue
          ? `Sticker ${parsed.binderCode} is already in this batch.`
          : `Sticker ${parsed.binderCode} linked to the cover.`,
      );
      if (audioRef.current) {
        playIntakeTone(isDuplicateInQueue ? "warning" : "success");
      }
    },
    [finishQrStep, flashNotice, updateQueue],
  );

  const skipPendingQr = useCallback(
    (message: string) => {
      if (!pendingQrTempIdRef.current) return;
      finishQrStep();
      flashNotice(message);
    },
    [finishQrStep, flashNotice],
  );

  const handleRequireQrAfterCoverChange = useCallback(
    (checked: boolean) => {
      setRequireQrAfterCover(checked);
      if (!checked) {
        skipPendingQr(
          "QR follow-up skipped; the cover remains an exception.",
        );
      }
    },
    [skipPendingQr],
  );

  const stageCameraCover = useCallback(
    (
      captured: { dataUrl: string; base64: string; mimeType: string },
      fileName: string,
      requireQrFollowup = requireQrAfterCover,
    ) => {
      const tempId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      cooldownUntilRef.current = Date.now() + CAPTURE_COOLDOWN_MS;
      stableSinceRef.current = 0;
      setPendingQr(requireQrFollowup ? tempId : null);
      phaseRef.current = requireQrFollowup ? "awaiting_qr" : "captured";
      setShutterPhase(phaseRef.current);
      processCapturedCover(
        captured,
        fileName,
        requireQrFollowup,
        null,
        tempId,
      ).catch((err) => console.error("Cover capture failed:", err));
    },
    [processCapturedCover, requireQrAfterCover, setPendingQr],
  );

  /* ------------------------------ Manual snap ----------------------------- */

  const handleCaptureCameraFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || !cameraActive) return;

    if (video.readyState < 2 || video.videoWidth === 0) {
      flashNotice("Camera is still warming up — try again in a moment.");
      return;
    }

    const now = Date.now();
    if (now - lastManualSnapAtRef.current < MANUAL_SNAP_MIN_GAP_MS) return;

    const isHandsFree = intakeMode === "handsfree";
    if (pendingQrTempIdRef.current) {
      lastManualSnapAtRef.current = now;
      const qrRaw = detectQrInVideo(video);
      if (qrRaw) {
        attachQrToPendingCover(qrRaw);
      } else {
        flashNotice("Bring the binder QR close to the camera and try again.");
      }
      return;
    }

    lastManualSnapAtRef.current = now;

    if (isHandsFree) {
      try {
        const snap = captureVideoFrame(video);
        stageCameraCover(
          snap,
          `cam-cover-${new Date().toLocaleTimeString().replace(/[:\s]/g, "-")}.jpg`,
        );
      } catch (err) {
        console.error("Manual capture failed:", err);
        flashNotice("Cover capture failed — please try again.");
      }
      return;
    }

    try {
      const snap = captureVideoFrame(video);
      stageCameraCover(
        snap,
        `cam-cover-${new Date().toLocaleTimeString().replace(/[:\s]/g, "-")}.jpg`,
        requireQrAfterCover,
      );
    } catch (err) {
      console.error("Manual cover capture failed:", err);
      flashNotice("Capture failed — please try again.");
    }
  }, [
    attachQrToPendingCover,
    cameraActive,
    detectQrInVideo,
    flashNotice,
    intakeMode,
    requireQrAfterCover,
    stageCameraCover,
  ]);

  /* ---------------------------- Auto-shutter loop -------------------------- */

  // Capture full covers on motion/stillness; while one awaits a QR, scan live frames separately.
  useEffect(() => {
    if (!cameraActive) return;

    if (intakeMode === "handsfree" && !motionCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 120;
      motionCanvasRef.current = c;
    }

    const tick = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      const now = Date.now();
      if (pendingQrTempIdRef.current) {
        if (now - lastQrScanAtRef.current < QR_RESCAN_INTERVAL_MS) return;
        lastQrScanAtRef.current = now;
        const qrRaw = detectQrInVideo(video);
        if (qrRaw) attachQrToPendingCover(qrRaw);
        return;
      }

      if (intakeMode !== "handsfree") return;
      const canvas = motionCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, 160, 120);
      const pixels = ctx.getImageData(0, 0, 160, 120).data;
      const gray = new Uint8Array(160 * 120);
      for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
        gray[i] =
          (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
      }

      const prev = prevGrayRef.current;
      prevGrayRef.current = gray;
      if (!prev) return;

      let diffSum = 0;
      for (let i = 0; i < gray.length; i++) {
        diffSum += Math.abs(gray[i] - prev[i]);
      }
      const meanDelta = diffSum / gray.length;
      if (now < cooldownUntilRef.current) return;

      const CHANGE_THRESHOLD = 9.5;
      const STILL_THRESHOLD = 3.2;

      if (
        phaseRef.current === "waiting_swap" ||
        phaseRef.current === "captured"
      ) {
        if (meanDelta > CHANGE_THRESHOLD) {
          phaseRef.current = "motion_detected";
          setShutterPhase("motion_detected");
          stableSinceRef.current = 0;
        }
      } else if (phaseRef.current === "motion_detected") {
        if (meanDelta < STILL_THRESHOLD) {
          phaseRef.current = "settling";
          setShutterPhase("settling");
          stableSinceRef.current = now;
        }
      } else if (phaseRef.current === "settling") {
        if (meanDelta > CHANGE_THRESHOLD) {
          phaseRef.current = "motion_detected";
          setShutterPhase("motion_detected");
          stableSinceRef.current = 0;
        } else if (now - stableSinceRef.current >= settleRef.current) {
          // Check for a shelf-switch card, but do not require a binder QR for cover capture.
          if (now - lastQrScanAtRef.current < QR_RESCAN_INTERVAL_MS) return;
          lastQrScanAtRef.current = now;

          const qrRaw = detectQrInVideo(video);
          if (qrRaw && parseFolioQrPayload(qrRaw).kind === "shelf") {
            phaseRef.current = "captured";
            setShutterPhase("captured");
            cooldownUntilRef.current = now + CAPTURE_COOLDOWN_MS;
            const shelfCard = captureVideoFrame(video);
            processCapturedCover(
              shelfCard,
              `shelf-card-${new Date().toLocaleTimeString().replace(/[:\s]/g, "-")}.jpg`,
              true,
              qrRaw,
            ).catch((err) => console.error("Shelf QR scan failed:", err));
            return;
          }

          try {
            const snap = captureVideoFrame(video);
            stageCameraCover(
              snap,
              `hf-${new Date().toLocaleTimeString().replace(/[:\s]/g, "-")}.jpg`,
            );
          } catch (err) {
            console.error("Auto capture failed:", err);
            flashNotice("Cover capture failed — please try again.");
            phaseRef.current = "waiting_swap";
            setShutterPhase("waiting_swap");
          }
        }
      }
    };

    const timer = window.setInterval(() => {
      try {
        tick();
      } catch (err) {
        console.error("Auto-shutter tick failed:", err);
      }
    }, 150);

    return () => {
      window.clearInterval(timer);
    };
  }, [
    attachQrToPendingCover,
    cameraActive,
    detectQrInVideo,
    flashNotice,
    intakeMode,
    processCapturedCover,
    stageCameraCover,
  ]);

  // Spacebar / foot-pedal keyboard shortcut while the camera is active
  useEffect(() => {
    if (!cameraActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      // BUTTON included: Space on a focused button already "clicks" it natively
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON"
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        if (e.repeat) return; // holding the key must not spam captures
        handleCaptureCameraFrame();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cameraActive, handleCaptureCameraFrame]);

  /* ------------------------------- OCR queue ------------------------------- */

  // Process OCR queue with concurrency limit. The worker slot is released BEFORE the queue
  // state is updated, so the re-render that follows always sees a free slot.
  useEffect(() => {
    const queuedItems = queue.filter(
      (item) =>
        item.ocrState === "queued" && !scanningIdsRef.current.has(item.tempId),
    );
    if (queuedItems.length === 0) return;

    while (
      activeWorkersRef.current < ocrConcurrency &&
      queuedItems.length > 0
    ) {
      const nextItem = queuedItems.shift()!;
      activeWorkersRef.current += 1;
      scanningIdsRef.current.add(nextItem.tempId);

      updateQueue((prev) =>
        prev.map((q) =>
          q.tempId === nextItem.tempId
            ? { ...q, ocrState: "scanning", ocrError: undefined }
            : q,
        ),
      );

      const release = () => {
        activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
        scanningIdsRef.current.delete(nextItem.tempId);
      };

      api.extractCoverOcr(nextItem.imageBase64, nextItem.mimeType).then(
        (res) => {
          release();
          updateQueue((prev) =>
            prev.map((q) =>
              q.tempId === nextItem.tempId
                ? {
                    ...q,
                    ocrState: "ready",
                    title: res.title,
                    unitCode: res.unitCode,
                    seriesCode: res.seriesCode,
                    dateCoverage: res.dateCoverage,
                    volumeInfo: res.volumeInfo,
                    rawCoverText: res.rawCoverText,
                    confidence: res.confidence,
                    confidenceReason: res.confidenceReason,
                    documentType: res.documentType,
                    schemaVersion: res.schemaVersion,
                    metadata: res.metadata ?? {},
                    metadataSchema: res.metadataSchema ?? [],
                    typeConfidence: res.typeConfidence ?? 0,
                    // Everything the engine can tell the clerk about its own
                    // read travels with the item, so the review panel never has
                    // to ask for it again.
                    reviewReasons: res.reviewReasons ?? [],
                    fieldEvidence: res.fieldEvidence ?? {},
                    fieldScores: res.fieldScores ?? {},
                    lines: res.lines ?? [],
                    engine: res.engine,
                    engineRunId: res.engineRunId,
                    categoryId: res.matchedCategoryId ?? q.categoryId,
                  }
                : q,
            ),
          );
        },
        (err: unknown) => {
          release();
          const msg =
            err instanceof Error ? err.message : "OCR extraction failed";
          updateQueue((prev) =>
            prev.map((q) =>
              q.tempId === nextItem.tempId
                ? { ...q, ocrState: "error", ocrError: msg }
                : q,
            ),
          );
        },
      );
    }
  }, [ocrConcurrency, queue, updateQueue]);

  /* ------------------------------ File intake ------------------------------ */

  const enqueueImages = async (files: FileList | File[]) => {
    setCommitSuccess(null);
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;

    for (const file of list) {
      try {
        // Decode the QR from the ORIGINAL file (before lossy compression), with scaled retries
        let fileQr: string | null = null;
        try {
          fileQr = await decodeQrFromFile(file);
        } catch {
          fileQr = null;
        }
        const compressed = await compressCoverImage(file);
        // If the original had no readable QR, fall back to decoding the compressed copy
        await processCapturedCover(
          compressed,
          file.name,
          false,
          fileQr ?? undefined,
        );
      } catch (err) {
        console.error(`Failed to process ${file.name}:`, err);
      }
    }
  };

  const handleLoadSampleCovers = async () => {
    setCommitSuccess(null);
    const samples = generateSampleBinderCovers();
    for (const s of samples) {
      await processCapturedCover(s.image, s.fileName, false);
    }
  };

  const handleTestSampleStickeredCover = async () => {
    const idx = sampleCounter;
    setSampleCounter((c) => c + 1);
    try {
      const reserved = await api.reserveStickers(1);
      const sticker = reserved.stickers[0];
      if (!sticker) return;
      const sample = await generateSampleStickeredCover(
        sticker.binderCode,
        sticker.qrToken,
        idx,
      );
      await processCapturedCover(sample.image, sample.fileName, true);
    } catch {
      const fallbackCode = `BND-${String(900 + idx).padStart(4, "0")}`;
      const sample = await generateSampleStickeredCover(
        fallbackCode,
        `demo${idx}qr`,
        idx,
      );
      await processCapturedCover(sample.image, sample.fileName, true);
    }
  };

  const handleTestSampleShelfCard = async () => {
    if (locations.length === 0) return;
    const currentIdx = locations.findIndex(
      (l) => l.id === defaultLocRef.current,
    );
    const nextLoc = locations[(currentIdx + 1) % locations.length];
    const cardImg = await generateSampleShelfCardImage(
      nextLoc.id,
      nextLoc.cabinet,
      nextLoc.shelf,
    );
    await processCapturedCover(cardImg, "shelf-card.jpg", true);
  };

  const applyDefaultShelfToAll = () => {
    if (defaultLocationId === "") return;
    updateQueue((prev) =>
      prev.map((q) => ({ ...q, locationId: Number(defaultLocationId) })),
    );
  };

  const updateItem = (tempId: string, patch: Partial<BatchStagedItem>) => {
    const metadataChanged =
      patch.title !== undefined ||
      patch.dateCoverage !== undefined ||
      patch.unitCode !== undefined ||
      patch.seriesCode !== undefined ||
      patch.volumeInfo !== undefined;
    updateQueue((prev) =>
      prev.map((q) =>
        q.tempId === tempId
          ? {
              ...q,
              ...patch,
              ...(metadataChanged ? { duplicateAcknowledged: false } : {}),
            }
          : q,
      ),
    );
  };

  const removeItem = (tempId: string) => {
    if (pendingQrTempIdRef.current === tempId) {
      skipPendingQr("QR follow-up cancelled; the cover remains an exception.");
    }
    updateQueue((prev) => prev.filter((q) => q.tempId !== tempId));
  };

  /* ------------------------------ Derived data ----------------------------- */

  const hasUnacknowledgedMetaDup = (item: BatchStagedItem): boolean =>
    Boolean(
      item.duplicateMatches &&
      item.duplicateMatches.length > 0 &&
      !item.duplicateAcknowledged,
    );

  const isExceptionItem = (item: BatchStagedItem): boolean => {
    if (item.ocrState === "error") return true;
    if (item.duplicateWarning) return true;
    if (hasUnacknowledgedMetaDup(item)) return true;
    if (item.qrDetected === false) return true;
    // A cover is an exception when the engine says something is outstanding,
    // not when a bare confidence score falls below a cap.
    if (item.ocrState === "ready" && (item.reviewReasons?.length ?? 0) > 0)
      return true;
    return false;
  };

  // Items whose sticker duplicates another staged item are BLOCKED from commit until the
  // operator removes one of them or changes the sticker ID.
  const readyItems = useMemo(
    () => queue.filter((q) => q.ocrState === "ready" && !q.duplicateWarning),
    [queue],
  );
  const blockedStickerDupCount = useMemo(
    () =>
      queue.filter((q) => q.ocrState === "ready" && q.duplicateWarning).length,
    [queue],
  );
  const queuedCount = queue.filter((q) => q.ocrState === "queued").length;
  const processingCount = queue.filter((q) => q.ocrState === "scanning").length;
  const errorCount = queue.filter((q) => q.ocrState === "error").length;
  const exceptionItems = useMemo(() => queue.filter(isExceptionItem), [queue]);
  const unacknowledgedDupItems = useMemo(
    () => readyItems.filter(hasUnacknowledgedMetaDup),
    [readyItems],
  );
  const highConfidenceReady = useMemo(
    () => queue.filter((q) => q.ocrState === "ready" && !isExceptionItem(q)),
    [queue],
  );

  const visibleQueue = useMemo(() => {
    if (queueFilter === "exceptions") return exceptionItems;
    if (queueFilter === "ready") return highConfidenceReady;
    return queue;
  }, [queueFilter, queue, exceptionItems, highConfidenceReady]);

  const activeLocationObj = useMemo(
    () => locations.find((l) => l.id === defaultLocationId) ?? null,
    [locations, defaultLocationId],
  );

  /* ---------------------------- Duplicate checking --------------------------- */

  const runPreCommitDuplicateCheck = useCallback(
    async (itemsToCheck: BatchStagedItem[]): Promise<DupMatches> => {
      if (itemsToCheck.length === 0) return {};
      setCheckingDuplicates(true);
      // Remember what each item looked like when it was sent, so a slow response
      // can never overwrite results for items the operator has since edited.
      const sentSignatures = new Map(
        itemsToCheck.map((i) => [i.tempId, metaSignature(i)]),
      );
      try {
        const res = await api.checkBatchDuplicates(
          itemsToCheck.map((item) => ({
            tempId: item.tempId,
            title: item.title,
            dateCoverage: item.dateCoverage,
            unitCode: item.unitCode,
            seriesCode: item.seriesCode,
            volumeInfo: item.volumeInfo,
          })),
        );
        const matchesMap = (res.matches || {}) as DupMatches;
        updateQueue((prev) =>
          prev.map((q) => {
            const sent = sentSignatures.get(q.tempId);
            // Not part of this request, no longer ready, or edited since: leave untouched
            if (
              sent === undefined ||
              q.ocrState !== "ready" ||
              metaSignature(q) !== sent
            )
              return q;
            return { ...q, duplicateMatches: matchesMap[q.tempId] ?? [] };
          }),
        );
        return matchesMap;
      } catch {
        return {};
      } finally {
        setCheckingDuplicates(false);
      }
    },
    [updateQueue],
  );

  // Automatically check metadata duplicates whenever ready items finish OCR or get edited
  const readyMetaSignature = useMemo(
    () => readyItems.map((i) => `${i.tempId}|${metaSignature(i)}`).join("||"),
    [readyItems],
  );

  useEffect(() => {
    if (readyItems.length === 0) return;
    const timer = window.setTimeout(() => {
      runPreCommitDuplicateCheck(readyItems);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyMetaSignature]);

  /* --------------------------------- Commit --------------------------------- */

  const executeCommit = async (
    itemsToCommit: BatchStagedItem[],
    openLabelsAfter: boolean,
  ) => {
    if (pendingQrTempIdRef.current) {
      flashNotice("Scan or skip the pending QR before committing the batch.");
      return;
    }
    if (itemsToCommit.length === 0) return;
    const incompleteMetadata = itemsToCommit.flatMap((item) =>
      (item.metadataSchema ?? [])
        .filter((field) => field.required && !item.metadata?.[field.key]?.trim())
        .map((field) => `${item.fileName}: ${field.label}`),
    );
    if (incompleteMetadata.length > 0) {
      flashNotice(`Complete required metadata before indexing: ${incompleteMetadata.slice(0, 3).join("; ")}.`);
      return;
    }
    setCommitting(true);
    setCommitError("");
    try {
      // The queue is newest-first; send oldest-first so server-side ordering matches scan order
      const inScanOrder = [...itemsToCommit].reverse();
      const result = await api.commitBatch(
        inScanOrder.map((item) => ({
          title: item.title,
          unitCode: item.unitCode,
          seriesCode: item.seriesCode,
          dateCoverage: item.dateCoverage,
          volumeInfo: item.volumeInfo,
          rawCoverText: item.rawCoverText,
          imageBase64: item.imageBase64,
          mimeType: item.mimeType,
          categoryId: item.categoryId,
          locationId: item.locationId,
          notes: item.notes,
          preAssignedBinderCode: item.preAssignedBinderCode,
          preAssignedQrToken: item.preAssignedQrToken,
          ...(item.documentType && item.schemaVersion
            ? {
                documentType: item.documentType,
                schemaVersion: item.schemaVersion,
                metadata: item.metadata ?? {},
              }
            : {}),
        })),
        operatorName,
      );
      const committedIds = new Set(itemsToCommit.map((i) => i.tempId));
      updateQueue((prev) => prev.filter((q) => !committedIds.has(q.tempId)));
      setPendingCommitPrompt(null);
      setCommitSuccess(result);
      onBatchCommitted(result.binders, openLabelsAfter);
    } catch (err: unknown) {
      setCommitError(
        err instanceof Error ? err.message : "Failed to commit batch.",
      );
    } finally {
      setCommitting(false);
    }
  };

  const handleCommitBatch = async (
    openLabelsAfter: boolean,
    bypassDuplicatePrompt = false,
  ) => {
    if (pendingQrTempIdRef.current) {
      flashNotice("Scan or skip the pending QR before committing the batch.");
      return;
    }
    if (readyItems.length === 0) return;
    setCommitError("");

    if (!bypassDuplicatePrompt) {
      const freshMatches = await runPreCommitDuplicateCheck(readyItems);
      const flagged = readyItems.filter(
        (item) =>
          (freshMatches[item.tempId]?.length ?? 0) > 0 &&
          !item.duplicateAcknowledged,
      );
      if (flagged.length > 0) {
        setPendingCommitPrompt({ openLabelsAfter });
        return;
      }
    }

    await executeCommit(readyItems, openLabelsAfter);
  };

  const phaseBanner = (() => {
    if (scanNotice) return scanNotice;
    switch (shutterPhase) {
      case "waiting_swap":
        return "Ready — Place the full binder cover under camera";
      case "motion_detected":
        return "Movement detected — Pull hands clear of cover...";
      case "settling":
        return "Hold steady — Capturing the full cover...";
      case "awaiting_qr":
        return "Cover captured — Bring its QR sticker close to camera";
      case "captured":
        return "Cover staged — Swap in the next binder";
      default:
        return "Overhead camera idle";
    }
  })();

  if (!queueHydrated) {
    return (
      <div
        className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600"
        role="status"
      >
        Restoring staged covers...
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      {queueStorageError ? (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          role="alert"
        >
          {queueStorageError}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          Staged covers are saved in this browser and restored after reload.
        </p>
      )}

      {/* Mode Switcher Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-slate-900">
            {intakeMode === "handsfree"
              ? "Continuous Hands-Free Intake Mode"
              : "Standard Batch Cover Upload & Capture"}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {intakeMode === "handsfree"
              ? "Auto-capture the full cover first, then bring its QR sticker close to the camera for automatic linking."
              : "Drop bulk cover images or snap manually from a camera to index binders in parallel."}
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg sm:flex sm:w-auto">
          <button
            type="button"
            onClick={() => setIntakeMode("handsfree")}
            className={`min-h-11 px-2 sm:px-3 text-xs font-medium rounded transition-colors text-center ${
              intakeMode === "handsfree"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="sm:hidden">Hands-Free</span>
            <span className="hidden sm:inline">Hands-Free Continuous Desk</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (pendingQrTempIdRef.current) {
                skipPendingQr(
                  "QR follow-up skipped; the cover remains an exception.",
                );
              }
              setIntakeMode("standard");
            }}
            className={`min-h-11 px-2 sm:px-3 text-xs font-medium rounded transition-colors text-center ${
              intakeMode === "standard"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span className="sm:hidden">Bulk Upload</span>
            <span className="hidden sm:inline">Standard Bulk Upload</span>
          </button>
        </div>

        <div className="flex w-full flex-col gap-1 sm:w-auto">
          <button
            type="button"
            onClick={() => void preloadOcrModel()}
            disabled={warmupState === "loading"}
            className="min-h-11 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-wait disabled:text-slate-400"
          >
            {warmupState === "loading"
              ? "Preloading OCR model..."
              : warmupState === "ready"
                ? "OCR model ready"
                : warmupState === "error"
                  ? "Retry model preload"
                  : "Preload OCR model"}
          </button>
          <p
            className="text-[11px] leading-snug text-slate-500 sm:max-w-56"
            aria-live="polite"
          >
            {warmupMessage ||
              (ocrConfig
                ? `Engine: ${ocrConfig.engine} (${ocrConfig.device.toUpperCase()}) · ${ocrConfig.maxDimension}px`
                : "Checking engine configuration...")}
          </p>
        </div>
      </div>

      {intakeMode === "handsfree" ? (
        /* Hands-Free Continuous Desk Station */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-3 sm:p-5 flex flex-col justify-between gap-3 sm:gap-4">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-orange-600" />
                <span className="text-sm font-semibold text-slate-900">
                  Overhead Auto-Shutter Camera
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setAudioEnabled((v) => !v)}
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 px-2.5 text-xs font-medium rounded-lg border ${
                    audioEnabled
                      ? "border-slate-200 bg-white text-slate-800"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                  title="Toggle audio confirmation chimes"
                >
                  {audioEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-orange-600" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>Audio {audioEnabled ? "On" : "Muted"}</span>
                </button>

                <select
                  value={settleMs}
                  onChange={(e) => setSettleMs(Number(e.target.value))}
                  className="min-h-11 w-full px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  title="Stillness duration before auto-snap"
                >
                  <option value={500}>Fast (0.5s still)</option>
                  <option value={700}>Standard (0.7s still)</option>
                  <option value={1100}>Careful (1.1s still)</option>
                </select>

                {cameraActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="col-span-2 sm:col-span-1 inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="col-span-2 sm:col-span-1 inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Start Auto-Shutter
                  </button>
                )}
              </div>
            </div>

            <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <input
                type="checkbox"
                checked={requireQrAfterCover}
                onChange={(e) =>
                  handleRequireQrAfterCoverChange(e.target.checked)
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600"
              />
              <span className="min-w-0 space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Require a QR scan after each cover
                </span>
                <span className="block text-[11px] leading-relaxed text-slate-600">
                  The full cover is captured first. Then bring its binder
                  sticker close to the camera; it is scanned and linked
                  automatically. Turn this off to continue without a sticker.
                </span>
              </span>
            </label>

            {cameraError && (
              <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                {cameraError}
              </div>
            )}

            <div className="relative bg-slate-950 rounded-lg overflow-hidden aspect-[4/3] sm:aspect-video max-h-none sm:max-h-64 flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-3 border border-dashed border-white/40 rounded pointer-events-none" />
                  <div className="absolute bottom-2 left-2 right-2 sm:bottom-2.5 sm:left-3 sm:right-3 px-2.5 py-2 sm:px-3 sm:py-1.5 rounded bg-slate-950/80 text-white text-[11px] sm:text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-0.5">
                    <span className="font-medium" aria-live="polite">
                      {phaseBanner}
                    </span>
                    <span className="hidden sm:inline font-mono text-[11px] text-slate-300">
                      Spacebar = capture / scan
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-center px-6 space-y-2">
                  <Camera className="w-8 h-8 text-slate-500 mx-auto" />
                  <div className="text-xs text-slate-300">
                    Point webcam or document camera at your desk scan mat
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Place the full cover under the camera. After capture, bring
                    its QR sticker close for automatic scanning.
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
                {cameraActive && (
                  <button
                    type="button"
                    onClick={handleCaptureCameraFrame}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {pendingQrTempId ? "Scan QR Now (Space)" : "Capture Cover (Space)"}
                  </button>
                )}
                {cameraActive && pendingQrTempId && (
                  <button
                    type="button"
                    onClick={() =>
                      skipPendingQr(
                        "QR follow-up skipped; the cover remains an exception.",
                      )
                    }
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    Skip QR
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleTestSampleStickeredCover}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-orange-600" />
                  Simulate Stickered Binder
                </button>
                <button
                  type="button"
                  onClick={handleTestSampleShelfCard}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <QrCode className="w-3.5 h-3.5 text-slate-700" />
                  Simulate Shelf-Switch Card
                </button>
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-500">
                Session snaps: {sessionScanCount}
              </span>
            </div>
          </div>

          {/* Active Shelf Target & Desk Instructions */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <MapPin className="w-4 h-4 text-orange-600" />
                  <span>Active Destination Shelf</span>
                </div>
                <p className="text-xs text-slate-500">
                  Every snapped binder goes here automatically. Flash a
                  laminated Shelf-Switch QR card under the lens to change
                  shelves without touching the mouse.
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                <div className="text-[11px] font-medium text-slate-500">
                  Currently Assigning To
                </div>
                <div className="text-base font-display font-bold text-slate-900">
                  {activeLocationObj
                    ? `${activeLocationObj.cabinet} · ${activeLocationObj.shelf}`
                    : "Unassigned"}
                </div>
                {activeLocationObj && (
                  <div className="text-xs text-slate-600">
                    {activeLocationObj.zone}
                  </div>
                )}
              </div>

              {shelfSwitchBanner && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{shelfSwitchBanner}</span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">
                Audio Cues Guide
              </div>
              <div className="flex items-center justify-between">
                <span>Success Chime (2-note)</span>
                <span className="text-emerald-700 font-medium">
                  QR linked to cover
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Shelf Chime (3-note)</span>
                <span className="text-blue-700 font-medium">
                  Target shelf switched
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Warning Buzz (low)</span>
                <span className="text-red-700 font-medium">
                  QR unread / duplicate
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Standard Bulk Upload & Manual Camera Split */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          <div
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) {
                enqueueImages(e.dataTransfer.files);
              }
            }}
            className="bg-white border border-dashed border-slate-300 rounded-xl p-4 sm:p-6 flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileUp className="w-4 h-4 text-orange-600" />
                <span>Bulk Cover-Page Upload</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Drop dozens of photographed or flatbed-scanned binder covers at
                once. Any pre-applied QR sticker is bound automatically
                alongside Cover OCR.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    enqueueImages(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3.5 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700"
              >
                <FileUp className="w-3.5 h-3.5" />
                Select Cover Images
              </button>
              <button
                type="button"
                onClick={handleLoadSampleCovers}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-600" />
                Test with 3 Sample Covers
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Camera className="w-4 h-4 text-slate-700" />
                  <span>Manual Camera Snap</span>
                </div>
                <p className="text-xs text-slate-600">
                  Capture the full cover, then bring its QR sticker close for
                  automatic scanning and linking.
                </p>
              </div>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <VideoOff className="w-3.5 h-3.5" />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 px-3 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Video className="w-3.5 h-3.5" />
                  Enable Camera
                </button>
              )}
            </div>

            {cameraError && (
              <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                {cameraError}
              </div>
            )}

            <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <input
                type="checkbox"
                checked={requireQrAfterCover}
                onChange={(e) =>
                  handleRequireQrAfterCoverChange(e.target.checked)
                }
                className="mt-0.5 h-5 w-5 shrink-0 accent-orange-600"
              />
              <span className="min-w-0 space-y-0.5">
                <span className="block text-xs font-semibold text-slate-900">
                  Require a QR scan after each cover
                </span>
                <span className="block text-[11px] leading-relaxed text-slate-600">
                  The cover is captured first. Bring its sticker close for
                  automatic scanning; turn this off to continue without a
                  sticker.
                </span>
              </span>
            </label>

            {cameraActive ? (
              <div className="space-y-2.5">
                <div className="relative bg-slate-950 rounded-lg overflow-hidden aspect-[4/3] sm:aspect-video max-h-none sm:max-h-52 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
                {scanNotice && (
                  <div className="text-xs text-amber-800" aria-live="polite">
                    {scanNotice}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  className="w-full min-h-12 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                >
                  <Camera className="w-4 h-4" />
                  {pendingQrTempId ? "Scan QR Now" : "Capture Cover Photo"}
                </button>
                {pendingQrTempId && (
                  <button
                    type="button"
                    onClick={() =>
                      skipPendingQr(
                        "QR follow-up skipped; the cover remains an exception.",
                      )
                    }
                    className="w-full min-h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    Skip QR
                  </button>
                )}
              </div>
            ) : (
              <div className="h-24 bg-slate-50 border border-slate-200 rounded flex items-center justify-center text-xs text-slate-500">
                Camera idle — click Enable Camera to snap covers manually
              </div>
            )}
          </div>
        </div>
      )}

      {/* Batch Defaults & Commit Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Batch Target Cabinet & Shelf
            </label>
            <div className="flex items-stretch gap-2">
              <select
                value={defaultLocationId}
                onChange={(e) =>
                  setDefaultLocation(
                    e.target.value ? Number(e.target.value) : "",
                  )
                }
                className="min-h-11 min-w-0 flex-1 px-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Unassigned</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.zone} — {loc.cabinet} · {loc.shelf}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={queue.length === 0 || defaultLocationId === ""}
                onClick={applyDefaultShelfToAll}
                className="min-h-11 shrink-0 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Apply to All Staged
              </button>
            </div>
          </div>

          <div className="min-w-0">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Intake Operator
            </label>
            <input
              type="text"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              className="min-h-11 w-full px-3 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
          <div className="text-xs text-slate-600 tabular-nums leading-relaxed">
            <span className="font-semibold text-emerald-700">
              {readyItems.length} ready
            </span>
            {processingCount > 0 && (
              <span className="ml-2 text-amber-700">
                · {processingCount} processing
              </span>
            )}
            {queuedCount > 0 && (
              <span className="ml-2 text-slate-600">
                · {queuedCount} waiting
              </span>
            )}
            {blockedStickerDupCount > 0 && (
              <span className="ml-2 text-red-700 font-medium">
                · {blockedStickerDupCount} blocked (duplicate sticker)
              </span>
            )}
            {unacknowledgedDupItems.length > 0 && (
              <span className="ml-2 text-red-700 font-medium">
                · {unacknowledgedDupItems.length} potential duplicate
                {unacknowledgedDupItems.length === 1 ? "" : "s"}
              </span>
            )}
            {exceptionItems.length > 0 && (
              <span className="ml-2 text-red-700">
                · {exceptionItems.length} exceptions
              </span>
            )}
            {pendingQrTempId && (
              <span className="ml-2 text-orange-700 font-medium">
                · waiting for close-up QR scan
              </span>
            )}
            {errorCount > 0 && (
              <span className="ml-2 text-red-700">· {errorCount} failed</span>
            )}
          </div>

          <button
            type="button"
            disabled={
              readyItems.length === 0 ||
              checkingDuplicates ||
              pendingQrTempId !== null
            }
            onClick={() => runPreCommitDuplicateCheck(readyItems)}
            className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {checkingDuplicates ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            )}
            <span>
              {checkingDuplicates ? "Checking..." : "Check Duplicates"}
            </span>
          </button>

          <button
            type="button"
            disabled={
              readyItems.length === 0 ||
              committing ||
              checkingDuplicates ||
              pendingQrTempId !== null
            }
            onClick={() => handleCommitBatch(false)}
            className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            {committing
              ? "Saving..."
              : `Commit ${readyItems.length} to Registry`}
          </button>

          <button
            type="button"
            disabled={
              readyItems.length === 0 ||
              committing ||
              checkingDuplicates ||
              pendingQrTempId !== null
            }
            onClick={() => handleCommitBatch(true)}
            className="w-full sm:w-auto min-h-11 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            Commit & Print QR Labels
          </button>
        </div>
      </div>

      {/* Pre-Commit Duplicate Confirmation Gate */}
      {pendingCommitPrompt && unacknowledgedDupItems.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-md p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Pre-Commit Check Flagged {unacknowledgedDupItems.length}{" "}
                  Potential Duplicate
                  {unacknowledgedDupItems.length === 1 ? "" : "s"}
                </span>
              </div>
              <p className="text-xs text-amber-900">
                Review each flagged item below before finalizing. Remove
                duplicates, mark them as intentional, or skip them and commit
                clean items only.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingCommitPrompt(null)}
              className="text-xs font-medium text-amber-900 hover:underline"
            >
              Cancel
            </button>
          </div>

          <div className="bg-white border border-amber-200 rounded divide-y divide-amber-100">
            {unacknowledgedDupItems.map((item) => {
              const firstMatch = item.duplicateMatches?.[0];
              return (
                <div
                  key={item.tempId}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      Staged: {item.title}
                      {item.dateCoverage ? ` · ${item.dateCoverage}` : ""}
                    </div>
                    {firstMatch && (
                      <div className="text-amber-800">
                        Matches{" "}
                        {firstMatch.binderCode ? (
                          <span className="font-mono font-semibold">
                            {firstMatch.binderCode}
                          </span>
                        ) : (
                          <span>batch item</span>
                        )}{" "}
                        "{firstMatch.title}"
                        {firstMatch.locationLabel
                          ? ` (${firstMatch.locationLabel})`
                          : ""}{" "}
                        — {firstMatch.matchReason}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => removeItem(item.tempId)}
                      className="px-2.5 py-1 text-xs font-medium rounded border border-red-200 text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateItem(item.tempId, { duplicateAcknowledged: true })
                      }
                      className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                    >
                      Keep Anyway
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {readyItems.length > unacknowledgedDupItems.length && (
              <button
                type="button"
                disabled={committing}
                onClick={() => {
                  const cleanItems = readyItems.filter(
                    (i) => !hasUnacknowledgedMetaDup(i),
                  );
                  executeCommit(
                    cleanItems,
                    pendingCommitPrompt.openLabelsAfter,
                  );
                }}
                className="px-3.5 py-1.5 text-xs font-medium rounded bg-white border border-slate-300 text-slate-800 hover:bg-slate-50"
              >
                Commit {readyItems.length - unacknowledgedDupItems.length}{" "}
                Non-Duplicates Only
              </button>
            )}
            <button
              type="button"
              disabled={committing}
              onClick={() =>
                handleCommitBatch(pendingCommitPrompt.openLabelsAfter, true)
              }
              className="px-3.5 py-1.5 text-xs font-medium rounded bg-orange-600 text-white hover:bg-orange-700"
            >
              {committing
                ? "Finalizing..."
                : `Commit All ${readyItems.length} Anyway`}
            </button>
          </div>
        </div>
      )}

      {commitError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700">
          {commitError}
        </div>
      )}

      {commitSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 flex items-center justify-between">
          <span>
            Successfully indexed <strong>{commitSuccess.count}</strong> physical
            binder
            {commitSuccess.count === 1 ? "" : "s"} into the registry.
          </span>
        </div>
      )}

      {/* Staged OCR Queue with Exceptions-Only Filter */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-3 sm:px-4 sm:py-2.5 border-b border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
          <div className="flex w-full sm:w-auto items-center gap-1 p-0.5 bg-slate-100 border border-slate-200 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => setQueueFilter("all")}
              className={`min-h-10 shrink-0 px-2.5 text-xs font-medium rounded tabular-nums ${
                queueFilter === "all"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">All ({queue.length})</span>
              <span className="hidden sm:inline">
                All Staged ({queue.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setQueueFilter("exceptions")}
              className={`min-h-10 shrink-0 px-2.5 text-xs font-medium rounded tabular-nums ${
                queueFilter === "exceptions"
                  ? "bg-white text-red-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">
                Exceptions ({exceptionItems.length})
              </span>
              <span className="hidden sm:inline">
                Exceptions Only ({exceptionItems.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setQueueFilter("ready")}
              className={`min-h-10 shrink-0 px-2.5 text-xs font-medium rounded tabular-nums ${
                queueFilter === "ready"
                  ? "bg-white text-emerald-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="sm:hidden">
                Ready ({highConfidenceReady.length})
              </span>
              <span className="hidden sm:inline">
                High-Confidence ({highConfidenceReady.length})
              </span>
            </button>
          </div>

          {queue.length > 0 && (
            <button
              type="button"
              onClick={() => updateQueue(() => [])}
              className="min-h-11 px-2 text-xs text-slate-500 hover:text-red-700 self-end sm:self-auto"
            >
              Clear Queue
            </button>
          )}
        </div>

        {visibleQueue.length === 0 ? (
          <div className="px-4 py-10 sm:px-6 sm:py-12 text-center text-xs text-slate-500 leading-relaxed">
            {queue.length === 0
              ? "No cover pages staged yet. Start the auto-shutter camera, drop images, or click Simulate Stickered Binder."
              : queueFilter === "exceptions"
                ? "Zero exceptions — all staged binders have clean OCR and sticker verification."
                : "No items match this queue tab."}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {visibleQueue.map((item) => {
              const hasException = isExceptionItem(item);
              return (
                <div
                  key={item.tempId}
                  className="p-3 sm:p-4 flex flex-row gap-3 sm:gap-4 items-start"
                >
                  <img
                    src={item.previewDataUrl}
                    alt={item.fileName}
                    className="w-[72px] h-24 sm:w-24 sm:h-32 object-cover rounded-lg border border-slate-200 bg-slate-50 shrink-0"
                  />

                  <div className="flex-1 min-w-0 w-full space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {item.preAssignedBinderCode && (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900">
                            <QrCode className="w-3.5 h-3.5 text-orange-600" />
                            Sticker {item.preAssignedBinderCode}
                          </span>
                        )}
                        {item.preAssignedBinderCode && (
                          <span className="text-slate-300">·</span>
                        )}

                        {item.ocrState === "scanning" ||
                        item.ocrState === "queued" ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {item.ocrState === "queued"
                              ? "Waiting for OCR slot..."
                              : "Extracting cover metadata..."}
                          </span>
                        ) : item.ocrState === "error" ? (
                          <span className="inline-flex items-center gap-1.5 text-red-700 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {item.ocrError || "OCR failed"}
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              item.confidence === "high"
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            OCR Ready · Confidence: {item.confidence}
                          </span>
                        )}

                        {item.qrDetected === false && (
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              pendingQrTempId === item.tempId
                                ? "text-amber-700"
                                : "text-red-700"
                            }`}
                          >
                            {pendingQrTempId === item.tempId ? (
                              <>
                                <QrCode className="w-3.5 h-3.5" />
                                Waiting for close-up QR scan
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-3.5 h-3.5" />· No
                                valid Folio QR sticker on cover
                              </>
                            )}
                          </span>
                        )}

                        {item.duplicateWarning && (
                          <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />·{" "}
                            {item.duplicateWarning} Remove it or change the
                            sticker ID to commit.
                          </span>
                        )}

                        {hasException &&
                          item.confidenceReason &&
                          item.ocrState === "ready" && (
                            <span className="text-slate-500">
                              — {item.confidenceReason}
                            </span>
                          )}
                      </div>

                      <div className="flex items-center gap-2">
                        {item.ocrState === "error" && (
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(item.tempId, {
                                ocrState: "queued",
                                ocrError: undefined,
                              })
                            }
                            className="inline-flex min-h-11 items-center gap-1 px-2 text-xs text-orange-700 hover:text-orange-800 font-medium"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Retry OCR
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeItem(item.tempId)}
                          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600"
                          title="Remove from queue"
                          aria-label="Remove staged cover"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {item.duplicateMatches &&
                      item.duplicateMatches.length > 0 && (
                        <div
                          className={`px-3 py-2 rounded border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            item.duplicateAcknowledged
                              ? "bg-slate-50 border-slate-200 text-slate-600"
                              : "bg-amber-50 border-amber-200 text-amber-900"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                            <span className="truncate">
                              {item.duplicateAcknowledged
                                ? "Acknowledged duplicate: "
                                : "Potential duplicate of "}
                              {item.duplicateMatches[0].binderCode
                                ? `${item.duplicateMatches[0].binderCode} · `
                                : ""}
                              <strong>{item.duplicateMatches[0].title}</strong>
                              {item.duplicateMatches[0].dateCoverage
                                ? ` (${item.duplicateMatches[0].dateCoverage})`
                                : ""}
                              {item.duplicateMatches[0].locationLabel
                                ? ` · ${item.duplicateMatches[0].locationLabel}`
                                : ""}
                              {` — ${item.duplicateMatches[0].matchReason}`}
                            </span>
                          </div>
                          {!item.duplicateAcknowledged && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(item.tempId, {
                                    duplicateAcknowledged: true,
                                  })
                                }
                                className="min-h-11 px-2 inline-flex items-center font-medium text-amber-900 underline hover:text-slate-900"
                              >
                                Keep anyway
                              </button>
                              <button
                                type="button"
                                onClick={() => removeItem(item.tempId)}
                                className="min-h-11 px-2 inline-flex items-center font-medium text-red-700 underline hover:text-red-900"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                    <ReviewLinePanel item={item} />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Extracted Title
                        </label>
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) =>
                            updateItem(item.tempId, { title: e.target.value })
                          }
                          className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Unit / Series
                        </label>
                        <input
                          type="text"
                          value={[item.unitCode, item.seriesCode]
                            .filter(Boolean)
                            .join(" ")}
                          onChange={(e) => {
                            const parts = e.target.value.split(" ");
                            updateItem(item.tempId, {
                              unitCode: parts[0] || "",
                              seriesCode: parts.slice(1).join(" "),
                            });
                          }}
                          placeholder="e.g. SDN LFPS RADAI"
                          className="w-full min-h-11 px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Date Coverage
                        </label>
                        <input
                          type="text"
                          value={item.dateCoverage}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              dateCoverage: e.target.value,
                            })
                          }
                          placeholder="e.g. March 1-31, 2026"
                          className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Auto-Matched Category
                        </label>
                        <select
                          value={item.categoryId ?? ""}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              categoryId: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                          className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">Uncategorized</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.codePrefix} — {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Target Cabinet & Shelf
                        </label>
                        <select
                          value={item.locationId ?? ""}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              locationId: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                          className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">Unassigned</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.cabinet} · {loc.shelf} ({loc.zone})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Volume / Part
                        </label>
                        <input
                          type="text"
                          value={item.volumeInfo}
                          onChange={(e) =>
                            updateItem(item.tempId, {
                              volumeInfo: e.target.value,
                            })
                          }
                          className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      {(item.metadataSchema ?? []).map((field) => (
                        <div key={field.key}>
                          <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                            {field.label}{field.required ? " *" : ""}
                          </label>
                          {field.type === "select" || field.type === "boolean" ? (
                            <select
                              value={item.metadata?.[field.key] ?? ""}
                              onChange={(event) =>
                                updateItem(item.tempId, {
                                  metadata: {
                                    ...item.metadata,
                                    [field.key]: event.target.value,
                                  },
                                })
                              }
                              className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                            >
                              <option value="">Not specified</option>
                              {(field.type === "boolean"
                                ? ["Yes", "No"]
                                : field.options
                              ).map((option) => (
                                <option key={option} value={option}>{option}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.type === "number" ? "number" : "text"}
                              value={item.metadata?.[field.key] ?? ""}
                              onChange={(event) =>
                                updateItem(item.tempId, {
                                  metadata: {
                                    ...item.metadata,
                                    [field.key]: event.target.value,
                                  },
                                })
                              }
                              className="w-full min-h-11 px-3 text-sm border border-slate-200 rounded-lg"
                            />
                          )}
                          {field.helpText && (
                            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                              {field.helpText}
                            </p>
                          )}
                        </div>
                      ))}
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                          Pre-Printed Sticker ID
                        </label>
                        <input
                          type="text"
                          value={item.preAssignedBinderCode || ""}
                          onChange={(e) => {
                            const code = e.target.value.trim().toUpperCase();
                            // Re-check the typed code against the rest of the queue
                            const clashes =
                              code !== "" &&
                              queueRef.current.some(
                                (q) =>
                                  q.tempId !== item.tempId &&
                                  q.preAssignedBinderCode === code,
                              );
                            updateItem(item.tempId, {
                              preAssignedBinderCode: code || undefined,
                              // The scanned token belonged to the OLD code, so never carry it over
                              preAssignedQrToken: undefined,
                              qrDetected: code ? true : item.qrDetected,
                              duplicateWarning: clashes
                                ? `Sticker ${code} already appears in this batch queue.`
                                : undefined,
                            });
                          }}
                          placeholder="Auto-assign on commit"
                          className="w-full min-h-11 px-3 text-sm font-mono border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
