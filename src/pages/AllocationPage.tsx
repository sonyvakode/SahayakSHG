import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Package, RefreshCw, Save, X } from 'lucide-react';
import {
  AlertBanner,
  ConfirmDialog,
  LoadingRows,
  MemberAvatar,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { AllocationItem, AllocationRecommendation, OrderItem } from '../types';
import { formatDate } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface EditableAllocationRow extends AllocationRecommendation {
  assigned_quantity: number;
  capacity_override: boolean;
  override_reason: string;
}

export function AllocationPage() {
  const tUi = useUiText();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const initialOrderId = searchParams.get('orderId') || '';

  const [selectedOrderId, setSelectedOrderId] = useState(initialOrderId);
  const [rows, setRows] = useState<EditableAllocationRow[]>([]);
  const [editMode, setEditMode] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);

  const { data: ordersData, isLoading: loadingOrders } = useQuery({
    queryKey: ['orders-for-alloc'],
    queryFn: () => apiRequest<{ items: OrderItem[] }>('/api/orders?page_size=50'),
  });

  const activeOrder = ordersData?.items.find((o) => String(o.id) === selectedOrderId) || ordersData?.items[0];
  const effectiveOrderId = activeOrder?.id;

  useEffect(() => {
    if (!selectedOrderId && ordersData?.items?.length) {
      setSelectedOrderId(String(ordersData.items[0].id));
    }
  }, [ordersData, selectedOrderId]);

  const { data: existingAllocs } = useQuery({
    queryKey: ['allocations', effectiveOrderId],
    queryFn: () => apiRequest<AllocationItem[]>(`/api/allocations?order_id=${effectiveOrderId}`),
    enabled: Boolean(effectiveOrderId),
  });

  const recommendMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ recommendations: AllocationRecommendation[] }>('/api/allocations/recommend', {
        method: 'POST',
        body: JSON.stringify({ order_id: effectiveOrderId }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setStatusMsg(tUi("Suggested allocation generated. Review or edit quantities before approving."));
      setRows(
        res.recommendations.map((r) => ({
          ...r,
          assigned_quantity: r.recommended_quantity,
          capacity_override: false,
          override_reason: '',
        })),
      );
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to generate recommendations'),
  });

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/allocations/save-draft', {
        method: 'POST',
        body: JSON.stringify({
          order_id: effectiveOrderId,
          items: rows.map((r) => ({
            member_id: r.member_id,
            assigned_quantity: Number(r.assigned_quantity),
            recommended_quantity: r.recommended_quantity,
            capacity_override: r.capacity_override,
            override_reason: r.override_reason || null,
            score: r.score,
            reasoning: r.reasoning,
          })),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setEditMode(false);
      setStatusMsg(tUi("Draft allocation saved. Tap Approve Allocation to finalize."));
      queryClient.invalidateQueries({ queryKey: ['allocations', effectiveOrderId] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save draft allocation'),
  });

  const approveMutation = useMutation({
    mutationFn: async () => {
      if (rows.length > 0) {
        await apiRequest('/api/allocations/save-draft', {
          method: 'POST',
          body: JSON.stringify({
            order_id: effectiveOrderId,
            items: rows.map((r) => ({
              member_id: r.member_id,
              assigned_quantity: Number(r.assigned_quantity),
              recommended_quantity: r.recommended_quantity,
              capacity_override: r.capacity_override,
              override_reason: r.override_reason || null,
              score: r.score,
              reasoning: r.reasoning,
            })),
          }),
        });
      }
      return apiRequest('/api/allocations/approve', {
        method: 'POST',
        body: JSON.stringify({ order_id: effectiveOrderId, comments: 'Approved by Group Leader' }),
      });
    },
    onSuccess: () => {
      setConfirmApprove(false);
      setEditMode(false);
      setErrorMsg(null);
      setStatusMsg(tUi("Work allocation approved for all assigned members."));
      queryClient.invalidateQueries({ queryKey: ['allocations', effectiveOrderId] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => {
      setConfirmApprove(false);
      setErrorMsg(err instanceof Error ? err.message : 'Approval failed');
    },
  });

  const handleToggleEdit = () => {
    if (rows.length === 0) {
      recommendMutation.mutate();
      setEditMode(true);
      return;
    }
    setEditMode((prev) => !prev);
  };

  const totalEdited = rows.reduce((sum, r) => sum + Number(r.assigned_quantity || 0), 0);
  const orderQty = activeOrder?.quantity ?? 0;
  const overCapacityCount = rows.filter((r) => r.assigned_quantity > r.remaining_capacity).length;
  const displayMemberCount = rows.length > 0 ? rows.filter((r) => r.assigned_quantity > 0).length : existingAllocs?.length || 0;
  const unitLabel = activeOrder?.unit || 'units';
  const capitalizedUnit = unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1);

  return (
    <div className="max-w-md mx-auto space-y-4">
      {/* Top Bar matching Screen 2 */}
      <div className="flex items-center justify-between py-1 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#18221D] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Back")}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-[#18221D]">{tUi("Work Allocation")}</h1>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526058] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Order Switcher */}
      <div className="flex items-center gap-2">
        <select
          id="alloc-order-select"
          value={effectiveOrderId || ''}
          onChange={(e) => {
            setSelectedOrderId(e.target.value);
            setRows([]);
            setEditMode(false);
            setStatusMsg(null);
          }}
          aria-label={tUi("Select order")}
          className="flex-1 min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#E2E6E2] rounded-xl font-medium"
        >
          {(ordersData?.items || []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.order_code} · {o.product_name} ({o.quantity} {o.unit})
            </option>
          ))}
        </select>
        {effectiveOrderId && (
          <Link
            to={`/orders/${effectiveOrderId}`}
            className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] rounded-xl flex items-center"
          >
            {tUi("Progress →")}
          </Link>
        )}
      </div>

      {statusMsg && <AlertBanner tone="success" message={statusMsg} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {loadingOrders ? (
        <LoadingRows rows={4} />
      ) : (
        <>
          {/* Order Details Card matching Screen 2 */}
          {activeOrder && (
            <div className="bg-white border border-[#E2E6E2] rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex items-start justify-between text-xs">
                <div>
                  <div className="text-[#526058]">{tUi("Order No.")}</div>
                  <div className="font-bold font-mono-num text-[#18221D] text-sm mt-0.5">{activeOrder.order_code}</div>
                </div>
                <div className="text-right">
                  <div className="text-[#526058]">{tUi("Delivery Date")}</div>
                  <div className="font-bold font-mono-num text-[#18221D] text-sm mt-0.5">
                    {formatDate(activeOrder.delivery_deadline)}
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-[#EFF2EF] flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#FAF8F4] border border-[#E2E6E2] flex items-center justify-center text-[#0F5C52]">
                    <Package className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-[#526058]">{tUi("Item")}</div>
                    <div className="font-bold text-sm text-[#18221D]">
                      {activeOrder.quantity} {activeOrder.product_name}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[#526058]">{tUi("Total Qty")}</div>
                  <div className="font-bold font-mono-num text-sm text-[#18221D]">{activeOrder.quantity}</div>
                </div>
              </div>
            </div>
          )}

          {/* Allocate Work Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#18221D]">
              {tUi("Allocate Work (")}{displayMemberCount} {tUi("Members)")}
            </h2>
            <button
              type="button"
              disabled={!effectiveOrderId || recommendMutation.isPending}
              onClick={() => recommendMutation.mutate()}
              className="text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] px-3 py-1.5 rounded-lg inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${recommendMutation.isPending ? 'animate-spin' : ''}`} />
              <span>{tUi("AI Suggest")}</span>
            </button>
          </div>

          {rows.length > 0 && totalEdited > orderQty && (
            <AlertBanner tone="error" message={`Total allocated (${totalEdited}) exceeds order quantity (${orderQty}).`} />
          )}
          {rows.length > 0 && overCapacityCount > 0 && (
            <AlertBanner
              tone="warning"
              message={`${overCapacityCount} member(s) exceed remaining capacity. Enable capacity override or lower quantity.`}
            />
          )}

          {/* Member Cards matching Screen 2 */}
          {rows.length > 0 ? (
            <div className="space-y-2.5">
              {rows.map((r, idx) => {
                const overCap = r.assigned_quantity > r.remaining_capacity;
                const barWidth = activeOrder?.quantity
                  ? Math.min(Math.round((Number(r.assigned_quantity || 0) / Math.max(activeOrder.quantity * 0.3, 1)) * 100), 100)
                  : 70;
                return (
                  <div key={r.member_id} className="bg-white border border-[#E2E6E2] rounded-2xl p-3.5 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <MemberAvatar name={r.member_name} />
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-[#18221D] truncate">{r.member_name}</div>
                          <div className="text-[11px] text-[#526058]">{tUi("SHG Member")}</div>
                          <div className={`text-[11px] font-semibold mt-0.5 flex items-center gap-1 ${overCap ? 'text-[#C2410C]' : 'text-[#15803D]'}`}>
                            <span className={`w-2 h-2 rounded-full ${overCap ? 'bg-[#C2410C]' : 'bg-[#15803D]'}`} />
                            <span>{overCap ? tUi("Over Capacity") : tUi("On Track")}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 w-28">
                        {!editMode ? (
                          <div className="text-sm font-bold font-mono-num text-[#18221D]">
                            {r.assigned_quantity} {capitalizedUnit}
                          </div>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            value={r.assigned_quantity}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value));
                              setRows((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, assigned_quantity: val } : item)),
                              );
                            }}
                            className="w-20 min-h-[34px] px-2 py-1 text-sm font-mono-num font-bold text-right border border-[#E2E6E2] rounded-lg bg-[#FAF8F4]"
                          />
                        )}
                        <div className="mt-2 h-2 bg-[#E8ECE8] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${overCap ? 'bg-[#C2410C]' : 'bg-[#E58E26]'}`}
                            style={{ width: `${Math.max(barWidth, r.assigned_quantity > 0 ? 20 : 0)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {editMode && overCap && (
                      <div className="pt-2 border-t border-[#EFF2EF] text-xs text-[#C2410C] space-y-1.5">
                        <label className="flex items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={r.capacity_override}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, capacity_override: e.target.checked } : item)),
                              )
                            }
                          />
                          <span>{tUi("Approve Capacity Override (Free:")} {r.remaining_capacity})</span>
                        </label>
                        {r.capacity_override && (
                          <input
                            value={r.override_reason}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, override_reason: e.target.value } : item)),
                              )
                            }
                            placeholder={tUi("Reason for override...")}
                            className="w-full min-h-[34px] px-2.5 py-1 border border-[#FED7AA] rounded-lg bg-white text-[#18221D]"
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : existingAllocs && existingAllocs.length > 0 ? (
            <div className="space-y-2.5">
              {existingAllocs.map((a) => {
                const progressPct = Math.min(Math.round((a.completed_quantity / Math.max(a.assigned_quantity, 1)) * 100), 100);
                return (
                  <div
                    key={a.id}
                    className="bg-white border border-[#E2E6E2] rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar name={a.member_name} />
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[#18221D] truncate">{a.member_name}</div>
                        <div className="text-[11px] text-[#526058]">
                          {tUi("Done")} {a.completed_quantity}/{a.assigned_quantity}
                        </div>
                        <div className="text-[11px] font-semibold text-[#15803D] mt-0.5 flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-[#15803D]" />
                          <span>{a.status === 'approved' ? tUi("On Track") : tUi("Draft")}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 w-28">
                      <div className="text-sm font-bold font-mono-num text-[#18221D]">
                        {a.assigned_quantity} {capitalizedUnit}
                      </div>
                      <div className="mt-2 h-2 bg-[#E8ECE8] rounded-full overflow-hidden">
                        <div className="h-full bg-[#E58E26] rounded-full" style={{ width: `${Math.max(progressPct, 25)}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-[#E2E6E2] rounded-2xl p-6 text-center text-sm text-[#526058]">
              {tUi("Tap")} <strong>{tUi("AI Suggest")}</strong> {tUi("above to allocate work across members.")}
            </div>
          )}

          {/* Side-by-side Action Buttons matching Screen 2 */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            {editMode && rows.length > 0 ? (
              <button
                type="button"
                disabled={saveDraftMutation.isPending || totalEdited > orderQty}
                onClick={() => saveDraftMutation.mutate()}
                className="min-h-[48px] px-4 py-2.5 text-sm font-bold text-[#0F5C52] bg-white border-2 border-[#0F5C52] hover:bg-[#E8F3F1] rounded-xl flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>{tUi("Save Draft")}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleEdit}
                className="min-h-[48px] px-4 py-2.5 text-sm font-bold text-[#18221D] bg-white border border-[#D4DAD4] hover:bg-[#FAF8F4] rounded-xl"
              >
                {tUi("Edit Allocation")}
              </button>
            )}

            <button
              type="button"
              disabled={
                approveMutation.isPending ||
                (rows.length > 0 && totalEdited > orderQty) ||
                (rows.length === 0 && (!existingAllocs || existingAllocs.length === 0))
              }
              onClick={() => setConfirmApprove(true)}
              className="min-h-[48px] px-4 py-2.5 text-sm font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-45 rounded-xl shadow-sm"
            >
              {tUi("Approve Allocation")}
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmApprove}
        title={tUi("Approve Work Allocation")}
        message="Approving this allocation assigns targets to all listed members and enables production tracking."
        confirmLabel="Approve Allocation"
        busy={approveMutation.isPending}
        onConfirm={() => approveMutation.mutate()}
        onCancel={() => setConfirmApprove(false)}
      />
    </div>
  );
}
