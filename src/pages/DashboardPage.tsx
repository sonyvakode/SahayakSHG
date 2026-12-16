import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitMerge,
  Mic,
  PackagePlus,
  Users,
  Volume2,
  Wallet,
} from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  MemberAvatar,
  StatusLabel,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { OrderItem } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface DashboardData {
  metrics: {
    total_active_orders: number;
    orders_completed: number;
    orders_pending: number;
    orders_at_risk: number;
    total_members: number;
    active_members: number;
    total_assigned_units: number;
    completed_production_units: number;
    accepted_production_units: number;
    pending_payout_amount: number;
    approved_payout_amount: number;
    paid_payout_amount: number;
  };
  recent_orders: OrderItem[];
  upcoming_deadlines: OrderItem[];
  risk_notifications: Array<{
    order_id: number;
    order_code: string;
    product_name: string;
    severity: string;
    type: string;
    message: string;
  }>;
  member_workload: Array<{
    member_id: number;
    member_code: string;
    full_name: string;
    available_capacity: number;
    assigned_units: number;
    completed_units: number;
    accepted_units: number;
    active_status: boolean;
  }>;
  is_empty: boolean;
}

export function DashboardPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiRequest<DashboardData>('/api/dashboard/summary'),
  });

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="text-xl font-bold text-[#18221D]">{tUi("Loading SHG Workspace...")}</div>
        <LoadingRows rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <AlertBanner
        tone="error"
        title={tUi("Unable to load workspace")}
        message={error instanceof Error ? error.message : 'Unexpected error'}
      />
    );
  }

  if (!data) return null;

  if (data.is_empty) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#18221D]">{user?.group_name || 'SHG Workspace'}</h1>
            <p className="text-sm text-[#526058]">{tUi("Start by recording an order or adding your group members.")}</p>
          </div>
          <Link
            to="/orders/voice"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-xl"
          >
            <Mic className="w-4 h-4" />
            <span>{tUi("Voice Order Intake")}</span>
          </Link>
        </div>
        <EmptyState
          title={tUi("No orders or members yet")}
          description="Add SHG members and create your first order using voice or manual entry."
          action={
            <div className="flex flex-wrap gap-3 justify-center">
              <Link
                to="/members"
                className="px-4 py-2.5 text-sm font-semibold bg-[#0F5C52] text-white rounded-xl hover:bg-[#0B463E]"
              >
                {tUi("Add Members")}
              </Link>
              <Link
                to="/orders/new"
                className="px-4 py-2.5 text-sm font-semibold bg-white text-[#0F5C52] border border-[#0F5C52] rounded-xl"
              >
                {tUi("Create First Order")}
              </Link>
              <Link
                to="/quality"
                className="px-4 py-2.5 text-sm font-semibold bg-white text-[#0F5C52] border border-[#0F5C52] rounded-xl"
              >
                {tUi("View Quality Scorecard")}
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const m = data.metrics;
  const primaryOrder = data.recent_orders[0];
  const primaryOrderId = primaryOrder?.id;

  const workflowSteps = [
    {
      step: '1',
      title: 'Voice Order Intake',
      subtitle: 'Speak & confirm new order',
      to: '/orders/voice',
      icon: Mic,
      accent: 'bg-[#E8F3F1] text-[#0F5C52]',
    },
    {
      step: '2',
      title: 'Work Allocation',
      subtitle: 'Assign work to members',
      to: primaryOrderId ? `/allocations?orderId=${primaryOrderId}` : '/allocations',
      icon: GitMerge,
      accent: 'bg-[#EDE9FE] text-[#3B2F63]',
    },
    {
      step: '3',
      title: 'Progress & Quality',
      subtitle: 'Track output & inspection',
      to: primaryOrderId ? `/orders/${primaryOrderId}` : '/orders',
      icon: CheckCircle2,
      accent: 'bg-[#EEF7F0] text-[#15803D]',
    },
    {
      step: '4',
      title: 'Payout Summary',
      subtitle: formatINR(m.pending_payout_amount) + ' awaiting approval',
      to: primaryOrderId ? `/payouts?orderId=${primaryOrderId}` : '/payouts',
      icon: Wallet,
      accent: 'bg-[#FFF7ED] text-[#C2410C]',
    },
    {
      step: '5',
      title: 'Member Audio',
      subtitle: 'Hear earnings in regional voice',
      to: '/member-earnings',
      icon: Volume2,
      accent: 'bg-[#E8F3F1] text-[#0F5C52]',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Clean Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#18221D]">
            {user?.group_name || 'SahayakSHG Workspace'}
          </h1>
          <p className="text-sm text-[#526058] mt-0.5">
            {tUi("Leader:")} <strong className="text-[#18221D]">{user?.full_name}</strong> · {m.total_active_orders} {tUi("active orders ·")} {m.active_members} {tUi("members ready")}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/orders/voice"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-xl shadow-xs"
          >
            <Mic className="w-4 h-4" />
            <span>{tUi("Voice Order")}</span>
          </Link>
          <Link
            to="/orders/new"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-[#0F5C52] bg-white border border-[#0F5C52] hover:bg-[#E8F3F1] rounded-xl"
          >
            <PackagePlus className="w-4 h-4" />
            <span>{tUi("New Order")}</span>
          </Link>
        </div>
      </div>

      {/* 5-Screen Guided Workflow */}
      <div className="space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#526058]">{tUi("Order-to-Payout Workflow")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {workflowSteps.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.step}
                to={item.to}
                className="bg-white border border-[#E2E6E2] hover:border-[#0F5C52] rounded-2xl p-4 flex sm:flex-col items-center sm:items-start justify-between gap-3 transition-colors shadow-xs"
              >
                <div className="flex items-center gap-3 sm:w-full sm:justify-between">
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.accent}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-bold font-mono-num text-[#526058] hidden sm:inline">
                    {tUi("Step")} {item.step}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-[#18221D] truncate">{tUi(item.title)}</div>
                  <div className="text-xs text-[#526058] mt-0.5 line-clamp-2">{tUi(item.subtitle)}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#0F5C52] sm:hidden shrink-0" />
              </Link>
            );
          })}
        </div>
      </div>

      {/* Deadline Alerts (only if present) */}
      {data.risk_notifications.length > 0 && (
        <div className="space-y-2">
          {data.risk_notifications.slice(0, 2).map((alert, idx) => (
            <Link
              key={idx}
              to={`/orders/${alert.order_id}`}
              className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#FCEBD9] border border-[#FED7AA] hover:border-[#C2410C] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <AlertTriangle className="w-5 h-5 text-[#C2410C] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#9A3412] truncate">
                    {alert.order_code} · {alert.product_name}
                  </div>
                  <div className="text-xs text-[#9A3412]/90 truncate">{alert.message}</div>
                </div>
              </div>
              <span className="text-xs font-bold text-[#9A3412] shrink-0">{tUi("View →")}</span>
            </Link>
          ))}
        </div>
      )}

      {/* Active Orders Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#18221D]">{tUi("Active Orders")}</h2>
          <div className="flex items-center gap-3">
            <Link to="/quality" className="text-xs font-semibold text-[#0F5C52] hover:underline">
              {tUi("Quality Scorecard")}
            </Link>
            <Link to="/orders" className="text-xs font-semibold text-[#0F5C52] hover:underline">
              {tUi("View All Orders")}
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {data.recent_orders.slice(0, 4).map((o) => {
            const pct = Math.min(Math.round((o.completed_quantity / Math.max(o.quantity, 1)) * 100), 100);
            return (
              <div key={o.id} className="bg-white border border-[#E2E6E2] rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold font-mono-num text-[#0F5C52]">{o.order_code}</div>
                    <div className="text-base font-bold text-[#18221D]">{o.product_name}</div>
                    <div className="text-xs text-[#526058]">{o.buyer_name} {tUi("· Due")} {formatDate(o.delivery_deadline)}</div>
                  </div>
                  <StatusLabel status={o.status} />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#526058]">
                      {tUi("Completed")} <strong className="font-mono-num text-[#18221D]">{o.completed_quantity} / {o.quantity}</strong> {o.unit}
                    </span>
                    <span className="font-bold font-mono-num text-[#0F5C52]">{pct}%</span>
                  </div>
                  <div className="h-2 bg-[#E8ECE8] rounded-full overflow-hidden">
                    <div className="h-full bg-[#0F5C52] rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <Link
                    to={`/allocations?orderId=${o.id}`}
                    className="min-h-[36px] px-2 py-1.5 text-xs font-semibold text-center text-[#0F5C52] bg-[#E8F3F1] rounded-lg flex items-center justify-center"
                  >
                    {tUi("Allocate")}
                  </Link>
                  <Link
                    to={`/orders/${o.id}`}
                    className="min-h-[36px] px-2 py-1.5 text-xs font-semibold text-center text-[#18221D] bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg flex items-center justify-center"
                  >
                    {tUi("Progress")}
                  </Link>
                  <Link
                    to={`/payouts?orderId=${o.id}`}
                    className="min-h-[36px] px-2 py-1.5 text-xs font-semibold text-center text-[#3B2F63] bg-[#F3F0FF] rounded-lg flex items-center justify-center"
                  >
                    {tUi("Payouts")}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Group Members Overview */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#18221D] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0F5C52]" />
            <span>{tUi("SHG Members (")}{data.member_workload.length})</span>
          </h2>
          <Link to="/members" className="text-xs font-semibold text-[#0F5C52] hover:underline">
            {tUi("Manage Members")}
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.member_workload.map((mw) => {
            const pct = Math.min(Math.round((mw.assigned_units / Math.max(mw.available_capacity, 1)) * 100), 100);
            return (
              <Link
                key={mw.member_id}
                to={`/members/${mw.member_id}`}
                className="bg-white border border-[#E2E6E2] hover:border-[#0F5C52] rounded-2xl p-3.5 flex items-center justify-between gap-3 transition-colors shadow-xs"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <MemberAvatar name={mw.full_name} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[#18221D] truncate">{mw.full_name}</div>
                    <div className="text-xs text-[#526058] font-mono-num">
                      {mw.assigned_units} / {mw.available_capacity} {tUi("assigned")}
                    </div>
                    <div className="mt-1.5 h-1.5 bg-[#E8ECE8] rounded-full overflow-hidden">
                      <div className="h-full bg-[#0F5C52] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#15803D] shrink-0">
                  {mw.accepted_units} {tUi("ok")}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
