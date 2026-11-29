import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../services/api';
import {
  enqueueProductionSubmission,
  getProductionQueue,
  removeQueuedSubmission,
  type QueuedProductionSubmission,
} from '../services/offlineSync';

interface OfflineContextValue {
  isOnline: boolean;
  pendingQueue: QueuedProductionSubmission[];
  syncing: boolean;
  lastSyncMessage: string | null;
  queueProduction: (entry: Omit<QueuedProductionSubmission, 'client_submission_id' | 'queued_at'>) => void;
  syncNow: () => Promise<number>;
  clearSyncMessage: () => void;
}

const OfflineContext = createContext<OfflineContextValue | undefined>(undefined);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingQueue, setPendingQueue] = useState<QueuedProductionSubmission[]>(() => getProductionQueue());
  const [syncing, setSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const syncNow = useCallback(async (): Promise<number> => {
    if (syncingRef.current) return 0;
    const queue = getProductionQueue();
    if (queue.length === 0) return 0;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 0;
    }

    syncingRef.current = true;
    setSyncing(true);
    let syncedCount = 0;

    try {
      for (const item of queue) {
        try {
          await apiRequest('/api/production', {
            method: 'POST',
            body: JSON.stringify({
              order_id: item.order_id,
              member_id: item.member_id,
              units_completed: item.units_completed,
              notes: item.notes || 'Synced after offline entry',
              client_submission_id: item.client_submission_id,
            }),
          });
          const next = removeQueuedSubmission(item.client_submission_id);
          setPendingQueue(next);
          syncedCount += 1;
        } catch (err) {
          // Stop on network outage; keep remaining items queued safely
          if (err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
            break;
          }
          // Validation/business error: drop invalid queued entry and surface reason
          const next = removeQueuedSubmission(item.client_submission_id);
          setPendingQueue(next);
          setLastSyncMessage(
            err instanceof Error ? `Skipped queued entry: ${err.message}` : 'Skipped an invalid queued entry.',
          );
        }
      }

      if (syncedCount > 0) {
        setLastSyncMessage(`Synced ${syncedCount} offline production update${syncedCount > 1 ? 's' : ''}.`);
        queryClient.invalidateQueries({ queryKey: ['member-allocations'] });
        queryClient.invalidateQueries({ queryKey: ['production-updates'] });
        queryClient.invalidateQueries({ queryKey: ['allocations-for-prod'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
        queryClient.invalidateQueries({ queryKey: ['member-my-summary'] });
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
    return syncedCount;
  }, [queryClient]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncNow();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncNow]);

  const queueProduction = useCallback(
    (entry: Omit<QueuedProductionSubmission, 'client_submission_id' | 'queued_at'>) => {
      const next = enqueueProductionSubmission(entry);
      setPendingQueue(next);
      setLastSyncMessage('Saved offline. Will sync automatically when internet returns.');
    },
    [],
  );

  const clearSyncMessage = useCallback(() => setLastSyncMessage(null), []);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        pendingQueue,
        syncing,
        lastSyncMessage,
        queueProduction,
        syncNow,
        clearSyncMessage,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error('useOffline must be used within OfflineProvider');
  }
  return ctx;
}
