import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  MapPin,
  PackageCheck,
  ShoppingBag,
  Truck,
  XCircle,
} from 'lucide-react';
import { AlertBanner, EmptyState, LoadingRows } from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { CustomerOrderRequestItem, CustomerOrderTrackingItem } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

export function CustomerPortalPage() {
  const tUi = useUiText();
  const { orderId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'orders' | 'requests'>('orders');
  const [responseNote, setResponseNote] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: requests, isLoading: loadingReqs } = useQuery({
    queryKey: ['customer-requests'],
    queryFn: () => apiRequest<CustomerOrderRequestItem[]>('/api/customer/requests'),
  });

  const { data: orders, isLoading: loadingOrders } = useQuery({
    queryKey: ['customer-orders'],
    queryFn: () => apiRequest<CustomerOrderTrackingItem[]>('/api/customer/orders'),
  });

  const { data: focusedOrder, isLoading: loadingFocused } = useQuery({
    queryKey: ['customer-order-detail', orderId],
    queryFn: () => apiRequest<CustomerOrderTrackingItem>(`/api/customer/orders/${orderId}`),
    enabled: Boolean(orderId),
  });

  const respondMutation = useMutation({
    mutationFn: ({ quotationId, decision }: { quotationId: number; decision: 'accept' | 'decline' }) =>
      apiRequest<{ message: string; order?: CustomerOrderTrackingItem }>(
        `/api/customer/quotations/${quotationId}/respond`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, note: responseNote.trim() || null }),
        },
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedbackMsg(res.message);
      setResponseNote('');
      queryClient.invalidateQueries({ queryKey: ['customer-requests'] });
      queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
      if (res.order) {
        setActiveTab('orders');
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit quotation response.');
    },
  });

  if (orderId) {
    if (loadingFocused) return <LoadingRows rows={5} />;
    if (!focusedOrder) {
      return (
        <div className="space-y-4">
          <Link to="/customer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C52]">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{tUi("Back to My Orders")}</span>
          </Link>
          <AlertBanner tone="error" message="Order not found or inaccessible." />
        </div>
      );
    }

    return (
      <div className="space-y-5 max-w-4xl">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/customer')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C52] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{tUi("Back to My Requests & Orders")}</span>
          </button>
          <span className="text-xs font-semibold px-3 py-1 rounded-lg bg-[#E8F3F1] text-[#0F5C52] border border-[#CFE6D4]">
            {tUi(focusedOrder.customer_status_label)}
          </span>
        </div>

        <div className="bg-white border border-[#E2E6E2] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFF2EF]">
            <div>
              <div className="text-xs font-mono-num font-semibold text-[#0F5C52]">
                {focusedOrder.order_code}
                {focusedOrder.quotation_code ? ` · ${focusedOrder.quotation_code}` : ''}
              </div>
              <h1 className="text-2xl font-bold text-[#18221D] font-display mt-0.5">
                {focusedOrder.product_name}
              </h1>
              <div className="text-xs text-[#526058] mt-1 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#0F5C52]" />
                  <span>{focusedOrder.delivery_location}</span>
                </span>
                <span>{tUi("Target Delivery:")} {formatDate(focusedOrder.delivery_deadline)}</span>
              </div>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-xs text-[#526058]">{tUi("Agreed Order Total")}</div>
              <div className="text-2xl font-bold font-mono-num text-[#0F5C52]">
                {formatINR(focusedOrder.total_amount)}
              </div>
              <div className="text-xs text-[#526058] font-mono-num">
                {focusedOrder.quantity} {focusedOrder.unit} × {formatINR(focusedOrder.unit_price)}
              </div>
            </div>
          </div>

          {/* Aggregate Completion */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#18221D]">{tUi("Overall Production & Fulfillment Progress")}</span>
              <span className="font-mono-num text-[#0F5C52]">{focusedOrder.completion_pct}%</span>
            </div>
            <div className="h-2.5 bg-[#EFECE4] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F5C52] rounded-full transition-all"
                style={{ width: `${focusedOrder.completion_pct}%` }}
              />
            </div>
          </div>

          {/* 8-Stage Customer Milestone Timeline */}
          <div className="space-y-3 pt-2">
            <h2 className="text-sm font-bold text-[#18221D]">{tUi("Live Order Timeline")}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {focusedOrder.timeline_steps.map((step) => (
                <div
                  key={step.key}
                  className={`p-3 rounded-xl border text-xs ${
                    step.current
                      ? 'bg-[#E8F3F1] border-[#0F5C52] text-[#0F5C52] font-bold'
                      : step.completed
                      ? 'bg-[#EEF7F0] border-[#CFE6D4] text-[#15803D] font-semibold'
                      : 'bg-[#FAF8F4] border-[#E2E6E2] text-[#526058]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${step.completed ? 'opacity-100' : 'opacity-30'}`}
                    />
                    <span className="truncate">{tUi(step.label)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dispatch & Delivery Tracking Details */}
          {(focusedOrder.dispatch_carrier ||
            focusedOrder.dispatch_tracking_ref ||
            focusedOrder.dispatched_at ||
            focusedOrder.delivered_at ||
            focusedOrder.dispatch_notes) && (
            <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#18221D]">
                <Truck className="w-4 h-4 text-[#0F5C52]" />
                <span>{tUi("Dispatch & Delivery Tracking")}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[#526058]">{tUi("Carrier / Logistics:")}</span>
                  <div className="font-semibold text-[#18221D] mt-0.5">
                    {focusedOrder.dispatch_carrier || 'SHG Direct Dispatch'}
                  </div>
                </div>
                <div>
                  <span className="text-[#526058]">{tUi("Tracking Reference:")}</span>
                  <div className="font-semibold font-mono-num text-[#0F5C52] mt-0.5">
                    {focusedOrder.dispatch_tracking_ref || 'Pending dispatch'}
                  </div>
                </div>
                <div>
                  <span className="text-[#526058]">{tUi("Delivery Milestone:")}</span>
                  <div className="font-semibold text-[#18221D] mt-0.5">
                    {focusedOrder.delivered_at
                      ? (tUi("Delivered on ") + (formatDate(focusedOrder.delivered_at)))
                      : focusedOrder.dispatched_at
                      ? (tUi("Dispatched on ") + (formatDate(focusedOrder.dispatched_at)))
                      : tUi(focusedOrder.customer_status_label)}
                  </div>
                </div>
              </div>
              {focusedOrder.dispatch_notes && (
                <p className="text-xs text-[#526058] pt-1 border-t border-[#E2E6E2]">
                  {focusedOrder.dispatch_notes}
                </p>
              )}
            </div>
          )}

          {focusedOrder.customization_summary && (
            <div className="text-xs text-[#526058] pt-2 border-t border-[#EFF2EF]">
              <strong className="text-[#18221D]">{tUi("Agreed Specifications:")}</strong> {focusedOrder.customization_summary}
            </div>
          )}
        </div>
      </div>
    );
  }

  const reqList = requests || [];
  const orderList = orders || [];
  const pendingQuotesCount = reqList.filter((r) => r.active_quotation?.status === 'sent').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#E2E6E2]">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">
            {user?.organization_name || 'Buyer Account'}
          </div>
          <h1 className="text-2xl font-bold text-[#18221D] font-display mt-0.5">
            {tUi("Welcome,")} {user?.full_name}
          </h1>
          <p className="text-sm text-[#526058] mt-1">
            {tUi("Review formal SHG quotations, confirm bulk orders, and track production and dispatch progress.")}
          </p>
        </div>

        <Link
          to="/catalog"
          className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5 shrink-0"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>{tUi("Browse Product Catalog")}</span>
        </Link>
      </div>

      {feedbackMsg && <AlertBanner tone="success" message={feedbackMsg} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
          <div className="text-xs text-[#526058]">{tUi("Confirmed Orders")}</div>
          <div className="text-2xl font-bold font-mono-num text-[#0F5C52] mt-1">{orderList.length}</div>
        </div>
        <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
          <div className="text-xs text-[#526058]">{tUi("Submitted Requests")}</div>
          <div className="text-2xl font-bold font-mono-num text-[#18221D] mt-1">{reqList.length}</div>
        </div>
        <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
          <div className="text-xs text-[#526058]">{tUi("Quotations Awaiting Confirmation")}</div>
          <div className="text-2xl font-bold font-mono-num text-[#C2410C] mt-1">{pendingQuotesCount}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === 'orders'
              ? 'border-[#0F5C52] text-[#0F5C52]'
              : 'border-transparent text-[#526058] hover:text-[#18221D]'
          }`}
        >
          {tUi("Confirmed Orders (")}{orderList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === 'requests'
              ? 'border-[#0F5C52] text-[#0F5C52]'
              : 'border-transparent text-[#526058] hover:text-[#18221D]'
          }`}
        >
          {tUi("Order Requests & Quotations (")}{reqList.length})
        </button>
      </div>

      {activeTab === 'orders' ? (
        loadingOrders ? (
          <LoadingRows rows={4} />
        ) : orderList.length === 0 ? (
          <EmptyState
            title={tUi("No confirmed orders yet")}
            description="Once you accept a quotation from the SHG Group Leader, your confirmed order and live tracking milestones will appear here."
            action={
              <Link
                to="/catalog"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] rounded-lg"
              >
                {tUi("Browse Products")}
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {orderList.map((ord) => (
              <div
                key={ord.id}
                className="bg-white border border-[#E2E6E2] rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono-num font-semibold text-[#0F5C52]">
                        {ord.order_code}
                      </div>
                      <h3 className="text-base font-bold text-[#18221D] mt-0.5">{ord.product_name}</h3>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-[#E8F3F1] text-[#0F5C52] border border-[#CFE6D4]">
                      {tUi(ord.customer_status_label)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-[#526058]">{tUi("Quantity")}</span>
                      <div className="font-semibold font-mono-num text-[#18221D]">
                        {ord.quantity} {ord.unit}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#526058]">{tUi("Order Total")}</span>
                      <div className="font-semibold font-mono-num text-[#0F5C52]">
                        {formatINR(ord.total_amount)}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#526058]">{tUi("Target Date")}</span>
                      <div className="font-semibold font-mono-num text-[#18221D]">
                        {formatDate(ord.delivery_deadline)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#526058]">{tUi("Fulfillment Progress")}</span>
                      <span className="font-mono-num font-semibold text-[#0F5C52]">{ord.completion_pct}%</span>
                    </div>
                    <div className="h-2 bg-[#EFECE4] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0F5C52] rounded-full"
                        style={{ width: `${ord.completion_pct}%` }}
                      />
                    </div>
                  </div>

                  {ord.dispatch_tracking_ref && (
                    <div className="text-xs text-[#526058] bg-[#FAF8F4] px-3 py-2 rounded-lg border border-[#E2E6E2] flex items-center gap-2">
                      <Truck className="w-3.5 h-3.5 text-[#0F5C52]" />
                      <span>
                        {ord.dispatch_carrier || 'Carrier'} {tUi("· Ref:")}{' '}
                        <strong className="font-mono-num text-[#18221D]">{ord.dispatch_tracking_ref}</strong>
                      </span>
                    </div>
                  )}
                </div>

                <Link
                  to={`/customer/orders/${ord.id}`}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-center text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg"
                >
                  {tUi("View Full Order Timeline")}
                </Link>
              </div>
            ))}
          </div>
        )
      ) : loadingReqs ? (
        <LoadingRows rows={4} />
      ) : reqList.length === 0 ? (
        <EmptyState
          title={tUi("No bulk order requests yet")}
          description="Select any handcrafted product from our catalog and submit a bulk order request to receive a formal quotation."
          action={
            <Link to="/catalog" className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] rounded-lg">
              {tUi("Browse Product Catalog")}
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {reqList.map((req) => {
            const quote = req.active_quotation;
            return (
              <div key={req.id} className="bg-white border border-[#E2E6E2] rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EFF2EF]">
                  <div>
                    <div className="text-xs font-mono-num font-semibold text-[#0F5C52]">
                      {req.request_code}
                      {req.order_code ? ` → ${req.order_code}` : ''}
                    </div>
                    <h3 className="text-base font-bold text-[#18221D]">
                      {req.product_name} · {req.quantity} {req.unit}
                    </h3>
                    <div className="text-xs text-[#526058] mt-0.5">
                      {tUi("Delivery to")} {req.delivery_location} {tUi("· Preferred by")} {formatDate(req.preferred_delivery_date)}
                    </div>
                  </div>
                  <span className="self-start text-xs font-semibold px-3 py-1 rounded-md bg-[#FAF8F4] border border-[#E2E6E2] text-[#18221D]">
                    {tUi(req.status_label)}
                  </span>
                </div>

                {req.customization_requirements && (
                  <div className="text-xs text-[#526058]">
                    <strong className="text-[#18221D]">{tUi("Requested Specs:")}</strong> {req.customization_requirements}
                  </div>
                )}

                {quote ? (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#DCE3DC] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#18221D]">
                        <ClipboardCheck className="w-4 h-4 text-[#0F5C52]" />
                        <span>{tUi("Formal Quotation")} {quote.quotation_code}</span>
                      </div>
                      <span className="text-xs font-semibold uppercase text-[#0F5C52]">
                        {quote.status === 'sent' ? tUi("Awaiting Your Response") : quote.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-[#526058]">{tUi("Unit Price")}</span>
                        <div className="font-bold font-mono-num text-[#18221D] mt-0.5">
                          {formatINR(quote.unit_price)} / {quote.unit}
                        </div>
                      </div>
                      <div>
                        <span className="text-[#526058]">{tUi("Total Quote Value")}</span>
                        <div className="font-bold font-mono-num text-[#0F5C52] mt-0.5">
                          {formatINR(quote.total_price)}
                        </div>
                      </div>
                      <div>
                        <span className="text-[#526058]">{tUi("Estimated Delivery")}</span>
                        <div className="font-bold font-mono-num text-[#18221D] mt-0.5">
                          {formatDate(quote.estimated_delivery_date)}
                        </div>
                      </div>
                      <div>
                        <span className="text-[#526058]">{tUi("Advance Term")}</span>
                        <div className="font-bold font-mono-num text-[#18221D] mt-0.5">
                          {quote.advance_payment_pct > 0
                            ? `${quote.advance_payment_pct}% (${formatINR(quote.advance_amount)})`
                            : tUi("Pay on dispatch")}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-[#526058]">
                      <strong className="text-[#18221D]">{tUi("Terms:")}</strong> {quote.terms_and_conditions}
                    </div>
                    {quote.leader_notes && (
                      <div className="text-xs text-[#526058]">
                        <strong className="text-[#18221D]">{tUi("SHG Group Note:")}</strong> {quote.leader_notes}
                      </div>
                    )}

                    {quote.status === 'sent' && (
                      <div className="pt-2 border-t border-[#E2E6E2] space-y-2.5">
                        <input
                          type="text"
                          value={responseNote}
                          onChange={(e) => setResponseNote(e.target.value)}
                          placeholder={tUi("Optional confirmation note or delivery instruction...")}
                          className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-[#DCE3DC] rounded-lg"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={respondMutation.isPending}
                            onClick={() => respondMutation.mutate({ quotationId: quote.id, decision: 'accept' })}
                            className="min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{tUi("Accept Quotation & Confirm Order")}</span>
                          </button>
                          <button
                            type="button"
                            disabled={respondMutation.isPending}
                            onClick={() => respondMutation.mutate({ quotationId: quote.id, decision: 'decline' })}
                            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#B91C1C] bg-white border border-[#FECACA] hover:bg-[#FEF2F2] rounded-lg inline-flex items-center gap-1.5"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>{tUi("Decline")}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-[#526058] bg-[#FAF8F4] px-3 py-2.5 rounded-lg border border-[#E2E6E2]">
                    {tUi("Awaiting formal quotation from the SHG Group Leader.")}
                  </div>
                )}

                {req.order_id && (
                  <Link
                    to={`/customer/orders/${req.order_id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C52] hover:underline"
                  >
                    <PackageCheck className="w-4 h-4" />
                    <span>{tUi("Track Confirmed Order (")}{req.order_code})</span>
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
