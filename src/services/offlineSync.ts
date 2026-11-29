const CACHE_PREFIX = 'sahayakshg_view_cache_v1:';
const QUEUE_KEY = 'sahayakshg_production_queue_v1';

export interface CachedViewEnvelope<T> {
  data: T;
  cachedAt: string;
}

export interface QueuedProductionSubmission {
  client_submission_id: string;
  order_id: number;
  member_id?: number;
  order_code?: string;
  product_name?: string;
  units_completed: number;
  notes?: string | null;
  queued_at: string;
}

export function generateClientSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function saveCachedView<T>(key: string, data: T): void {
  try {
    const payload: CachedViewEnvelope<T> = {
      data,
      cachedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedView<T>(key: string): CachedViewEnvelope<T> | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedViewEnvelope<T>;
  } catch {
    return null;
  }
}

export function getProductionQueue(): QueuedProductionSubmission[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedProductionSubmission[]) : [];
  } catch {
    return [];
  }
}

function saveProductionQueue(items: QueuedProductionSubmission[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function enqueueProductionSubmission(
  entry: Omit<QueuedProductionSubmission, 'client_submission_id' | 'queued_at'>,
): QueuedProductionSubmission[] {
  const item: QueuedProductionSubmission = {
    ...entry,
    client_submission_id: generateClientSubmissionId(),
    queued_at: new Date().toISOString(),
  };
  const next = [...getProductionQueue(), item];
  saveProductionQueue(next);
  return next;
}

export function removeQueuedSubmission(clientSubmissionId: string): QueuedProductionSubmission[] {
  const next = getProductionQueue().filter((item) => item.client_submission_id !== clientSubmissionId);
  saveProductionQueue(next);
  return next;
}
