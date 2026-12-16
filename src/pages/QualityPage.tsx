import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type {
  AllocationItem,
  QualityCriterionKey,
  QualityScorecardDefinition,
  QualityScorecardRatings,
  QualityScorecardResult,
} from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface QualityRecord {
  id: number;
  order_code: string;
  product_name: string;
  unit: string;
  member_name: string;
  submitted_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  rejection_reason: string | null;
  inspection_date: string;
  inspector_name: string;
  notes: string | null;
  scorecard: QualityScorecardResult | null;
}

type QualityRatingInput = Record<QualityCriterionKey, number | null>;

const INITIAL_RATINGS: QualityRatingInput = {
  workmanship: null,
  specification_compliance: null,
  material_construction: null,
  function_durability: null,
  cleanliness_packaging: null,
};

const RATING_LABELS = [
  '1 — Does not meet',
  '2 — Major correction needed',
  '3 — Meets minimum',
  '4 — Good',
  '5 — Excellent',
];

export function QualityPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [selectedAllocId, setSelectedAllocId] = useState('');
  const [submittedQty, setSubmittedQty] = useState(0);
  const [acceptedQty, setAcceptedQty] = useState(0);
  const [rejectedQty, setRejectedQty] = useState(0);
  const [rejectionReason, setRejectionReason] = useState('');
  const [notes, setNotes] = useState('');
  const [scorecardRatings, setScorecardRatings] = useState<QualityRatingInput>(INITIAL_RATINGS);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data: allocations } = useQuery({
    queryKey: ['allocations-for-qc'],
    queryFn: () => apiRequest<AllocationItem[]>('/api/allocations'),
  });

  const { data: inspections, isLoading } = useQuery({
    queryKey: ['quality-inspections'],
    queryFn: () => apiRequest<QualityRecord[]>('/api/quality'),
  });

  const { data: scorecard, isLoading: isScorecardLoading, error: scorecardError } = useQuery({
    queryKey: ['quality-scorecard'],
    queryFn: () => apiRequest<QualityScorecardDefinition>('/api/quality/scorecard'),
  });

  const uninspectedAllocs = (allocations || []).filter(
    (a) => a.completed_quantity - (a.accepted_quantity + a.rejected_quantity) > 0,
  );
  const activeAlloc = uninspectedAllocs.find((a) => String(a.id) === selectedAllocId) || uninspectedAllocs[0];
  const maxInspectable = activeAlloc
    ? Math.max(activeAlloc.completed_quantity - (activeAlloc.accepted_quantity + activeAlloc.rejected_quantity), 0)
    : 0;

  const handleSelectAlloc = (idStr: string) => {
    setSelectedAllocId(idStr);
    const found = uninspectedAllocs.find((a) => String(a.id) === idStr);
    if (found) {
      const avail = Math.max(found.completed_quantity - (found.accepted_quantity + found.rejected_quantity), 0);
      setSubmittedQty(avail);
      setAcceptedQty(avail);
      setRejectedQty(0);
    }
  };

  const effectiveSubmitted = submittedQty > 0 ? submittedQty : maxInspectable;
  const effectiveAccepted = acceptedQty > 0 || rejectedQty > 0 ? acceptedQty : maxInspectable;

  const inspectMutation = useMutation({
    mutationFn: () => {
      if (!activeAlloc) throw new Error('No uninspected production batch selected.');
      if (!scorecard || !scorecard.criteria.every((criterion) => scorecardRatings[criterion.key] !== null)) {
        throw new Error('Rate every scorecard criterion before submitting this inspection.');
      }
      const ratings: QualityScorecardRatings = {
        workmanship: scorecardRatings.workmanship ?? 0,
        specification_compliance: scorecardRatings.specification_compliance ?? 0,
        material_construction: scorecardRatings.material_construction ?? 0,
        function_durability: scorecardRatings.function_durability ?? 0,
        cleanliness_packaging: scorecardRatings.cleanliness_packaging ?? 0,
      };
      return apiRequest<{ updated_member_earnings: number }>('/api/quality', {
        method: 'POST',
        body: JSON.stringify({
          order_id: activeAlloc.order_id,
          member_id: activeAlloc.member_id,
          submitted_quantity: Number(effectiveSubmitted),
          accepted_quantity: Number(effectiveAccepted),
          rejected_quantity: Number(rejectedQty),
          rejection_reason: rejectionReason || null,
          notes: notes || null,
          scorecard_ratings: ratings,
        }),
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setSuccessMsg((tUi("Quality inspection saved. Member earnings recalculated to ") + (formatINR(res.updated_member_earnings)) + tUi(".")));
      setRejectionReason('');
      setNotes('');
      setSubmittedQty(0);
      setAcceptedQty(0);
      setRejectedQty(0);
      setScorecardRatings(INITIAL_RATINGS);
      queryClient.invalidateQueries({ queryKey: ['quality-inspections'] });
      queryClient.invalidateQueries({ queryKey: ['allocations-for-qc'] });
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Quality submission failed'),
  });

  const invalidSum = Number(effectiveAccepted) + Number(rejectedQty) > Number(effectiveSubmitted);
  const scorecardComplete = Boolean(
    scorecard && scorecard.criteria.every((criterion) => scorecardRatings[criterion.key] !== null),
  );
  const scorecardScore = scorecard && scorecardComplete
    ? Math.round(scorecard.criteria.reduce(
        (total, criterion) => total + (scorecardRatings[criterion.key] ?? 0) * criterion.weight / 5,
        0,
      ))
    : null;
  const scorecardMeetsStandard = Boolean(
    scorecard
      && scorecardScore !== null
      && scorecardScore >= scorecard.pass_score
      && scorecard.criteria.every((criterion) => (scorecardRatings[criterion.key] ?? 0) >= scorecard.minimum_criterion_rating),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Quality Inspection")}
        subtitle={tUi("Inspect submitted batches, record accepted vs. rejected units, and update member earnings deterministically.")}
      />

      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}
      {successMsg && <AlertBanner tone="success" message={successMsg} />}
      {scorecardError && <AlertBanner tone="error" message={scorecardError instanceof Error ? scorecardError.message : 'Unable to load the shared quality scorecard.'} />}

      <SurfaceCard
        title={tUi("Shared Product Quality Scorecard")}
        subtitle={tUi("The same weighted standards are used for every member; also check any customer-specific order requirements.")}
      >
        {isScorecardLoading || !scorecard ? (
          <p className="text-sm text-[#526058]">{tUi("Loading shared scorecard...")}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {scorecard.criteria.map((criterion) => (
              <div key={criterion.key} className="rounded-md border border-[#DCE3DC] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{tUi(criterion.name)}</span>
                  <span className="text-xs font-medium text-[#526058]">{criterion.weight}%</span>
                </div>
                <p className="mt-1 text-xs text-[#526058]">{tUi(criterion.guidance)}</p>
              </div>
            ))}
            <div className="md:col-span-2 text-xs text-[#526058]">
              {tUi("Rate each criterion from 1 to 5. A batch meets the scorecard standard at")}
              {' '}{scorecard.pass_score}%{tUi(" or above, with no criterion below")}
              {' '}{scorecard.minimum_criterion_rating}{tUi(". This is guidance; the leader records accepted and rejected quantities separately.")}
            </div>
          </div>
        )}
      </SurfaceCard>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {user?.role === 'leader' && (
          <SurfaceCard title={tUi("Inspect Production Batch")} subtitle={tUi("Accepted + rejected must not exceed submitted quantity")}>
            {uninspectedAllocs.length === 0 ? (
              <p className="text-sm text-[#526058]">{tUi("All submitted production units have been inspected.")}</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1">{tUi("Batch Pending Inspection")}</label>
                  <select
                    value={activeAlloc?.id || ''}
                    onChange={(e) => handleSelectAlloc(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
                  >
                    {uninspectedAllocs.map((a) => {
                      const avail = a.completed_quantity - (a.accepted_quantity + a.rejected_quantity);
                      return (
                        <option key={a.id} value={a.id}>
                          {a.order_code} · {a.member_name} ({avail} {a.unit} {tUi("uninspected)")}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium mb-1">{tUi("Submitted")}</label>
                    <input
                      type="number"
                      min={1}
                      max={maxInspectable}
                      value={effectiveSubmitted}
                      onChange={(e) => setSubmittedQty(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">{tUi("Accepted")}</label>
                    <input
                      type="number"
                      min={0}
                      max={effectiveSubmitted}
                      value={effectiveAccepted}
                      onChange={(e) => setAcceptedQty(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">{tUi("Rejected")}</label>
                    <input
                      type="number"
                      min={0}
                      max={effectiveSubmitted}
                      value={rejectedQty}
                      onChange={(e) => setRejectedQty(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                    />
                  </div>
                </div>

                {invalidSum && (
                  <AlertBanner tone="error" message="Accepted + Rejected cannot exceed Submitted quantity." />
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">{tUi("Rejection Reason (if any)")}</label>
                  <input
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder={tUi("e.g., Loose seam, uneven printing")}
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{tUi("Inspector Notes")}</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                  />
                </div>

                {scorecard && (
                  <div className="space-y-3 rounded-md border border-[#DCE3DC] p-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold">{tUi("Batch scorecard ratings")}</h3>
                      <span className={`text-sm font-bold ${scorecardMeetsStandard ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                        {scorecardScore === null ? tUi("Rate all criteria") : `${scorecardScore}/100 · ${tUi(scorecardMeetsStandard ? "Meets standard" : "Review / rework")}`}
                      </span>
                    </div>
                    {scorecard.criteria.map((criterion) => {
                      const key: QualityCriterionKey = criterion.key;
                      return (
                        <div key={key}>
                          <label htmlFor={`quality-rating-${key}`} className="block text-xs font-medium mb-1">
                            {tUi(criterion.name)} ({criterion.weight}%)
                          </label>
                          <select
                            id={`quality-rating-${key}`}
                            value={scorecardRatings[key] ?? ''}
                            onChange={(e) => setScorecardRatings((current) => ({
                              ...current,
                              [key]: e.target.value === '' ? null : Number(e.target.value),
                            }))}
                            className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
                          >
                            <option value="">{tUi("Select a rating")}</option>
                            {RATING_LABELS.map((label, index) => (
                              <option key={label} value={index + 1}>{tUi(label)}</option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  disabled={invalidSum || inspectMutation.isPending || effectiveSubmitted <= 0 || !scorecard || !scorecardComplete}
                  onClick={() => inspectMutation.mutate()}
                  className="w-full min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-md flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{inspectMutation.isPending ? tUi("Recording...") : tUi("Submit Quality Result")}</span>
                </button>
              </div>
            )}
          </SurfaceCard>
        )}

        <SurfaceCard className={user?.role === 'leader' ? 'lg:col-span-2' : 'lg:col-span-3'} title={tUi("Quality Inspection History")}>
          {isLoading ? (
            <LoadingRows rows={5} />
          ) : !inspections || inspections.length === 0 ? (
            <EmptyState title={tUi("No quality inspections yet")} description="Inspection outcomes will appear here once batches are checked." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                    <th className="py-2 pr-3">{tUi("Date")}</th>
                    <th className="py-2 px-3">{tUi("Order & Member")}</th>
                    <th className="py-2 px-3 text-right">{tUi("Submitted")}</th>
                    <th className="py-2 px-3 text-right">{tUi("Accepted")}</th>
                    <th className="py-2 px-3 text-right">{tUi("Rejected")}</th>
                    <th className="py-2 px-3">{tUi("Scorecard")}</th>
                    <th className="py-2 pl-3">{tUi("Reason / Notes")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EE]">
                  {inspections.map((q) => (
                    <tr key={q.id}>
                      <td className="py-2.5 pr-3 font-mono-num text-xs whitespace-nowrap">{formatDate(q.inspection_date)}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{q.order_code} · {q.product_name}</div>
                        <div className="text-xs text-[#526058]">{q.member_name}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{q.submitted_quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#15803D] font-semibold">{q.accepted_quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#B91C1C]">{q.rejected_quantity}</td>
                      <td className="py-2.5 px-3 text-xs">
                        {q.scorecard ? (
                          <details>
                            <summary className={`cursor-pointer ${q.scorecard.recommendation === 'meets_standard' ? 'text-[#15803D] font-semibold' : 'text-[#B91C1C] font-semibold'}`}>
                              {q.scorecard.score}/100 · {tUi(q.scorecard.recommendation === 'meets_standard' ? "Meets standard" : "Review / rework")}
                            </summary>
                            <ul className="mt-1 space-y-0.5 text-[#526058]">
                              {scorecard?.criteria.map((criterion) => (
                                <li key={criterion.key}>{tUi(criterion.name)}: {q.scorecard?.ratings[criterion.key]}/5</li>
                              ))}
                            </ul>
                          </details>
                        ) : (
                          <span className="text-[#526058]">{tUi("Not scored")}</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 text-xs text-[#526058]">{q.rejection_reason || q.notes || 'Passed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
