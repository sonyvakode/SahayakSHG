import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Cpu, Plus, Target, UserPlus } from 'lucide-react';
import {
  AlertBanner,
  LoadingRows,
  MemberAvatar,
  PageHeader,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { MemberItem, OrderItem, TargetRecommendation } from '../types';
import { formatDate } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

export function AssignTargetPage() {
  const tUi = useUiText();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [orderId, setOrderId] = useState(searchParams.get('orderId') || '');
  const [memberId, setMemberId] = useState(searchParams.get('memberId') || '');
  const [targetQty, setTargetQty] = useState<number>(0);
  const [deadline, setDeadline] = useState<string>('');
  const [requiredSkills, setRequiredSkills] = useState<string[]>([]);
  const [customSkill, setCustomSkill] = useState('');
  const [notes, setNotes] = useState('');
  const [capacityOverride, setCapacityOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ordersData, isLoading: loadingOrders } = useQuery({
    queryKey: ['orders-for-target'],
    queryFn: () => apiRequest<{ items: OrderItem[] }>('/api/orders?page_size=50'),
  });

  const { data: members, isLoading: loadingMembers } = useQuery({
    queryKey: ['members-for-target'],
    queryFn: () => apiRequest<MemberItem[]>('/api/members?active_only=true'),
  });

  const { data: groupSkills } = useQuery({
    queryKey: ['skills-list'],
    queryFn: () => apiRequest<Array<{ id: number; name: string }>>('/api/skills'),
  });

  const activeOrders = (ordersData?.items || []).filter((o) => o.status !== 'cancelled' && o.status !== 'delivered');

  useEffect(() => {
    if (!orderId && activeOrders.length > 0) {
      const openOrder = activeOrders.find((o) => o.total_assigned_quantity < o.quantity) || activeOrders[0];
      setOrderId(String(openOrder.id));
    }
  }, [orderId, activeOrders]);

  useEffect(() => {
    if (!memberId && members && members.length > 0) {
      setMemberId(String(members[0].id));
    }
  }, [memberId, members]);

  const { data: rec, isLoading: loadingRec } = useQuery({
    queryKey: ['target-recommendation', orderId, memberId],
    queryFn: () =>
      apiRequest<TargetRecommendation>(`/api/targets/recommendation?order_id=${orderId}&member_id=${memberId}`),
    enabled: Boolean(orderId && memberId),
  });

  useEffect(() => {
    if (rec) {
      setTargetQty(rec.current_target > 0 ? rec.current_target : rec.recommended_target);
      setDeadline(rec.deadline);
      setRequiredSkills(rec.current_required_skills || rec.order_required_skills || []);
      setNotes(rec.current_notes || '');
      setCapacityOverride(false);
      setOverrideReason('');
    }
  }, [rec]);

  const toggleSkill = (skillName: string) => {
    setRequiredSkills((prev) =>
      prev.includes(skillName) ? prev.filter((s) => s !== skillName) : [...prev, skillName],
    );
  };

  const handleAddCustomSkill = () => {
    const clean = customSkill.trim();
    if (!clean) return;
    if (!requiredSkills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setRequiredSkills((prev) => [...prev, clean]);
    }
    setCustomSkill('');
  };

  const availableSkillOptions = Array.from(
    new Set([
      ...(groupSkills || []).map((s) => s.name),
      ...(rec?.order_required_skills || []),
      ...requiredSkills,
    ]),
  );

  const assignMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message: string; target_quantity: number }>('/api/targets/assign', {
        method: 'POST',
        body: JSON.stringify({
          order_id: Number(orderId),
          member_id: Number(memberId),
          target_quantity: Number(targetQty),
          deadline: deadline || null,
          required_skills: requiredSkills,
          notes: notes.trim() || null,
          capacity_override: capacityOverride,
          override_reason: overrideReason || null,
          approve_immediately: true,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setSuccessMsg(res.message);
      queryClient.invalidateQueries({ queryKey: ['target-recommendation'] });
      queryClient.invalidateQueries({ queryKey: ['allocations'] });
      queryClient.invalidateQueries({ queryKey: ['member-allocations'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to assign target.');
    },
  });

  const exceedsCapacity = rec ? targetQty > rec.available_capacity : false;
  const exceedsOrderRemaining = rec ? targetQty > rec.order_remaining_to_allocate : false;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title={tUi("Assign Work Target")}
        subtitle={tUi("Select an order and SHG member, validate against capacity and current workload, and save required skills, deadline, and work notes.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/members/new"
              className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>{tUi("Add Member")}</span>
            </Link>
            <Link
              to="/allocations"
              className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#3B2F63] bg-[#F3F0FF] border border-[#DDD6FE] rounded-lg flex items-center gap-1.5"
            >
              <span>{tUi("Group Allocation")}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        }
      />

      {successMsg && (
        <div className="bg-[#EEF7F0] border border-[#CFE6D4] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#15803D]">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <div className="flex gap-2">
            <Link
              to={orderId ? `/orders/${orderId}` : '/orders'}
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-white border border-[#CFE6D4] text-[#0F5C52] rounded-lg flex items-center"
            >
              {tUi("View Order Progress")}
            </Link>
            <Link
              to="/production"
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#0F5C52] text-white rounded-lg flex items-center"
            >
              {tUi("Production Log")}
            </Link>
          </div>
        </div>
      )}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {loadingOrders || loadingMembers ? (
        <LoadingRows rows={5} />
      ) : (
        <div className="space-y-6">
          <SurfaceCard title={tUi("1. Select Order and SHG Member")}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="target-order" className="block text-xs font-medium text-[#526058] mb-1">
                  {tUi("Order *")}
                </label>
                <select
                  id="target-order"
                  value={orderId}
                  onChange={(e) => {
                    setOrderId(e.target.value);
                    setSuccessMsg(null);
                    setErrorMsg(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-[#E2E6E2] rounded-lg"
                >
                  {activeOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.order_code} · {o.product_name} ({o.quantity} {o.unit}, {o.quantity - o.total_assigned_quantity} {tUi("open)")}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="target-member" className="block text-xs font-medium text-[#526058] mb-1">
                  {tUi("SHG Member *")}
                </label>
                <select
                  id="target-member"
                  value={memberId}
                  onChange={(e) => {
                    setMemberId(e.target.value);
                    setSuccessMsg(null);
                    setErrorMsg(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-[#E2E6E2] rounded-lg"
                >
                  {(members || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.member_code} · {m.remaining_capacity} {tUi("free /")} {m.available_capacity} {tUi("cap)")}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </SurfaceCard>

          {loadingRec ? (
            <LoadingRows rows={4} />
          ) : rec ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left 2 Columns: Member & Order Capacity Context + Target Form */}
              <SurfaceCard className="lg:col-span-2" title={tUi("2. Target Specification & Validation")}>
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-3 p-3.5 bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl">
                    <div className="flex items-center gap-3">
                      <MemberAvatar name={rec.member_name} />
                      <div>
                        <div className="font-semibold text-sm text-[#18221D]">{rec.member_name}</div>
                        <div className="text-xs text-[#526058]">
                          {rec.member_code} {tUi("· Skills:")} {rec.member_skills.join(', ') || 'General'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${
                        rec.is_available
                          ? 'bg-[#EEF7F0] text-[#15803D] border-[#CFE6D4]'
                          : 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]'
                      }`}
                    >
                      {rec.is_available ? tUi("Available") : tUi("Marked Unavailable")}
                    </span>
                  </div>

                  {/* Order & Member Capacity Numbers */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white border border-[#E2E6E2]">
                      <div className="text-[#526058]">{tUi("Order Quantity")}</div>
                      <div className="mt-1 text-base font-bold font-mono-num text-[#18221D]">
                        {rec.order_quantity} {rec.unit}
                      </div>
                      <div className="text-[11px] text-[#526058] mt-0.5">
                        {rec.order_remaining_to_allocate} {rec.unit} {tUi("open")}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#E2E6E2]">
                      <div className="text-[#526058]">{tUi("Member Capacity")}</div>
                      <div className="mt-1 text-base font-bold font-mono-num text-[#18221D]">
                        {rec.member_capacity} {rec.unit}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#E2E6E2]">
                      <div className="text-[#526058]">{tUi("Existing Workload")}</div>
                      <div className="mt-1 text-base font-bold font-mono-num text-[#C2410C]">
                        {rec.current_workload} {rec.unit}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#EEF7F0] border border-[#CFE6D4]">
                      <div className="text-[#15803D]">{tUi("Available Capacity")}</div>
                      <div className="mt-1 text-base font-bold font-mono-num text-[#0F5C52]">
                        {rec.available_capacity} {rec.unit}
                      </div>
                    </div>
                  </div>

                  {/* Target Quantity & Deadline */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="target-qty-input" className="block text-xs font-medium text-[#18221D] mb-1">
                        {tUi("Assigned Quantity (")}{rec.unit}) *
                      </label>
                      <input
                        id="target-qty-input"
                        type="number"
                        min={0}
                        value={targetQty}
                        onChange={(e) => setTargetQty(Math.max(0, Number(e.target.value)))}
                        className="w-full min-h-[46px] px-3 py-2 text-base font-bold font-mono-num border border-[#E2E6E2] rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="target-deadline-input" className="block text-xs font-medium text-[#18221D] mb-1">
                        {tUi("Deadline (Order due")} {formatDate(rec.order_deadline || rec.deadline)})
                      </label>
                      <input
                        id="target-deadline-input"
                        type="date"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                        className="w-full min-h-[46px] px-3 py-2 text-sm font-mono-num border border-[#E2E6E2] rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  {/* Required Skills */}
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-[#18221D]">
                      {tUi("Required Skills")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {availableSkillOptions.map((skill) => {
                        const selected = requiredSkills.includes(skill);
                        return (
                          <button
                            key={skill}
                            type="button"
                            onClick={() => toggleSkill(skill)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors min-h-[34px] ${
                              selected
                                ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                                : 'bg-white text-[#18221D] border-[#E2E6E2] hover:bg-[#E8F3F1]'
                            }`}
                          >
                            {skill}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={customSkill}
                        onChange={(e) => setCustomSkill(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomSkill();
                          }
                        }}
                        placeholder={tUi("Add another required skill...")}
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs border border-[#E2E6E2] rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomSkill}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{tUi("Add")}</span>
                      </button>
                    </div>
                  </div>

                  {/* Notes */}
                  <div>
                    <label htmlFor="target-notes-input" className="block text-xs font-medium text-[#18221D] mb-1">
                      {tUi("Notes & Work Instructions")}
                    </label>
                    <textarea
                      id="target-notes-input"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={tUi("Add stitching, finishing, quality, or batch delivery notes for the member...")}
                      className="w-full px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
                    />
                  </div>

                  {exceedsOrderRemaining && (
                    <AlertBanner
                      tone="error"
                      message={`Target (${targetQty}) exceeds remaining unallocated order quantity (${rec.order_remaining_to_allocate} ${rec.unit}).`}
                    />
                  )}

                  {exceedsCapacity && (
                    <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl p-4 space-y-2.5 text-xs">
                      <div className="font-semibold text-[#C2410C]">
                        {tUi("Capacity Warning: Target (")}{targetQty}{tUi(") exceeds")} {rec.member_name}{tUi("'s available capacity (")}{rec.available_capacity} {rec.unit}).
                      </div>
                      <label className="flex items-center gap-2 text-[#18221D] font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={capacityOverride}
                          onChange={(e) => setCapacityOverride(e.target.checked)}
                          className="w-4 h-4 accent-[#C2410C]"
                        />
                        <span>{tUi("Confirm explicit capacity override")}</span>
                      </label>
                      {capacityOverride && (
                        <input
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder={tUi("Reason for overriding capacity (e.g., extra weekend hours agreed)")}
                          className="w-full min-h-[40px] px-3 py-1.5 border border-[#FED7AA] rounded-lg bg-white"
                        />
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      assignMutation.isPending ||
                      exceedsOrderRemaining ||
                      (exceedsCapacity && (!capacityOverride || !overrideReason.trim()))
                    }
                    onClick={() => assignMutation.mutate()}
                    className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-lg flex items-center justify-center gap-2"
                  >
                    <Target className="w-4 h-4" />
                    <span>{assignMutation.isPending ? tUi("Assigning Work...") : tUi("Save & Assign Work Target")}</span>
                  </button>
                </div>
              </SurfaceCard>

              {/* Right Column: Recommended Target */}
              <div className="bg-[#F3F0FF] border border-[#DDD6FE] rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5 text-[#3B2F63]">
                    <div className="w-9 h-9 rounded-lg bg-white border border-[#DDD6FE] flex items-center justify-center shrink-0">
                      <Cpu className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold">{tUi("Recommended Target")}</div>
                      <div className="text-xs text-[#526058]">{tUi("Allocation Fit Score:")} {rec.score}</div>
                    </div>
                  </div>

                  <div className="p-4 bg-white border border-[#DDD6FE] rounded-xl text-center">
                    <div className="text-xs text-[#526058]">{tUi("Suggested Quantity")}</div>
                    <div className="mt-1 text-3xl font-bold font-mono-num text-[#0F5C52]">
                      {rec.recommended_target} <span className="text-sm font-normal text-[#526058]">{rec.unit}</span>
                    </div>
                  </div>

                  <p className="text-xs text-[#18221D] leading-relaxed">{rec.reasoning}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setTargetQty(rec.recommended_target)}
                  className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-[#3B2F63] bg-white border border-[#DDD6FE] hover:bg-[#FAF8F4] rounded-lg"
                >
                  {tUi("Apply Recommended Target (")}{rec.recommended_target})
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
