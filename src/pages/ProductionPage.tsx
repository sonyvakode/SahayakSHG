import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Upload, X } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { useOffline } from '../contexts/OfflineContext';
import { apiRequest, getInMemoryToken } from '../services/api';
import { generateClientSubmissionId, loadCachedView, saveCachedView } from '../services/offlineSync';
import type { AllocationItem } from '../types';
import { formatDate } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface ProductionRecord {
  id: number;
  order_id: number;
  order_code: string;
  product_name: string;
  unit: string;
  member_id: number;
  member_name: string;
  units_completed: number;
  report_date: string;
  status: string;
  notes: string | null;
  photo_filename: string | null;
}

export function ProductionPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const { isOnline, queueProduction, pendingQueue } = useOffline();
  const queryClient = useQueryClient();

  const [selectedAllocId, setSelectedAllocId] = useState<string>('');
  const [unitsCompleted, setUnitsCompleted] = useState<number>(20);
  const [notes, setNotes] = useState('');
  const [photoMeta, setPhotoMeta] = useState<{ photo_filename: string; photo_mime: string; photo_size: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoPreviewLabel, setPhotoPreviewLabel] = useState<string>('');

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const handleViewPhoto = async (filename: string, label: string) => {
    setErrorMsg(null);
    try {
      const token = getInMemoryToken();
      const res = await fetch(`/api/production/photos/${encodeURIComponent(filename)}`, {
        headers: {
          'X-Requested-With': 'SahayakSHG',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error('Could not load photo evidence.');
      }
      const blob = await res.blob();
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
      setPhotoPreviewUrl(URL.createObjectURL(blob));
      setPhotoPreviewLabel(label);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load photo evidence.');
    }
  };

  const { data: allocations, isLoading: loadingAllocs } = useQuery({
    queryKey: ['allocations-for-prod'],
    queryFn: async () => {
      try {
        const res = await apiRequest<AllocationItem[]>('/api/allocations');
        saveCachedView('allocations_for_prod', res);
        return res;
      } catch (err) {
        const cached = loadCachedView<AllocationItem[]>('allocations_for_prod');
        if (cached && (!navigator.onLine || err instanceof TypeError)) {
          return cached.data;
        }
        throw err;
      }
    },
  });

  const { data: updates, isLoading: loadingUpdates } = useQuery({
    queryKey: ['production-updates'],
    queryFn: async () => {
      try {
        const res = await apiRequest<ProductionRecord[]>('/api/production');
        saveCachedView('production_updates', res);
        return res;
      } catch (err) {
        const cached = loadCachedView<ProductionRecord[]>('production_updates');
        if (cached && (!navigator.onLine || err instanceof TypeError)) {
          return cached.data;
        }
        throw err;
      }
    },
  });

  const approvedAllocs = (allocations || []).filter((a) => a.status === 'approved' && a.remaining_to_complete > 0);
  const activeAlloc = approvedAllocs.find((a) => String(a.id) === selectedAllocId) || approvedAllocs[0];

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const uploaded = await apiRequest<{ photo_filename: string; photo_mime: string; photo_size: number }>(
        '/api/production/upload-photo',
        { method: 'POST', body: fd },
      );
      setPhotoMeta(uploaded);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!activeAlloc) throw new Error('Select an active allocation first.');
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        queueProduction({
          order_id: activeAlloc.order_id,
          member_id: user?.role === 'leader' ? activeAlloc.member_id : undefined,
          order_code: activeAlloc.order_code,
          product_name: activeAlloc.product_name,
          units_completed: Number(unitsCompleted),
          notes: notes || null,
        });
        return { queued: true };
      }
      try {
        return await apiRequest('/api/production', {
          method: 'POST',
          body: JSON.stringify({
            order_id: activeAlloc.order_id,
            member_id: user?.role === 'leader' ? activeAlloc.member_id : undefined,
            units_completed: Number(unitsCompleted),
            notes: notes || null,
            photo_filename: photoMeta?.photo_filename || null,
            photo_mime: photoMeta?.photo_mime || null,
            photo_size: photoMeta?.photo_size || null,
            client_submission_id: generateClientSubmissionId(),
          }),
        });
      } catch (err) {
        if (err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          queueProduction({
            order_id: activeAlloc.order_id,
            member_id: user?.role === 'leader' ? activeAlloc.member_id : undefined,
            order_code: activeAlloc.order_code,
            product_name: activeAlloc.product_name,
            units_completed: Number(unitsCompleted),
            notes: notes || null,
          });
          return { queued: true };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      if (res && typeof res === 'object' && 'queued' in res) {
        setSuccessMsg(tUi("Saved offline. Your production update is queued and will sync automatically when online."));
      } else {
        setSuccessMsg(tUi("Production progress submitted successfully."));
        queryClient.invalidateQueries({ queryKey: ['production-updates'] });
        queryClient.invalidateQueries({ queryKey: ['allocations-for-prod'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      }
      setNotes('');
      setPhotoMeta(null);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to log production'),
  });

  const reviewMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/api/production/${id}/review`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['production-updates'] }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Production Tracking")}
        subtitle={tUi("Log completed units per assigned allocation, upload optional photo evidence, and review batch progress.")}
      />

      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}
      {successMsg && <AlertBanner tone="success" message={successMsg} />}
      {pendingQueue.length > 0 && (
        <AlertBanner
          tone="info"
          message={`${pendingQueue.length} offline production submission(s) queued locally (${pendingQueue
            .map((q) => `${q.units_completed} units for ${q.order_code || `#${q.order_id}`}`)
            .join(', ')}).`}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SurfaceCard title={tUi("Log Completed Production")} subtitle={tUi("Validated against approved assignment limits")}>
          {loadingAllocs ? (
            <LoadingRows rows={3} />
          ) : approvedAllocs.length === 0 ? (
            <p className="text-sm text-[#526058]">{tUi("No pending approved allocations available to log right now.")}</p>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">{tUi("Assigned Work Batch")}</label>
                <select
                  value={activeAlloc?.id || ''}
                  onChange={(e) => setSelectedAllocId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
                >
                  {approvedAllocs.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.order_code} · {a.product_name} — {a.member_name} ({a.remaining_to_complete} {a.unit} {tUi("left)")}
                    </option>
                  ))}
                </select>
              </div>

              {activeAlloc && (
                <div className="p-3 bg-[#FAF8F4] border border-[#DCE3DC] rounded text-xs space-y-1">
                  <div>
                    {tUi("Assigned:")} <strong className="font-mono-num">{activeAlloc.assigned_quantity}</strong> {tUi("· Completed:")}{' '}
                    <strong className="font-mono-num">{activeAlloc.completed_quantity}</strong> {tUi("· Remaining:")}{' '}
                    <strong className="font-mono-num text-[#0F5C52]">{activeAlloc.remaining_to_complete}</strong>
                  </div>
                  <div className="h-2 bg-[#E3EBE4] rounded-full overflow-hidden">
                    <div className="h-full bg-[#0F5C52]" style={{ width: `${activeAlloc.progress_pct}%` }} />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">{tUi("Units Completed Today *")}</label>
                <input
                  type="number"
                  min={1}
                  max={activeAlloc?.remaining_to_complete || 10000}
                  value={unitsCompleted}
                  onChange={(e) => setUnitsCompleted(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">{tUi("Production Notes")}</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={tUi("Optional batch details...")}
                  className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">{tUi("Photo Evidence (JPEG/PNG/WebP, max 5 MB)")}</label>
                <label className="flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 text-xs font-medium border border-dashed border-[#9DB2A1] rounded-md bg-[#FAF8F4] cursor-pointer hover:bg-[#EEF4EF]">
                  <Camera className="w-4 h-4 text-[#0F5C52]" />
                  <span>{uploading ? tUi("Uploading...") : photoMeta ? (tUi("Attached: ") + (photoMeta.photo_filename)) : tUi("Choose Photo")}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>

              <button
                type="button"
                disabled={submitMutation.isPending || uploading || unitsCompleted <= 0}
                onClick={() => submitMutation.mutate()}
                className="w-full min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>{submitMutation.isPending ? tUi("Submitting...") : tUi("Submit Production Update")}</span>
              </button>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard className="lg:col-span-2" title={tUi("Production Progress History")}>
          {loadingUpdates ? (
            <LoadingRows rows={5} />
          ) : !updates || updates.length === 0 ? (
            <EmptyState title={tUi("No production updates logged")} description="Submit completed units from the form on the left." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                    <th className="py-2 pr-3">{tUi("Date")}</th>
                    <th className="py-2 px-3">{tUi("Order & Member")}</th>
                    <th className="py-2 px-3 text-right">{tUi("Units")}</th>
                    <th className="py-2 px-3">{tUi("Evidence")}</th>
                    <th className="py-2 px-3">{tUi("Status")}</th>
                    {user?.role === 'leader' && <th className="py-2 pl-3 text-right">{tUi("Review")}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EE]">
                  {updates.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3 font-mono-num text-xs whitespace-nowrap">{formatDate(u.report_date)}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{u.order_code} · {u.product_name}</div>
                        <div className="text-xs text-[#526058]">{u.member_name}{u.notes ? ` — ${u.notes}` : ''}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold">
                        {u.units_completed} {u.unit}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {u.photo_filename ? (
                          <button
                            type="button"
                            onClick={() => handleViewPhoto(u.photo_filename!, `${u.order_code} · ${u.member_name}`)}
                            className="text-[#0F5C52] underline font-medium"
                          >
                            {tUi("View Photo")}
                          </button>
                        ) : (
                          <span className="text-[#526058]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel status={u.status} />
                      </td>
                      {user?.role === 'leader' && (
                        <td className="py-2.5 pl-3 text-right">
                          {u.status !== 'reviewed' && (
                            <button
                              type="button"
                              onClick={() => reviewMutation.mutate(u.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#EEF4EF] border border-[#DCE3DC] rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{tUi("Mark Reviewed")}</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      </div>
      {photoPreviewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPhotoPreviewUrl(null)}
        >
          <div
            className="bg-white border border-[#DCE3DC] rounded-lg max-w-xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EEF2EE] pb-2">
              <div className="text-sm font-semibold text-[#18221D]">{tUi("Production Photo Evidence —")} {photoPreviewLabel}</div>
              <button
                type="button"
                onClick={() => setPhotoPreviewUrl(null)}
                className="p-1.5 rounded hover:bg-[#EEF4EF] text-[#526058]"
                aria-label={tUi("Close preview")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={photoPreviewUrl} alt={photoPreviewLabel} className="w-full max-h-[70vh] object-contain rounded bg-[#FAF8F4]" />
          </div>
        </div>
      )}
    </div>
  );
}
