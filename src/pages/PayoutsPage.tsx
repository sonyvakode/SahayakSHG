import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, ChevronUp, CreditCard, Square, Volume2, Wallet, X } from 'lucide-react';
import {
  AlertBanner,
  ConfirmDialog,
  EmptyState,
  LoadingRows,
  MemberAvatar,
  StatusLabel,
} from '../components/ui/CommonUI';
import { useLanguage } from '../contexts/LanguageContext';
import { apiRequest } from '../services/api';
import type { PayoutItem } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface OrderPayoutSummary {
  orders: Array<{
    id: number;
    order_code: string;
    product_name: string;
    unit: string;
    payout_rate_per_unit: number;
  }>;
  selected_order: {
    id: number;
    order_code: string;
    product_name: string;
    unit: string;
    quantity: number;
    payout_rate_per_unit: number;
  } | null;
  members: Array<{
    earning_id: number;
    member_id: number;
    member_code: string;
    member_name: string;
    assigned_units: number;
    completed_units: number;
    accepted_units: number;
    rejected_units: number;
    rate_per_unit: number;
    total_earnings: number;
    payment_status: string;
    payout_id: number | null;
    payout_code: string | null;
    payout_status: string;
    payout_reference: string | null;
    paid_at: string | null;
  }>;
  summary: {
    total_accepted_pieces: number;
    total_group_payout: number;
    approval_status: string;
    payment_status: string;
    pending_count: number;
  } | null;
  speech_summary: {
    language: string;
    text: string;
  } | null;
}

