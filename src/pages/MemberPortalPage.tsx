import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CheckSquare, Clock, Pause, Play, Square, Volume2 } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  MemberAvatar,
  PageHeader,
  StatMetric,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useOffline } from '../contexts/OfflineContext';
import { apiRequest } from '../services/api';
import { generateClientSubmissionId, loadCachedView, saveCachedView } from '../services/offlineSync';
import type { AllocationItem, LanguageCode } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface MemberSummaryResponse {
  member: {
    id: number;
    member_code: string;
    full_name: string;
    preferred_language: LanguageCode;
  };
  totals: {
    total_accepted_units: number;
    total_earnings: number;
    pending_amount: number;
    approved_amount: number;
    paid_amount: number;
  };
  speech_summary: {
    language: string;
    text: string;
  };
}

const AUDIO_LANGS: Array<{ code: LanguageCode; label: string }> = [
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'en', label: 'English' },
];

const QUALITY_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  approved: { label: 'Quality Approved', cls: 'bg-[#EEF7F0] text-[#15803D] border-[#CFE6D4]' },
  rework_needed: { label: 'Rework Required', cls: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]' },
  pending_inspection: { label: 'Pending Inspection', cls: 'bg-[#F3F0FF] text-[#3B2F63] border-[#DDD6FE]' },
  not_submitted: { label: 'Not Yet Inspected', cls: 'bg-[#F3F4F6] text-[#526058] border-[#E2E6E2]' },
};

