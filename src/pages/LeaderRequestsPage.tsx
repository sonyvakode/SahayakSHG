import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CheckCircle2, ClipboardList, Send, Users } from 'lucide-react';
import { AlertBanner, EmptyState, LoadingRows, PageHeader } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { CustomerOrderRequestItem, LeaderCustomerRequestsResponse, PricingBreakdown } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

export function LeaderRequestsPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [selectedReq, setSelectedReq] = useState<CustomerOrderRequestItem | null>(null);
  const [materialCost, setMaterialCost] = useState(110);
  const [labourCost, setLabourCost] = useState(55);
  const [overheadCost, setOverheadCost] = useState(15);
  const [markupPct, setMarkupPct] = useState(20);
  const [customUnitPrice, setCustomUnitPrice] = useState<string>('');
  const [payoutRate, setPayoutRate] = useState(25);
  const [deliveryDate, setDeliveryDate] = useState('');
  const [advancePct, setAdvancePct] = useState(25);
  const [terms, setTerms] = useState('Quality inspection completed prior to dispatch. 25% advance upon quote acceptance.');
  const [leaderNotes, setLeaderNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pricingPreview, setPricingPreview] = useState<PricingBreakdown | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['leader-customer-requests'],
    queryFn: () => apiRequest<LeaderCustomerRequestsResponse>('/api/leader/customer-requests'),
  });

  const openQuoteModal = async (req: CustomerOrderRequestItem) => {
    setSelectedReq(req);
    setErrorMsg(null);
    const mat = req.product_cost_estimates?.material_cost ?? 95;
    const lab = req.product_cost_estimates?.labour_cost ?? 45;
    const ovh = req.product_cost_estimates?.overhead_cost ?? 15;
    const pay = req.product_cost_estimates?.recommended_payout_rate ?? 25;
    setMaterialCost(mat);
    setLabourCost(lab);
    setOverheadCost(ovh);
    setMarkupPct(20);
    setCustomUnitPrice('');
    setPayoutRate(pay);
    setDeliveryDate(req.preferred_delivery_date);
    setAdvancePct(25);
    setLeaderNotes('');
    try {
      const calc = await apiRequest<PricingBreakdown>('/api/pricing/calculate', {
        method: 'POST',
        body: JSON.stringify({
          material_cost: mat,
          labour_cost: lab,
          overhead_cost: ovh,
          additional_cost: 0,
          quantity: req.quantity,
          markup_percentage: 20,
        }),
      });
      setPricingPreview(calc);
    } catch {
      setPricingPreview(null);
    }
  };

  const recalculatePreview = async () => {
    if (!selectedReq) return;
    try {
      const calc = await apiRequest<PricingBreakdown>('/api/pricing/calculate', {
        method: 'POST',
        body: JSON.stringify({
          material_cost: Number(materialCost),
          labour_cost: Number(labourCost),
          overhead_cost: Number(overheadCost),
          additional_cost: 0,
          quantity: selectedReq.quantity,
          markup_percentage: Number(markupPct),
          custom_selling_price: customUnitPrice ? Number(customUnitPrice) : null,
        }),
      });
      setPricingPreview(calc);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to calculate quotation breakdown.');
    }
  };

  const sendQuoteMutation = useMutation({
    mutationFn: () => {
      if (!selectedReq) throw new Error('No request selected');
      return apiRequest(`/api/leader/customer-requests/${selectedReq.id}/quotation`, {
        method: 'POST',
        body: JSON.stringify({
          material_cost_per_unit: Number(materialCost),
          labour_cost_per_unit: Number(labourCost),
          overhead_cost_per_unit: Number(overheadCost),
          markup_percentage: Number(markupPct),
          custom_unit_price: customUnitPrice ? Number(customUnitPrice) : null,
          payout_rate_per_unit: Number(payoutRate),
          customization_summary: selectedReq.customization_requirements || null,
          estimated_delivery_date: deliveryDate,
          advance_payment_pct: Number(advancePct),
          terms_and_conditions: terms,
          leader_notes: leaderNotes || null,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback((tUi("Formal quotation sent to ") + (selectedReq?.customer_organization || selectedReq?.customer_name) + tUi(".")));
      setSelectedReq(null);
      queryClient.invalidateQueries({ queryKey: ['leader-customer-requests'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to send quotation.'),
  });

  const cap = data?.capacity_overview;
  const requests = data?.items || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Customer Bulk Requests & Quotations")}
        subtitle={tUi("Review incoming buyer requests, verify group production capacity, calculate transparent pricing, and issue formal quotations.")}
        actions={
          <Link
            to="/manage-products"
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg inline-flex items-center"
          >
            {tUi("Manage Catalog Products")}
          </Link>
        }
      />

      {feedback && <AlertBanner tone="success" message={feedback} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {/* Capacity Strip */}
      {cap && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
            <div className="text-xs text-[#526058]">{tUi("Active Artisans")}</div>
            <div className="text-xl font-bold font-mono-num text-[#18221D] mt-1 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#0F5C52]" />
              <span>{cap.active_members}</span>
            </div>
          </div>
          <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
            <div className="text-xs text-[#526058]">{tUi("Total Group Capacity")}</div>
            <div className="text-xl font-bold font-mono-num text-[#18221D] mt-1">{cap.total_capacity} {tUi("units")}</div>
          </div>
          <div className="bg-white border border-[#E2E6E2] rounded-xl p-4">
            <div className="text-xs text-[#526058]">{tUi("Currently Assigned")}</div>
            <div className="text-xl font-bold font-mono-num text-[#526058] mt-1">{cap.active_assigned} {tUi("units")}</div>
          </div>
          <div className="bg-[#EEF7F0] border border-[#CFE6D4] rounded-xl p-4">
            <div className="text-xs text-[#15803D]">{tUi("Available Capacity")}</div>
            <div className="text-xl font-bold font-mono-num text-[#15803D] mt-1">{cap.remaining_capacity} {tUi("units")}</div>
          </div>
        </div>
      )}

      {/* Quotation Builder Panel */}
      {selectedReq && (
        <div className="bg-white border-2 border-[#0F5C52] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFF2EF]">
            <div>
              <div className="text-xs font-mono-num font-semibold text-[#0F5C52]">
                {tUi("Preparing Quotation for")} {selectedReq.request_code}
              </div>
              <h2 className="text-lg font-bold text-[#18221D]">
                {selectedReq.product_name} · {selectedReq.quantity} {selectedReq.unit}
              </h2>
              <div className="text-xs text-[#526058]">
                {tUi("Buyer:")} {selectedReq.customer_organization || selectedReq.customer_name} · {selectedReq.delivery_location}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedReq(null)}
              className="text-xs font-semibold text-[#526058] hover:text-[#18221D]"
            >
              {tUi("Close")}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Material / Unit (₹)")}</span>
              <input
                type="number"
                min={0}
                value={materialCost}
                onChange={(e) => setMaterialCost(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Labour / Unit (₹)")}</span>
              <input
                type="number"
                min={0}
                value={labourCost}
                onChange={(e) => setLabourCost(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Overhead / Unit (₹)")}</span>
              <input
                type="number"
                min={0}
                value={overheadCost}
                onChange={(e) => setOverheadCost(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Markup %")}</span>
              <input
                type="number"
                min={0}
                value={markupPct}
                onChange={(e) => setMarkupPct(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Member Payout / Unit (₹)")}</span>
              <input
                type="number"
                min={0}
                value={payoutRate}
                onChange={(e) => setPayoutRate(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Override Quoted Unit Price (Optional ₹)")}</span>
              <input
                type="number"
                min={1}
                value={customUnitPrice}
                onChange={(e) => setCustomUnitPrice(e.target.value)}
                placeholder={tUi("Leave blank for calculated price")}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Estimated Delivery Date *")}</span>
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Advance Payment %")}</span>
              <input
                type="number"
                min={0}
                max={100}
                value={advancePct}
                onChange={(e) => setAdvancePct(Number(e.target.value))}
                className="w-full min-h-[38px] px-2.5 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Terms & Conditions")}</span>
              <input
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1 text-sm border border-[#DCE3DC] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Note to Customer (Optional)")}</span>
              <input
                value={leaderNotes}
                onChange={(e) => setLeaderNotes(e.target.value)}
                placeholder={tUi("Production schedule or custom packaging confirmation...")}
                className="w-full min-h-[38px] px-3 py-1 text-sm border border-[#DCE3DC] rounded-lg"
              />
            </label>
          </div>

          {pricingPreview && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <span className="text-[#526058]">{tUi("Quoted Unit Price:")}</span>{' '}
                <strong className="font-mono-num text-[#0F5C52]">{formatINR(pricingPreview.selling_price_per_unit)}</strong>
              </div>
              <div>
                <span className="text-[#526058]">{tUi("Total Order Revenue:")}</span>{' '}
                <strong className="font-mono-num text-[#18221D]">{formatINR(pricingPreview.effective_order_revenue)}</strong>
              </div>
              <div>
                <span className="text-[#526058]">{tUi("Expected Group Profit:")}</span>{' '}
                <strong className="font-mono-num text-[#15803D]">
                  {formatINR(pricingPreview.expected_total_profit)} ({pricingPreview.profit_margin_pct}%)
                </strong>
              </div>
              <button
                type="button"
                onClick={() => void recalculatePreview()}
                className="inline-flex items-center gap-1 font-semibold text-[#0F5C52] hover:underline"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>{tUi("Refresh Calculation")}</span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => void recalculatePreview()}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] rounded-lg"
            >
              {tUi("Recalculate Quote")}
            </button>
            <button
              type="button"
              disabled={sendQuoteMutation.isPending || !deliveryDate}
              onClick={() => sendQuoteMutation.mutate()}
              className="min-h-[42px] px-5 py-2 text-xs font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendQuoteMutation.isPending ? tUi("Sending Quotation...") : tUi("Send Formal Quotation to Customer")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Requests List */}
      {isLoading ? (
        <LoadingRows rows={5} />
      ) : requests.length === 0 ? (
        <EmptyState
          title={tUi("No customer order requests yet")}
          description="Requests submitted by customers from your product catalog will appear here for review and quotation."
        />
      ) : (
        <div className="space-y-4">
          {requests.map((req) => (
            <div key={req.id} className="bg-white border border-[#E2E6E2] rounded-2xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EFF2EF]">
                <div>
                  <div className="text-xs font-mono-num font-semibold text-[#0F5C52]">
                    {req.request_code}
                    {req.order_code ? (tUi(" · Confirmed Order ") + (req.order_code)) : ''}
                  </div>
                  <h3 className="text-base font-bold text-[#18221D]">
                    {req.product_name} · {req.quantity} {req.unit}
                  </h3>
                  <div className="text-xs text-[#526058]">
                    {req.customer_organization ? `${req.customer_organization} (${req.customer_name})` : req.customer_name}{' '}
                    · {req.customer_phone} · {req.delivery_location}
                  </div>
                </div>
                <span className="self-start text-xs font-semibold px-3 py-1 rounded-md bg-[#FAF8F4] border border-[#E2E6E2]">
                  {tUi(req.status_label)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[#526058]">
                <div>
                  {tUi("Preferred Delivery:")} <strong className="text-[#18221D] font-mono-num">{formatDate(req.preferred_delivery_date)}</strong>
                </div>
                <div>
                  {tUi("Email:")} <strong className="text-[#18221D]">{req.customer_email}</strong>
                </div>
                {req.active_quotation && (
                  <div>
                    {tUi("Quoted:")} <strong className="text-[#0F5C52] font-mono-num">{formatINR(req.active_quotation.total_price)}</strong>{' '}
                    ({req.active_quotation.quotation_code} · {req.active_quotation.status})
                  </div>
                )}
              </div>

              {req.customization_requirements && (
                <div className="text-xs text-[#526058]">
                  <strong className="text-[#18221D]">{tUi("Customization:")}</strong> {req.customization_requirements}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {req.status !== 'order_confirmed' && req.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => void openQuoteModal(req)}
                    className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{req.active_quotation ? tUi("Revise Quotation") : tUi("Prepare & Send Quotation")}</span>
                  </button>
                )}

                {req.order_id && (
                  <Link
                    to={`/allocations?orderId=${req.order_id}`}
                    className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{tUi("Allocate Work (")}{req.order_code})</span>
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
