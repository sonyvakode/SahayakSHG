import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Calculator, Mic, PackagePlus, Search } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { OrderItem } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

const STATUS_TABS = [
  { value: 'all', label: 'All' },
  { value: 'awaiting_confirmation', label: 'Awaiting Confirmation' },
  { value: 'approved', label: 'Approved' },
  { value: 'in_production', label: 'In Production' },
  { value: 'quality_check', label: 'Quality Check' },
  { value: 'completed', label: 'Completed' },
];

export function OrdersPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['orders', search, statusFilter, sortBy, sortDir, page],
    queryFn: () =>
      apiRequest<{ items: OrderItem[]; total: number; page: number; page_size: number }>(
        `/api/orders?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}&sort_by=${sortBy}&sort_dir=${sortDir}&page=${page}&page_size=10`,
      ),
  });

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 10));

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Orders")}
        subtitle={tUi("Manage bulk orders, deadlines, production progress, and accepted quantities.")}
        actions={
          user?.role === 'leader' ? (
            <>
              <Link
                to="/pricing"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#18221D] bg-white border border-[#DCE3DC] hover:bg-[#FAF8F4] rounded-md whitespace-nowrap"
              >
                <Calculator className="w-3.5 h-3.5 text-[#0F5C52]" />
                <span>{tUi("Pricing")}</span>
              </Link>
              <Link
                to="/risk"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#18221D] bg-white border border-[#DCE3DC] hover:bg-[#FAF8F4] rounded-md whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-[#C2410C]" />
                <span>{tUi("Delivery Risk")}</span>
              </Link>
              <Link
                to="/orders/voice"
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                <span>{tUi("Voice Intake")}</span>
              </Link>
              <Link
                to="/orders/new"
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-sm font-medium text-[#0F5C52] bg-[#EEF4EF] border border-[#DCE3DC] hover:bg-[#DFE9E1] rounded-md whitespace-nowrap"
              >
                <PackagePlus className="w-4 h-4" />
                <span>{tUi("Create Order")}</span>
              </Link>
            </>
          ) : undefined
        }
      />

      <SurfaceCard>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#526058] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={tUi("Search by order code, product, or buyer...")}
              className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-[#DCE3DC] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-md"
              aria-label={tUi("Sort orders by")}
            >
              <option value="created_at">{tUi("Sort: Created Date")}</option>
              <option value="delivery_deadline">{tUi("Sort: Deadline")}</option>
              <option value="quantity">{tUi("Sort: Quantity")}</option>
              <option value="selling_price">{tUi("Sort: Selling Price")}</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-[#EEF4EF] border border-[#DCE3DC] rounded-md"
            >
              {sortDir === 'asc' ? tUi("Ascending") : tUi("Descending")}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#FAF8F4] border border-[#DCE3DC] rounded-md mb-5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setStatusFilter(tab.value);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                statusFilter === tab.value
                  ? 'bg-[#0F5C52] text-white'
                  : 'text-[#526058] hover:text-[#18221D]'
              }`}
            >
              {tUi(tab.label)}
            </button>
          ))}
        </div>

        {isLoading ? (
          <LoadingRows rows={5} />
        ) : error ? (
          <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Failed to load orders'} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title={tUi("No matching orders found")}
            description="Adjust your search or status filters, or create a new bulk order."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                    <th className="py-2.5 pr-3">{tUi("Order ID")}</th>
                    <th className="py-2.5 px-3">{tUi("Product & Buyer")}</th>
                    <th className="py-2.5 px-3 text-right">{tUi("Qty")}</th>
                    <th className="py-2.5 px-3 text-right">{tUi("Selling Price")}</th>
                    <th className="py-2.5 px-3 text-right">{tUi("Accepted / Pending")}</th>
                    <th className="py-2.5 px-3">{tUi("Deadline")}</th>
                    <th className="py-2.5 px-3">{tUi("Risk")}</th>
                    <th className="py-2.5 pl-3">{tUi("Status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EE] text-sm">
                  {data.items.map((o) => (
                    <tr key={o.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 pr-3 font-mono-num text-xs font-semibold whitespace-nowrap">
                        <Link to={`/orders/${o.id}`} className="text-[#0F5C52] hover:underline">
                          {o.order_code}
                        </Link>
                      </td>
                      <td className="py-3 px-3">
                        <Link to={`/orders/${o.id}`} className="font-medium text-[#18221D] hover:underline">
                          {o.product_name}
                        </Link>
                        <div className="text-xs text-[#526058]">
                          {o.buyer_name} · {o.assigned_members_count} {tUi("members")}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                        {o.quantity} {o.unit}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                        {formatINR(o.selling_price)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                        {o.accepted_quantity} / {o.pending_quantity}
                      </td>
                      <td className="py-3 px-3 text-xs font-mono-num whitespace-nowrap">
                        <div>{formatDate(o.delivery_deadline)}</div>
                        <div className={o.days_remaining <= 5 ? 'text-[#B91C1C]' : 'text-[#526058]'}>
                          {o.days_remaining}{tUi("d left")}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {o.latest_risk ? <StatusLabel status={o.latest_risk.risk_category} /> : <span className="text-xs text-[#526058]">—</span>}
                      </td>
                      <td className="py-3 pl-3">
                        <StatusLabel status={o.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 pt-4 border-t border-[#EEF2EE] flex items-center justify-between text-xs text-[#526058]">
              <span>
                {tUi("Showing page")} {data.page} {tUi("of")} {totalPages} ({data.total} {tUi("orders)")}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1.5 border border-[#DCE3DC] rounded disabled:opacity-40"
                >
                  {tUi("Previous")}
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 border border-[#DCE3DC] rounded disabled:opacity-40"
                >
                  {tUi("Next")}
                </button>
              </div>
            </div>
          </>
        )}
      </SurfaceCard>
    </div>
  );
}
