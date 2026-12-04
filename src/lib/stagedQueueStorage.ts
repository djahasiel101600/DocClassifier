import type { BatchStagedItem } from "../types";

const DATABASE_NAME = "docclassifier-staged-covers";
const DATABASE_VERSION = 1;
const ITEMS_STORE = "staged-items";
const METADATA_STORE = "queue-metadata";
const ACTIVE_QUEUE_KEY = "active";

interface QueueMetadata {
  key: string;
  pendingQrTempId: string | null;
}

export interface StoredStagedQueue {
  items: BatchStagedItem[];
  pendingQrTempId: string | null;
}

let databasePromise: Promise<IDBDatabase> | null = null;
let persistedItems = new Map<string, BatchStagedItem>();
let persistedPendingQrTempId: string | null = null;
let writes: Promise<void> = Promise.resolve();

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser does not support IndexedDB."));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(ITEMS_STORE)) {
          database.createObjectStore(ITEMS_STORE, { keyPath: "tempId" });
        }
        if (!database.objectStoreNames.contains(METADATA_STORE)) {
          database.createObjectStore(METADATA_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = null;
        };
        resolve(database);
      };
      request.onerror = () => {
        databasePromise = null;
        reject(request.error ?? new Error("Could not open staged-cover storage."));
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error("Staged-cover storage is blocked by another browser tab."));
      };
    });
  }
  return databasePromise;
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => {
      reject(transaction.error ?? new Error("Staged-cover storage transaction aborted."));
    };
    transaction.onerror = () => {
      reject(transaction.error ?? new Error("Staged-cover storage transaction failed."));
    };
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      reject(request.error ?? new Error("Staged-cover storage request failed."));
    };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStagedItem(value: unknown): value is BatchStagedItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.tempId === "string" &&
    typeof value.fileName === "string" &&
    typeof value.previewDataUrl === "string" &&
    typeof value.imageBase64 === "string" &&
    typeof value.mimeType === "string" &&
    ["queued", "scanning", "ready", "error"].includes(String(value.ocrState)) &&
    typeof value.title === "string" &&
    typeof value.unitCode === "string" &&
    typeof value.seriesCode === "string" &&
    typeof value.dateCoverage === "string" &&
    typeof value.volumeInfo === "string" &&
    typeof value.rawCoverText === "string" &&
    ["high", "medium", "low"].includes(String(value.confidence)) &&
    typeof value.confidenceReason === "string" &&
    (value.metadata === undefined ||
      (isRecord(value.metadata) &&
        Object.values(value.metadata).every((item) => typeof item === "string"))) &&
    (value.metadataSchema === undefined || Array.isArray(value.metadataSchema)) &&
    (value.schemaVersion === undefined || typeof value.schemaVersion === "number") &&
    (value.documentType === undefined || typeof value.documentType === "string") &&
    (value.categoryId === null || typeof value.categoryId === "number") &&
    (value.locationId === null || typeof value.locationId === "number") &&
    typeof value.notes === "string"
  );
}

export async function loadStagedQueue(): Promise<StoredStagedQueue> {
  const database = await openDatabase();
  const transaction = database.transaction(
    [ITEMS_STORE, METADATA_STORE],
    "readonly",
  );
  const completion = transactionComplete(transaction);
  const itemRequest = transaction.objectStore(ITEMS_STORE).getAll();
  const metadataRequest = transaction
    .objectStore(METADATA_STORE)
    .get(ACTIVE_QUEUE_KEY);
  const [storedItems, storedMetadata] = await Promise.all([
    requestResult<unknown[]>(itemRequest),
    requestResult<QueueMetadata | undefined>(metadataRequest),
    completion,
  ] as const);

  if (!storedItems.every(isStagedItem)) {
    throw new Error("Stored staged-cover data is invalid and could not be restored.");
  }

  persistedItems = new Map(storedItems.map((item) => [item.tempId, item]));
  const savedPendingId =
    storedMetadata?.key === ACTIVE_QUEUE_KEY &&
    typeof storedMetadata.pendingQrTempId === "string"
      ? storedMetadata.pendingQrTempId
      : null;
  const pendingItem = savedPendingId
    ? persistedItems.get(savedPendingId)
    : undefined;
  persistedPendingQrTempId = savedPendingId;

  return {
    items: storedItems.map((item) =>
      item.ocrState === "scanning" ? { ...item, ocrState: "queued" } : item,
    ),
    pendingQrTempId:
      pendingItem?.qrDetected === false ? savedPendingId : null,
  };
}

async function writeStagedQueue(
  items: BatchStagedItem[],
  pendingQrTempId: string | null,
): Promise<void> {
  const database = await openDatabase();
  const nextItems = new Map(items.map((item) => [item.tempId, item]));
  const changedItems = items.filter(
    (item) => persistedItems.get(item.tempId) !== item,
  );
  const removedIds = [...persistedItems.keys()].filter(
    (tempId) => !nextItems.has(tempId),
  );
  const metadataChanged = persistedPendingQrTempId !== pendingQrTempId;

  if (
    changedItems.length === 0 &&
    removedIds.length === 0 &&
    !metadataChanged
  ) {
    return;
  }

  const transaction = database.transaction(
    [ITEMS_STORE, METADATA_STORE],
    "readwrite",
  );
  const completion = transactionComplete(transaction);
  const itemStore = transaction.objectStore(ITEMS_STORE);
  changedItems.forEach((item) => itemStore.put(item));
  removedIds.forEach((tempId) => itemStore.delete(tempId));
  if (metadataChanged) {
    transaction.objectStore(METADATA_STORE).put({
      key: ACTIVE_QUEUE_KEY,
      pendingQrTempId,
    } satisfies QueueMetadata);
  }
  await completion;

  persistedItems = nextItems;
  persistedPendingQrTempId = pendingQrTempId;
}

export function saveStagedQueue(
  items: BatchStagedItem[],
  pendingQrTempId: string | null,
): Promise<void> {
  const snapshot = [...items];
  const write = writes.then(() =>
    writeStagedQueue(snapshot, pendingQrTempId),
  );
  writes = write.catch(() => undefined);
  return write;
}