export function PayoutsPage() {
  const tUi = useUiText();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialOrderId = searchParams.get('orderId') || '';
  const queryClient = useQueryClient();
  const { language, speakText, stopSpeaking, isSpeaking, t } = useLanguage();

  const [selectedOrderId, setSelectedOrderId] = useState(initialOrderId);
  const [showLedger, setShowLedger] = useState(false);
  const [confirmGroupApprove, setConfirmGroupApprove] = useState(false);
  const [payTarget, setPayTarget] = useState<{ id: number; payout_code: string; amount: number; member_name: string } | null>(null);
  const [payoutRef, setPayoutRef] = useState('');
  const [methodNote, setMethodNote] = useState('Cash / Manual Bank Register Entry');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [ttsFallbackMsg, setTtsFallbackMsg] = useState<string | null>(null);

  const { data: orderSummary, isLoading: loadingSummary } = useQuery({
    queryKey: ['payout-order-summary', selectedOrderId, language],
    queryFn: () => {
      const qs = new URLSearchParams({ lang: language });
      if (selectedOrderId) qs.set('order_id', selectedOrderId);
      return apiRequest<OrderPayoutSummary>(`/api/payouts/order-summary?${qs.toString()}`);
    },
  });

  useEffect(() => {
    if (!selectedOrderId && orderSummary?.selected_order?.id) {
      setSelectedOrderId(String(orderSummary.selected_order.id));
    }
  }, [orderSummary, selectedOrderId]);

  const { data: payouts } = useQuery({
    queryKey: ['payouts', 'all'],
    queryFn: () => apiRequest<PayoutItem[]>('/api/payouts?status=all'),
    enabled: showLedger,
  });

  const approveGroupMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message: string }>('/api/payouts/approve-order', {
        method: 'POST',
        body: JSON.stringify({
          order_id: orderSummary?.selected_order?.id,
          comments: 'Approved via Group Payout Summary',
        }),
      }),
    onSuccess: (res) => {
      setConfirmGroupApprove(false);
      setErrMsg(null);
      setMsg(res.message);
      queryClient.invalidateQueries({ queryKey: ['payout-order-summary'] });
      queryClient.invalidateQueries({ queryKey: ['payouts'] });
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => {
      setConfirmGroupApprove(false);
      setErrMsg(err instanceof Error ? err.message : 'Group payout approval failed');
    },
  });

  const markPaidMutation = useMutation({
    mutationFn: ({ id, payout_reference, payment_method_note }: { id: number; payout_reference: string; payment_method_note: string }) =>
      apiRequest(`/api/payouts/${id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify({ payout_reference, payment_method_note }),
      }),
    onSuccess: () => {
      setPayTarget(null);
      setPayoutRef('');
      setErrMsg(null);
      setMsg(tUi("Manual payment reference recorded."));
      queryClient.invalidateQueries({ queryKey: ['payout-order-summary'] });
      queryClient.invalidateQueries({ queryKey: ['payouts'] });
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : 'Failed to record payment'),
  });

  const handleListenSummary = () => {
    if (!orderSummary?.speech_summary?.text) return;
    setTtsFallbackMsg(null);
    const res = speakText(orderSummary.speech_summary.text, language);
    if (!res.supported || !res.voiceFound) {
      setTtsFallbackMsg(res.message || t('tts.unavailable'));
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-4">
      {/* Top Bar matching Screen 4 */}
      <div className="flex items-center justify-between py-1 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#18221D] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Back")}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-[#18221D]">{tUi("Payout Summary")}</h1>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526058] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {msg && <AlertBanner tone="success" message={msg} />}
      {errMsg && <AlertBanner tone="error" message={errMsg} />}

      {loadingSummary ? (
        <LoadingRows rows={4} />
      ) : orderSummary?.selected_order && orderSummary.summary ? (
        <>
          {/* Order Header + Selector */}
          <div className="space-y-2">
            <select
              id="payout-order-select"
              value={orderSummary.selected_order.id}
              onChange={(e) => {
                stopSpeaking();
                setSelectedOrderId(e.target.value);
              }}
              aria-label={tUi("Select Order")}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#E2E6E2] rounded-xl font-medium"
            >
              {orderSummary.orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_code} · {o.product_name} ({formatINR(o.payout_rate_per_unit)}/{o.unit})
                </option>
              ))}
            </select>

            <div>
              <div className="text-sm font-bold text-[#18221D] font-mono-num">
                {tUi("Order No.")} {orderSummary.selected_order.order_code}
              </div>
              <div className="text-xs text-[#526058]">
                {orderSummary.selected_order.quantity} {orderSummary.selected_order.product_name} ·{' '}
                {formatINR(orderSummary.selected_order.payout_rate_per_unit)} / {orderSummary.selected_order.unit}
              </div>
            </div>
          </div>

          {/* 3-Column Clean Payout Card matching Screen 4 */}
          <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-xs">
            <div className="grid grid-cols-12 px-4 py-2.5 border-b border-[#EFF2EF] text-[11px] font-semibold text-[#526058]">
              <div className="col-span-6">{tUi("Member")}</div>
              <div className="col-span-3 text-center">{tUi("Accepted Pieces")}</div>
              <div className="col-span-3 text-right">{tUi("Earnings (₹)")}</div>
            </div>

            {orderSummary.members.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title={tUi("No member earnings yet")}
                  description="Earnings appear after quality inspection accepts completed pieces."
                />
              </div>
            ) : (
              <div className="divide-y divide-[#EFF2EF]">
                {orderSummary.members.map((m) => (
                  <div key={m.earning_id} className="grid grid-cols-12 items-center px-4 py-3 gap-2">
                    <div className="col-span-6 flex items-center gap-2.5 min-w-0">
                      <MemberAvatar name={m.member_name} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#18221D] truncate">{m.member_name}</div>
                        <div className="text-[11px] text-[#526058]">
                          {m.payout_status === 'paid' || m.payout_status === 'reconciled'
                            ? tUi("Paid")
                            : m.payout_status === 'approved'
                            ? tUi("Approved")
                            : tUi("SHG Member")}
                        </div>
                      </div>
                    </div>
                    <div className="col-span-3 text-center font-mono-num text-sm font-medium text-[#18221D]">
                      {m.accepted_units}
                    </div>
                    <div className="col-span-3 text-right">
                      <div className="font-mono-num text-sm font-bold text-[#18221D]">{formatINR(m.total_earnings)}</div>
                      {m.payout_id && m.payout_status === 'approved' && (
                        <button
                          type="button"
                          onClick={() =>
                            setPayTarget({
                              id: m.payout_id!,
                              payout_code: m.payout_code || '',
                              amount: m.total_earnings,
                              member_name: m.member_name,
                            })
                          }
                          className="text-[11px] font-semibold text-[#0F5C52] underline"
                        >
                          {tUi("Mark Paid")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="px-4 py-3 border-t border-[#E2E6E2] bg-[#FAF8F4] flex items-center justify-between text-sm">
              <span className="font-semibold text-[#18221D]">{tUi("Total Payout")}</span>
              <span className="font-bold font-mono-num text-base text-[#18221D]">
                {formatINR(orderSummary.summary.total_group_payout)}
              </span>
            </div>
          </div>

          {/* Highlighted Total Group Payout Card matching Screen 4 */}
          <div className="bg-white border border-[#E2E6E2] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full bg-[#DDF2E6] text-[#0F5C52] flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </span>
              <div>
                <div className="text-sm font-bold text-[#18221D]">{tUi("Total Group Payout")}</div>
                <div className="text-xs text-[#526058]">
                  <strong className="font-mono-num text-[#0F5C52]">
                    {formatINR(orderSummary.summary.total_group_payout)}
                  </strong>{' '}
                  {orderSummary.summary.pending_count > 0 ? tUi("(awaiting approval)") : tUi("(approved / recorded)")}
                </div>
              </div>
            </div>
            {!isSpeaking ? (
              <button
                type="button"
                onClick={handleListenSummary}
                className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] rounded-lg inline-flex items-center gap-1 shrink-0"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{tUi("Listen")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopSpeaking}
                className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-[#B91C1C] rounded-lg inline-flex items-center gap-1 shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{tUi("Stop")}</span>
              </button>
            )}
          </div>

          {ttsFallbackMsg && <AlertBanner tone="warning" message={ttsFallbackMsg} />}

          {/* Primary Approve Group Payout Button matching Screen 4 */}
          {orderSummary.summary.pending_count > 0 && (
            <button
              type="button"
              disabled={approveGroupMutation.isPending}
              onClick={() => setConfirmGroupApprove(true)}
              className="w-full min-h-[50px] px-5 py-3 text-base font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-xl shadow-sm"
            >
              {tUi("Approve Group Payout")}
            </button>
          )}
        </>
      ) : null}

      {/* Collapsible Full Ledger */}
      <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => setShowLedger((prev) => !prev)}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-[#526058]"
        >
          <span>{tUi("Payout History & Manual Register")}</span>
          {showLedger ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showLedger && (
          <div className="px-4 pb-4 pt-2 border-t border-[#EFF2EF] space-y-2.5">
            {!payouts || payouts.length === 0 ? (
              <div className="text-xs text-[#526058]">{tUi("No payout records yet.")}</div>
            ) : (
              payouts.map((p) => (
                <div key={p.id} className="p-3 bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-[#18221D]">{p.member_name}</div>
                    <div className="text-[#526058] font-mono-num">
                      {p.payout_code} · {p.order_code}
                    </div>
                    {p.payout_reference && (
                      <div className="text-[#15803D] font-mono-num">
                        {tUi("Ref:")} {p.payout_reference} ({formatDate(p.paid_at)})
                      </div>
                    )}
                  </div>
                  <div className="text-right space-y-1">
                    <div className="font-bold font-mono-num text-[#18221D]">{formatINR(p.amount)}</div>
                    <StatusLabel status={p.status} />
                    {p.status === 'approved' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setPayTarget(p)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5C52] underline"
                        >
                          <CreditCard className="w-3 h-3" />
                          <span>{tUi("Record Paid")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmGroupApprove}
        title={tUi("Approve Group Payout")}
        message={
          orderSummary?.selected_order && orderSummary.summary
            ? `Approve all pending payouts for ${orderSummary.selected_order.order_code} (${orderSummary.selected_order.product_name}) totaling ${formatINR(orderSummary.summary.total_group_payout)}?`
            : ''
        }
        confirmLabel="Approve Group Payout"
        busy={approveGroupMutation.isPending}
        onConfirm={() => approveGroupMutation.mutate()}
        onCancel={() => setConfirmGroupApprove(false)}
      />

      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-[#E2E6E2] rounded-2xl max-w-md w-full p-5 shadow-lg space-y-4">
            <h3 className="text-base font-bold">{tUi("Record Manual Payment (")}{payTarget.payout_code})</h3>
            <p className="text-xs text-[#526058]">
              {tUi("Amount:")} <strong className="font-mono-num">{formatINR(payTarget.amount)}</strong> {tUi("to")} {payTarget.member_name}.
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">{tUi("Receipt / Reference Number *")}</label>
              <input
                value={payoutRef}
                onChange={(e) => setPayoutRef(e.target.value)}
                placeholder={tUi("e.g., VOUCHER-2026-041")}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tUi("Disbursement Note")}</label>
              <input
                value={methodNote}
                onChange={(e) => setMethodNote(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="min-h-[42px] px-4 py-2 text-sm bg-[#E8F3F1] rounded-xl"
              >
                {tUi("Cancel")}
              </button>
              <button
                type="button"
                disabled={payoutRef.trim().length < 2 || markPaidMutation.isPending}
                onClick={() =>
                  markPaidMutation.mutate({
                    id: payTarget.id,
                    payout_reference: payoutRef.trim(),
                    payment_method_note: methodNote,
                  })
                }
                className="min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] rounded-xl disabled:opacity-50"
              >
                {tUi("Save Record")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
