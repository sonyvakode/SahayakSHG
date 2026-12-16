import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertBanner, LoadingRows, PageHeader, StatMetric, StatusLabel, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { MemberItem } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface MemberDetailResponse extends MemberItem {
  assigned_orders: Array<{
    order_id: number;
    order_code: string;
    product_name: string;
    order_status: string;
    delivery_deadline: string;
    assigned_quantity: number;
    completed_quantity: number;
    accepted_quantity: number;
    rejected_quantity: number;
    allocation_status: string;
  }>;
  production_history: Array<{
    id: number;
    order_id: number;
    units_completed: number;
    report_date: string;
    status: string;
    notes: string | null;
  }>;
  earning_history: Array<{
    id: number;
    order_id: number;
    order_code: string;
    product_name: string;
    accepted_units: number;
    rate_per_unit: number;
    total_earnings: number;
    payment_status: string;
  }>;
}

export function MemberDetailsPage() {
  const tUi = useUiText();
  const { id } = useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ['member', id],
    queryFn: () => apiRequest<MemberDetailResponse>(`/api/members/${id}`),
  });

  if (isLoading) return <LoadingRows rows={6} />;
  if (error || !data) {
    return <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Member not found'} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${data.full_name} (${data.member_code})`}
        subtitle={(tUi("Phone: ") + (data.phone) + tUi(" · Skills: ") + (data.skills.join(', ') || 'None') + tUi(" · Joined ") + (formatDate(data.joined_date)))}
        actions={<StatusLabel status={data.active_status ? 'approved' : 'cancelled'} />}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatMetric label="Available Capacity" value={data.available_capacity} subtext={`${data.remaining_capacity} units free`} />
        <StatMetric label="Active Workload" value={data.assigned_workload} subtext="Pending assigned units" />
        <StatMetric label="Accepted Units" value={data.accepted_units} tone="nominal" subtext={`${data.completed_workload} total produced`} />
        <StatMetric label="Total Earnings" value={formatINR(data.total_earnings)} tone="nominal" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard title={tUi("Assigned Orders")}>
          {data.assigned_orders.length === 0 ? (
            <p className="text-sm text-[#526058]">{tUi("No orders assigned yet.")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DCE3DC] text-xs text-[#526058]">
                    <th className="py-2 pr-2">{tUi("Order")}</th>
                    <th className="py-2 px-2 text-right">{tUi("Assigned")}</th>
                    <th className="py-2 px-2 text-right">{tUi("Accepted")}</th>
                    <th className="py-2 pl-2">{tUi("Status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EE]">
                  {data.assigned_orders.map((ao) => (
                    <tr key={ao.order_id}>
                      <td className="py-2.5 pr-2">
                        <Link to={`/orders/${ao.order_id}`} className="font-medium text-[#0F5C52] hover:underline">
                          {ao.order_code} · {ao.product_name}
                        </Link>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{ao.assigned_quantity}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num text-[#15803D]">{ao.accepted_quantity}</td>
                      <td className="py-2.5 pl-2">
                        <StatusLabel status={ao.allocation_status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard title={tUi("Earnings History")}>
          {data.earning_history.length === 0 ? (
            <p className="text-sm text-[#526058]">{tUi("No earnings recorded yet.")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DCE3DC] text-xs text-[#526058]">
                    <th className="py-2 pr-2">{tUi("Order")}</th>
                    <th className="py-2 px-2 text-right">{tUi("Accepted")}</th>
                    <th className="py-2 px-2 text-right">{tUi("Earnings")}</th>
                    <th className="py-2 pl-2">{tUi("Payment")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EE]">
                  {data.earning_history.map((eh) => (
                    <tr key={eh.id}>
                      <td className="py-2.5 pr-2 font-medium">{eh.order_code} · {eh.product_name}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{eh.accepted_units}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num font-semibold">{formatINR(eh.total_earnings)}</td>
                      <td className="py-2.5 pl-2">
                        <StatusLabel status={eh.payment_status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      </div>

      <SurfaceCard title={tUi("Recent Production Reports")}>
        {data.production_history.length === 0 ? (
          <p className="text-sm text-[#526058]">{tUi("No production submissions recorded yet.")}</p>
        ) : (
          <div className="divide-y divide-[#EEF2EE] text-sm">
            {data.production_history.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono-num font-semibold">{p.units_completed} {tUi("units")}</span> ·{' '}
                  <span className="text-[#526058]">{p.notes || 'No notes'}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono-num text-[#526058]">{formatDate(p.report_date)}</span>
                  <StatusLabel status={p.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