export function MemberPortalPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const { language, setLanguage, speakText, pauseSpeaking, resumeSpeaking, stopSpeaking, isSpeaking, isPaused, t } =
    useLanguage();
  const { isOnline, queueProduction, pendingQueue } = useOffline();
  const queryClient = useQueryClient();

  const [submitUnitsMap, setSubmitUnitsMap] = useState<Record<number, number>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [audioFallback, setAudioFallback] = useState<string | null>(null);

  const { data: allocations, isLoading } = useQuery({
    queryKey: ['member-allocations'],
    queryFn: async () => {
      try {
        const res = await apiRequest<AllocationItem[]>('/api/allocations');
        saveCachedView(`member_allocs_${user?.id || 'me'}`, res);
        return res;
      } catch (err) {
        const cached = loadCachedView<AllocationItem[]>(`member_allocs_${user?.id || 'me'}`);
        if (cached && (!navigator.onLine || err instanceof TypeError)) {
          return cached.data;
        }
        throw err;
      }
    },
  });

  const { data: mySummary } = useQuery({
    queryKey: ['member-my-summary', language],
    queryFn: async () => {
      try {
        const res = await apiRequest<MemberSummaryResponse>(`/api/earnings/my-summary?lang=${language}`);
        saveCachedView(`member_summary_${user?.id || 'me'}_${language}`, res);
        return res;
      } catch (err) {
        const cached = loadCachedView<MemberSummaryResponse>(`member_summary_${user?.id || 'me'}_${language}`);
        if (cached && (!navigator.onLine || err instanceof TypeError)) {
          return cached.data;
        }
        throw err;
      }
    },
    enabled: Boolean(user?.member_id),
  });

  const submitProdMutation = useMutation({
    mutationFn: async ({
      order_id,
      order_code,
      product_name,
      units_completed,
    }: {
      order_id: number;
      order_code?: string;
      product_name?: string;
      units_completed: number;
    }) => {
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        queueProduction({
          order_id,
          order_code,
          product_name,
          units_completed,
          notes: 'Submitted via Member Portal (Offline)',
        });
        return { queued: true };
      }
      try {
        return await apiRequest('/api/production', {
          method: 'POST',
          body: JSON.stringify({
            order_id,
            units_completed,
            notes: 'Submitted via Member Portal',
            client_submission_id: generateClientSubmissionId(),
          }),
        });
      } catch (err) {
        if (err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          queueProduction({
            order_id,
            order_code,
            product_name,
            units_completed,
            notes: 'Submitted via Member Portal (Offline)',
          });
          return { queued: true };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setErrMsg(null);
      if (res && typeof res === 'object' && 'queued' in res) {
        setMsg(tUi("Saved offline! Your completed work is queued and will sync automatically when connected."));
      } else {
        setMsg(tUi("Completed units submitted! Your Group Leader will inspect the batch."));
        queryClient.invalidateQueries({ queryKey: ['member-allocations'] });
        queryClient.invalidateQueries({ queryKey: ['member-my-summary'] });
      }
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : 'Submission failed'),
  });

  const handlePlayAudio = () => {
    const text = mySummary?.speech_summary?.text;
    if (!text) return;
    setAudioFallback(null);
    if (isSpeaking && isPaused) {
      resumeSpeaking();
      return;
    }
    const res = speakText(text, language);
    if (!res.supported || !res.voiceFound) {
      setAudioFallback(res.message || t('tts.unavailable'));
    }
  };

  const totalAssigned = (allocations || []).reduce((s, a) => s + a.assigned_quantity, 0);
  const totalCompleted = (allocations || []).reduce((s, a) => s + a.completed_quantity, 0);
  const totalRemaining = (allocations || []).reduce((s, a) => s + a.remaining_to_complete, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${user?.full_name || 'Member'} — ${t('member.portal_title')}`}
        subtitle={(tUi("Member Code: ") + (user?.member_code || '—') + tUi(" · View your assigned orders, submit completed work, review quality feedback, and track your earnings."))}
        actions={
          <Link
            to="/member-earnings"
            className="min-h-[46px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-2"
          >
            <Volume2 className="w-4 h-4" />
            <span>{tUi("Full Audio Earnings Page")}</span>
          </Link>
        }
      />

      {msg && <AlertBanner tone="success" message={msg} />}
      {errMsg && <AlertBanner tone="error" message={errMsg} />}
      {pendingQueue.length > 0 && (
        <AlertBanner
          tone="info"
          message={`${pendingQueue.length} offline work update(s) queued on this device and awaiting connection sync.`}
        />
      )}

      {/* Personal Overview & Audio Playback Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-[#E2E6E2] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <MemberAvatar name={user?.full_name || 'Member'} size="lg" />
              <div>
                <div className="text-lg font-bold text-[#18221D]">{user?.full_name}</div>
                <div className="text-xs text-[#526058]">
                  {user?.group_name} · <span className="font-mono-num">{user?.member_code}</span>
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#526058]">{tUi("Personal Earnings")}</div>
              <div className="text-2xl font-bold font-mono-num text-[#0F5C52]">
                {formatINR(mySummary?.totals.total_earnings ?? 0)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatMetric label="Target Units" value={totalAssigned} />
            <StatMetric label="Completed" value={totalCompleted} />
            <StatMetric
              label="Remaining"
              value={totalRemaining}
              tone={totalRemaining > 0 ? 'warning' : 'nominal'}
            />
            <StatMetric
              label="Accepted"
              value={mySummary?.totals.total_accepted_units ?? 0}
              tone="nominal"
            />
          </div>

          {mySummary && (
            <div className="grid grid-cols-3 gap-2.5 pt-1 text-xs">
              <div className="p-2.5 rounded-lg bg-[#FFF7ED] border border-[#FED7AA]">
                <div className="text-[#C2410C]">{tUi("Pending Approval")}</div>
                <div className="font-bold font-mono-num text-[#18221D] mt-0.5">
                  {formatINR(mySummary.totals.pending_amount)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F3F0FF] border border-[#DDD6FE]">
                <div className="text-[#3B2F63]">{tUi("Approved to Pay")}</div>
                <div className="font-bold font-mono-num text-[#18221D] mt-0.5">
                  {formatINR(mySummary.totals.approved_amount)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#EEF7F0] border border-[#CFE6D4]">
                <div className="text-[#15803D]">{tUi("Paid to Member")}</div>
                <div className="font-bold font-mono-num text-[#15803D] mt-0.5">
                  {formatINR(mySummary.totals.paid_amount)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Simple Language Audio Playback Card */}
        <div className="lg:col-span-5 bg-[#F3F0FF] border border-[#DDD6FE] rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#3B2F63]">{tUi("Audio Earnings Summary")}</div>
              <span className="text-[11px] font-medium text-[#526058]">
                {isSpeaking ? (isPaused ? tUi("Paused") : tUi("Playing")) : tUi("Ready")}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {AUDIO_LANGS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    setLanguage(opt.code);
                  }}
                  className={`min-h-[38px] px-2 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                    language === opt.code
                      ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                      : 'bg-white text-[#18221D] border-[#DDD6FE]'
                  }`}
                >
                  {tUi(opt.label)}
                </button>
              ))}
            </div>

            <div className="p-3 rounded-lg bg-white border border-[#DDD6FE] text-xs text-[#18221D] leading-relaxed">
              {mySummary?.speech_summary?.text || 'Loading your spoken earnings summary...'}
            </div>

            {audioFallback && (
              <div className="text-[11px] text-[#C2410C] bg-[#FFF7ED] border border-[#FED7AA] rounded-lg p-2">
                {audioFallback}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!mySummary?.speech_summary?.text}
              onClick={isSpeaking && !isPaused ? pauseSpeaking : handlePlayAudio}
              className="flex-1 min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-lg flex items-center justify-center gap-1.5"
            >
              {isSpeaking && !isPaused ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{isSpeaking && !isPaused ? tUi("Pause Audio") : isPaused ? tUi("Resume Audio") : tUi("Listen Summary")}</span>
            </button>
            {isSpeaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-[#18221D] bg-white border border-[#DDD6FE] rounded-lg flex items-center justify-center gap-1"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{tUi("Stop")}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <Link
        to="/quality"
        className="flex items-center justify-between gap-3 p-4 bg-white border border-[#DCE3DC] hover:border-[#0F5C52] rounded-xl transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#EEF7F0] text-[#15803D] shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#18221D]">{tUi("Shared Quality Scorecard")}</div>
            <div className="text-xs text-[#526058]">{tUi("See the standards used to inspect your work and review your results.")}</div>
          </div>
        </div>
        <span className="text-xs font-semibold text-[#0F5C52] shrink-0">{tUi("View Scorecard")} →</span>
      </Link>

      {/* Assigned Orders List */}
      <SurfaceCard title={t('member.assigned_work')}>
        {isLoading ? (
          <LoadingRows rows={4} />
        ) : !allocations || allocations.length === 0 ? (
          <EmptyState
            title={tUi("No orders assigned yet")}
            description="Once your Group Leader assigns work to you, it will appear here."
          />
        ) : (
          <div className="space-y-4">
            {allocations.map((a) => {
              const inputVal = submitUnitsMap[a.id] ?? Math.min(10, a.remaining_to_complete);
              const qInfo = QUALITY_BADGE_MAP[a.quality_status || 'not_submitted'] || QUALITY_BADGE_MAP.not_submitted;
              return (
                <div key={a.id} className="p-4 sm:p-5 border border-[#DCE3DC] rounded-xl bg-[#FAF8F4] space-y-4">
                  {/* Top Header: Order, Product & Status Badges */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-[#18221D]">{a.product_name}</span>
                        <span className="font-mono-num text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] px-2 py-0.5 rounded">
                          {a.order_code}
                        </span>
                      </div>
                      {a.buyer_name && (
                        <div className="text-xs text-[#526058]">{tUi("Buyer:")} {a.buyer_name}</div>
                      )}
                      {a.product_description && (
                        <div className="text-xs text-[#18221D]">{a.product_description}</div>
                      )}
                      <div className="text-xs text-[#526058] flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {tUi("Deadline:")} <strong className="font-mono-num text-[#18221D]">{formatDate(a.delivery_deadline)}</strong>
                        </span>
                        <span>
                          {tUi("Rate:")} <strong className="font-mono-num text-[#18221D]">{formatINR(a.payout_rate_per_unit)} {tUi("/ accepted")} {a.unit}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${qInfo.cls}`}>
                        {tUi(qInfo.label)}
                      </span>
                      <StatusLabel status={a.payment_status || 'pending'} />
                    </div>
                  </div>

                  {/* Required Skills & Leader Notes */}
                  {((a.required_skills && a.required_skills.length > 0) || a.assignment_notes || a.quality_requirements) && (
                    <div className="bg-white border border-[#E2E6E2] rounded-lg p-3 space-y-1.5 text-xs">
                      {a.required_skills && a.required_skills.length > 0 && (
                        <div className="text-[#526058]">
                          {tUi("Required Skills:")}{' '}
                          <span className="font-semibold text-[#18221D]">{a.required_skills.join(', ')}</span>
                        </div>
                      )}
                      {a.quality_requirements && (
                        <div className="text-[#526058]">
                          {tUi("Quality Spec:")} <span className="text-[#18221D]">{a.quality_requirements}</span>
                        </div>
                      )}
                      {a.assignment_notes && (
                        <div className="text-[#526058]">
                          {tUi("Leader Notes:")} <span className="font-medium text-[#0F5C52]">{a.assignment_notes}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Quantities & Order Earnings Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center bg-white border border-[#DCE3DC] rounded-lg p-3 text-xs">
                    <div>
                      <div className="text-[#526058]">{tUi("Target Qty")}</div>
                      <div className="font-mono-num font-bold text-sm text-[#18221D] mt-0.5">
                        {a.assigned_quantity} {a.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#526058]">{tUi("Completed")}</div>
                      <div className="font-mono-num font-bold text-sm text-[#18221D] mt-0.5">
                        {a.completed_quantity} {a.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#526058]">{tUi("Remaining")}</div>
                      <div className="font-mono-num font-bold text-sm text-[#C2410C] mt-0.5">
                        {a.remaining_to_complete} {a.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#526058]">{tUi("Accepted")}</div>
                      <div className="font-mono-num font-bold text-sm text-[#15803D] mt-0.5">
                        {a.accepted_quantity} {a.unit}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1 bg-[#EEF7F0] rounded-md py-1 px-2">
                      <div className="text-[#15803D]">{tUi("Order Earnings")}</div>
                      <div className="font-mono-num font-bold text-sm text-[#0F5C52] mt-0.5">
                        {formatINR(a.earning_amount ?? a.accepted_quantity * a.payout_rate_per_unit)}
                      </div>
                    </div>
                  </div>

                  {/* Rejected / Rework Banner when applicable */}
                  {a.rejected_quantity > 0 && (
                    <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-lg p-3 flex items-start gap-2.5 text-xs">
                      <AlertTriangle className="w-4 h-4 text-[#C2410C] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#C2410C]">
                          {tUi("Rejected / Rework Units:")} <span className="font-mono-num">{a.rejected_quantity} {a.unit}</span>
                        </div>
                        <div className="text-[#18221D]">
                          {tUi("Rework Requirements:")} {a.rework_notes || 'Please re-check stitching and handle finishing before resubmitting.'}
                        </div>
                      </div>
                    </div>
                  )}

                  {a.quality_status === 'approved' && a.rejected_quantity === 0 && a.accepted_quantity > 0 && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{tUi("All inspected units (")}{a.accepted_quantity} {a.unit}{tUi(") passed quality verification.")}</span>
                    </div>
                  )}

                  {/* Production Submission Control */}
                  {a.status === 'approved' && a.remaining_to_complete > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                      <div className="flex items-center gap-2">
                        <label htmlFor={`submit-units-${a.id}`} className="text-xs font-medium text-[#18221D]">
                          {tUi("Submit Completed Units:")}
                        </label>
                        <input
                          id={`submit-units-${a.id}`}
                          type="number"
                          min={1}
                          max={a.remaining_to_complete}
                          value={inputVal}
                          onChange={(e) => setSubmitUnitsMap((prev) => ({ ...prev, [a.id]: Number(e.target.value) }))}
                          className="w-24 min-h-[44px] px-3 py-1.5 text-sm font-mono-num bg-white border border-[#DCE3DC] rounded-md"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={submitProdMutation.isPending || inputVal <= 0 || inputVal > a.remaining_to_complete}
                        onClick={() =>
                          submitProdMutation.mutate({
                            order_id: a.order_id,
                            order_code: a.order_code,
                            product_name: a.product_name,
                            units_completed: inputVal,
                          })
                        }
                        className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-md flex items-center justify-center gap-2"
                      >
                        <CheckSquare className="w-4 h-4" />
                        <span>{t('member.submit_progress')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
