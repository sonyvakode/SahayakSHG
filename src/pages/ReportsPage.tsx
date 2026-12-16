import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { EmptyState, LoadingRows, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest, downloadAuthenticatedCsv } from '../services/api';
import type { MemberItem, OrderItem } from '../types';
import { useUiText } from '../i18n/useUiText';

const REPORT_TYPES = [
  { id: 'order_performance', label: 'Order Performance' },
  { id: 'member_performance', label: 'Member Performance' },
  { id: 'production', label: 'Production Report' },
  { id: 'quality', label: 'Quality Report' },
  { id: 'payout', label: 'Payout Report' },
  { id: 'risk', label: 'Risk Report' },
  { id: 'workload', label: 'Workload Report' },
];

export function ReportsPage() {
  const tUi = useUiText();
  const [reportType, setReportType] = useState('order_performance');
  const [orderId, setOrderId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const { data: ordersData } = useQuery({
    queryKey: ['orders-report-filter'],
    queryFn: () => apiRequest<{ items: OrderItem[] }>('/api/orders?page_size=50'),
  });

  const { data: members } = useQuery({
    queryKey: ['members-report-filter'],
    queryFn: () => apiRequest<MemberItem[]>('/api/members'),
  });

  const queryParams = new URLSearchParams({ report_type: reportType });
  if (orderId) queryParams.set('order_id', orderId);
  if (memberId) queryParams.set('member_id', memberId);
  if (statusFilter !== 'all') queryParams.set('status', statusFilter);

  const { data, isLoading } = useQuery({
    queryKey: ['report', reportType, orderId, memberId, statusFilter],
    queryFn: () =>
      apiRequest<{ report_type: string; columns: string[]; rows: Array<Record<string, unknown>> }>(
        `/api/reports?${queryParams.toString()}`,
      ),
  });

  const handleDownloadCsv = async () => {
    await downloadAuthenticatedCsv(
      `/api/reports/csv?${queryParams.toString()}`,
      `sahayakshg_${reportType}_report.csv`,
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Operational Reports & CSV Export")}
        subtitle={tUi("Generate live database reports across orders, members, production, quality, payouts, risk, and workload.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/audit-logs"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#18221D] bg-white border border-[#DCE3DC] hover:bg-[#FAF8F4] rounded-md"
            >
              <FileText className="w-3.5 h-3.5 text-[#0F5C52]" />
              <span>{tUi("Audit Logs")}</span>
            </Link>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>{tUi("Download CSV")}</span>
            </button>
          </div>
        }
      />

      <SurfaceCard>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-5">
          <div>
            <label className="block text-xs font-medium mb-1">{tUi("Report Type")}</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
            >
              {REPORT_TYPES.map((r) => (
                <option key={r.id} value={r.id}>
                  {tUi(r.label)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tUi("Filter by Order")}</label>
            <select
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
            >
              <option value="">{tUi("All Orders")}</option>
              {(ordersData?.items || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_code} · {o.product_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tUi("Filter by Member")}</label>
            <select
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
            >
              <option value="">{tUi("All Members")}</option>
              {(members || []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tUi("Status Filter")}</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
            >
              <option value="all">{tUi("All Statuses")}</option>
              <option value="in_production">{tUi("In Production")}</option>
              <option value="completed">{tUi("Completed")}</option>
              <option value="pending">{tUi("Pending")}</option>
              <option value="approved">{tUi("Approved")}</option>
              <option value="paid">{tUi("Paid")}</option>
            </select>
          </div>
        </div>

        {isLoading ? (
          <LoadingRows rows={5} />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={tUi("No rows match this report filter")} description="Clear filters or choose another report category." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                  {data.columns.map((col) => (
                    <th key={col} className="py-2.5 px-3 first:pl-0 last:pr-0 capitalize">
                      {col.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2EE]">
                {data.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#FAF8F4]">
                    {data.columns.map((col) => (
                      <td key={col} className="py-2.5 px-3 first:pl-0 last:pr-0 font-mono-num text-xs">
                        {String(row[col] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
