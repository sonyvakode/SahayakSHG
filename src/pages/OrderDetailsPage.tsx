import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  AlertBanner,
  ConfirmDialog,
  LoadingRows,
  MemberAvatar,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { OrderItem, RiskPredictionResult } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface OrderDetailResponse extends OrderItem {
  allocations: Array<{
    id: number;
    member_id: number;
    member_code: string;
    member_name: string;
    recommended_quantity: number;
    assigned_quantity: number;
    completed_quantity: number;
    accepted_quantity: number;
    rejected_quantity: number;
    status: string;
    score: number;
    reasoning: string | null;
    capacity_override: boolean;
  }>;
  monitoring: {
    days_remaining: number;
    planned_units: number;
    planned_progress_pct: number;
    completed_units: number;
    actual_progress_pct: number;
    accepted_units: number;
    pending_units: number;
    alerts: Array<{ severity: string; type: string; message: string }>;
  };
  risk_prediction: RiskPredictionResult;
}

export function OrderDetailsPage() {
  const tUi = useUiText();
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [showInspectPanel, setShowInspectPanel] = useState(false);

  const [qiMemberId, setQiMemberId] = useState<number | ''>('');
  const [submittedQty, setSubmittedQty] = useState(0);
  const [acceptedQty, setAcceptedQty] = useState(0);
  const [rejectedQty, setRejectedQty] = useState(0);
  const [rejectionReason, setRejectionReason] = useState('');
  const [qiMsg, setQiMsg] = useState<string | null>(null);
  const [qiErr, setQiErr] = useState<string | null>(null);

  const [showDispatchPanel, setShowDispatchPanel] = useState(false);
  const [dispatchStatus, setDispatchStatus] = useState<'ready_for_dispatch' | 'dispatched' | 'delivered' | 'completed'>('ready_for_dispatch');
  const [dispatchCarrier, setDispatchCarrier] = useState('');
  const [dispatchTrackingRef, setDispatchTrackingRef] = useState('');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);
  const [dispatchErr, setDispatchErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['order', id],
    queryFn: () => apiRequest<OrderDetailResponse>(`/api/orders/${id}`),
  });

  useEffect(() => {
    if (!qiMemberId && data?.allocations?.length) {
      setQiMemberId(data.allocations[0].member_id);
    }
    if (data) {
      if (
        data.customer_status === 'ready_for_dispatch' ||
        data.customer_status === 'dispatched' ||
        data.customer_status === 'delivered' ||
        data.customer_status === 'completed'
      ) {
        setDispatchStatus(data.customer_status);
      }
      setDispatchCarrier(data.dispatch_carrier || '');
      setDispatchTrackingRef(data.dispatch_tracking_ref || '');
      setDispatchNotes(data.dispatch_notes || '');
    }
  }, [data, qiMemberId]);

  const approveMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/orders/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ comments: 'Approved by Group Leader' }),
      }),
    onSuccess: () => {
      setConfirmApprove(false);
      queryClient.invalidateQueries({ queryKey: ['order', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
  });

  const qiMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/quality', {
        method: 'POST',
        body: JSON.stringify({
          order_id: Number(id),
          member_id: Number(qiMemberId),
          submitted_quantity: Number(submittedQty),
          accepted_quantity: Number(acceptedQty),
          rejected_quantity: Number(rejectedQty),
          rejection_reason: rejectionReason || null,
        }),
      }),
    onSuccess: () => {
      setQiErr(null);
      setQiMsg(tUi("Quality inspection saved and member earnings updated."));
      setSubmittedQty(0);
      setAcceptedQty(0);
      setRejectedQty(0);
      setRejectionReason('');
      queryClient.invalidateQueries({ queryKey: ['order', id] });
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setQiErr(err instanceof Error ? err.message : 'Failed to save inspection'),
  });

  const dispatchMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/orders/${id}/dispatch`, {
        method: 'POST',
        body: JSON.stringify({
          customer_status: dispatchStatus,
          dispatch_carrier: dispatchCarrier || null,
          dispatch_tracking_ref: dispatchTrackingRef || null,
          dispatch_notes: dispatchNotes || null,
        }),
      }),
    onSuccess: () => {
      setDispatchErr(null);
      setDispatchMsg(tUi("Dispatch and customer tracking status updated."));
      queryClient.invalidateQueries({ queryKey: ['order', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      queryClient.invalidateQueries({ queryKey: ['customer-order-detail'] });
    },
    onError: (err) => setDispatchErr(err instanceof Error ? err.message : 'Failed to update dispatch status'),
  });

  if (isLoading) return <LoadingRows rows={6} />;
  if (error || !data) {
    return <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Order not found'} />;
  }

  const pendingProd = data.pending_production_quantity ?? Math.max(data.quantity - data.completed_quantity, 0);
  const completionPct = Math.min(Math.round((data.completed_quantity / Math.max(data.quantity, 1)) * 100), 100);
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (completionPct / 100) * circumference;

  return (
    <div className="max-w-md mx-auto space-y-4">
      {/* Top Bar matching Screen 3 */}
      <div className="flex items-center justify-between py-1 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#18221D] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Back")}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-[#18221D]">{tUi("Order Progress & Quality")}</h1>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526058] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Order Header matching Screen 3 */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-bold text-[#18221D] font-mono-num">{tUi("Order No.")} {data.order_code}</div>
          <div className="text-xs text-[#526058]">
            {data.quantity} {data.product_name} · {formatINR(data.payout_rate_per_unit)} / {data.unit}
          </div>
        </div>
        {user?.role === 'leader' && (
          <Link
            to={`/payouts?orderId=${data.id}`}
            className="text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] px-3 py-1.5 rounded-lg"
          >
            {tUi("Payouts →")}
          </Link>
        )}
      </div>

      {/* Centered Circular Progress Ring matching Screen 3 */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="relative w-44 h-44 flex items-center justify-center">
          <svg className="w-44 h-44 -rotate-90" viewBox="0 0 148 148" aria-label={(tUi("Completed ") + (data.completed_quantity) + tUi(" of ") + (data.quantity))}>
            <circle cx="74" cy="74" r={radius} fill="none" stroke="#E5E7EB" strokeWidth="10" />
            <circle
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke="#0F5C52"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-3xl font-bold font-mono-num text-[#18221D] leading-none">
              {data.completed_quantity}
            </span>
            <span className="text-xs font-medium text-[#526058] mt-1">{tUi("Completed")}</span>
            <span className="text-xs font-semibold font-mono-num text-[#C2410C] mt-0.5">
              {pendingProd} {tUi("Pending")}
            </span>
            <span className="text-[11px] text-[#526058] mt-1 font-mono-num">{data.quantity} {tUi("Total")}</span>
          </div>
        </div>
      </div>

      {/* Quality Inspection Header + Accepted / Needs Fix Pills matching Screen 3 */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <h2 className="text-sm font-bold text-[#18221D]">{tUi("Quality Inspection")}</h2>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#DDF2E6] text-[#15803D]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{data.accepted_quantity} {tUi("Accepted")}</span>
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#FCEBD9] text-[#C2410C]">
            <XCircle className="w-3.5 h-3.5" />
            <span>{data.rejected_quantity} {tUi("Needs Fix")}</span>
          </span>
        </div>
      </div>

      {/* Member Progress Rows matching Screen 3 */}
      <div className="space-y-2.5">
        {data.allocations.map((a) => {
          const pct = Math.min(Math.round((a.completed_quantity / Math.max(a.assigned_quantity, 1)) * 100), 100);
          const hasRework = a.rejected_quantity > 0;
          return (
            <div key={a.id} className="bg-white border border-[#E2E6E2] rounded-2xl p-3.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MemberAvatar name={a.member_name} size="sm" />
                  <span className="font-bold text-sm text-[#18221D] truncate">{a.member_name}</span>
                </div>
                <div className="text-xs font-semibold shrink-0">
                  {hasRework ? (
                    <span className="text-[#C2410C]">
                      ● {a.rejected_quantity} {tUi("Needs Fix")}
                    </span>
                  ) : a.accepted_quantity > 0 ? (
                    <span className="text-[#15803D] font-mono-num">
                      {a.accepted_quantity}/{a.assigned_quantity} {tUi("Accepted")}
                    </span>
                  ) : (
                    <span className="text-[#0F5C52] font-mono-num">
                      {a.completed_quantity}/{a.assigned_quantity} {tUi("Done")}
                    </span>
                  )}
                </div>
              </div>
              <div className="h-2 bg-[#E8ECE8] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${hasRework ? 'bg-[#E58E26]' : 'bg-[#15803D]'}`}
                  style={{ width: `${Math.max(pct, a.completed_quantity > 0 ? 12 : 0)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Deadline Alert Card matching Screen 3 */}
      <div className="p-4 rounded-2xl bg-[#FCEBD9] border border-[#FED7AA] flex items-center gap-3">
        <span className="w-9 h-9 rounded-full bg-white/80 flex items-center justify-center text-[#C2410C] shrink-0">
          <AlertTriangle className="w-5 h-5" />
        </span>
        <div>
          <div className="text-sm font-bold text-[#9A3412]">
            {data.days_remaining >= 0 ? ((data.days_remaining) + tUi(" days left")) : ((Math.abs(data.days_remaining)) + tUi(" days overdue"))}
          </div>
          <div className="text-xs text-[#9A3412]/90">
            {data.monitoring.alerts[0]?.message || `Order deadline (${formatDate(data.delivery_deadline)}) is approaching`}
          </div>
        </div>
      </div>

      {/* Leader Inspection Action (Clean Collapsible Panel) */}
      {user?.role === 'leader' && (
        <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => setShowInspectPanel((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-bold text-[#0F5C52]"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              <span>{tUi("Record Quality Inspection")}</span>
            </span>
            {showInspectPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showInspectPanel && (
            <div className="px-4 pb-4 pt-2 border-t border-[#EFF2EF] space-y-3 text-xs">
              {qiMsg && <AlertBanner tone="success" message={qiMsg} />}
              {qiErr && <AlertBanner tone="error" message={qiErr} />}

              <div>
                <label className="block font-medium mb-1">{tUi("Member")}</label>
                <select
                  value={qiMemberId}
                  onChange={(e) => setQiMemberId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#E2E6E2] rounded-lg"
                >
                  {data.allocations.map((a) => (
                    <option key={a.member_id} value={a.member_id}>
                      {a.member_name} {tUi("(Produced:")} {a.completed_quantity})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">{tUi("Submitted")}</label>
                  <input
                    type="number"
                    min={0}
                    value={submittedQty}
                    onChange={(e) => setSubmittedQty(Number(e.target.value))}
                    className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#E2E6E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{tUi("Accepted")}</label>
                  <input
                    type="number"
                    min={0}
                    value={acceptedQty}
                    onChange={(e) => setAcceptedQty(Number(e.target.value))}
                    className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#E2E6E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{tUi("Needs Fix")}</label>
                  <input
                    type="number"
                    min={0}
                    value={rejectedQty}
                    onChange={(e) => setRejectedQty(Number(e.target.value))}
                    className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#E2E6E2] rounded-lg"
                  />
                </div>
              </div>

              <input
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder={tUi("Rework reason (optional)")}
                className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-[#E2E6E2] rounded-lg"
              />

              <button
                type="button"
                disabled={qiMutation.isPending || !qiMemberId || submittedQty <= 0 || acceptedQty + rejectedQty > submittedQty}
                onClick={() => qiMutation.mutate()}
                className="w-full min-h-[42px] px-4 py-2 text-sm font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-xl"
              >
                {qiMutation.isPending ? tUi("Saving...") : tUi("Save Inspection")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Leader Dispatch & Delivery Status (Collapsible Panel) */}
      {user?.role === 'leader' && (
        <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => setShowDispatchPanel((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-sm font-bold text-[#0F5C52]"
          >
            <span className="flex items-center gap-2">
              <Truck className="w-4 h-4" />
              <span>{tUi("Dispatch & Delivery Status")}</span>
            </span>
            {showDispatchPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showDispatchPanel && (
            <div className="px-4 pb-4 pt-2 border-t border-[#EFF2EF] space-y-3 text-xs">
              {dispatchMsg && <AlertBanner tone="success" message={dispatchMsg} />}
              {dispatchErr && <AlertBanner tone="error" message={dispatchErr} />}

              {data.delivery_location && (
                <div className="p-2.5 rounded-lg bg-[#FAF8F4] border border-[#E2E6E2] text-[#526058]">
                  {tUi("Delivery Location:")} <strong className="text-[#18221D]">{data.delivery_location}</strong>
                </div>
              )}

              <div>
                <label className="block font-medium mb-1">{tUi("Customer Order Stage")}</label>
                <select
                  value={dispatchStatus}
                  onChange={(e) =>
                    setDispatchStatus(
                      e.target.value as 'ready_for_dispatch' | 'dispatched' | 'delivered' | 'completed'
                    )
                  }
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#E2E6E2] rounded-lg"
                >
                  <option value="ready_for_dispatch">{tUi("Ready for Dispatch")}</option>
                  <option value="dispatched">{tUi("Dispatched")}</option>
                  <option value="delivered">{tUi("Delivered")}</option>
                  <option value="completed">{tUi("Completed")}</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">{tUi("Carrier / Transport")}</label>
                  <input
                    value={dispatchCarrier}
                    onChange={(e) => setDispatchCarrier(e.target.value)}
                    placeholder={tUi("e.g., India Post / Local Van")}
                    className="w-full min-h-[38px] px-2.5 py-1 text-sm border border-[#E2E6E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{tUi("Tracking Reference")}</label>
                  <input
                    value={dispatchTrackingRef}
                    onChange={(e) => setDispatchTrackingRef(e.target.value)}
                    placeholder={tUi("e.g., TRK-90211")}
                    className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#E2E6E2] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">{tUi("Dispatch Notes")}</label>
                <input
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                  placeholder={tUi("Packing boxes, invoice ref, or handover details")}
                  className="w-full min-h-[38px] px-3 py-1.5 text-sm border border-[#E2E6E2] rounded-lg"
                />
              </div>

              <button
                type="button"
                disabled={dispatchMutation.isPending}
                onClick={() => dispatchMutation.mutate()}
                className="w-full min-h-[42px] px-4 py-2 text-sm font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-xl"
              >
                {dispatchMutation.isPending ? tUi("Updating...") : tUi("Update Dispatch Status")}
              </button>
            </div>
          )}
        </div>
      )}

      {(data.status === 'draft' || data.status === 'awaiting_confirmation') && user?.role === 'leader' && (
        <button
          type="button"
          onClick={() => setConfirmApprove(true)}
          className="w-full min-h-[48px] px-5 py-2.5 text-sm font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-xl"
        >
          {tUi("Approve Order")}
        </button>
      )}

      <ConfirmDialog
        open={confirmApprove}
        title={tUi("Approve Bulk Order")}
        message={`Confirm approval for ${data.order_code} (${data.quantity} ${data.unit} of ${data.product_name})?`}
        confirmLabel="Approve Order"
        busy={approveMutation.isPending}
        onConfirm={() => approveMutation.mutate()}
        onCancel={() => setConfirmApprove(false)}
      />
    </div>
  );
}
