import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Scale } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { OrderItem } from '../types';
import { formatDateTime, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface RecRecord {
  id: number;
  reconciliation_code: string;
  order_id: number;
  order_code: string;
  product_name: string;
  total_accepted_units: number;
  total_payout_units: number;
  agreed_rate: number;
  expected_total_amount: number;
  approved_payout_amount: number;
  paid_payout_amount: number;
  discrepancy_amount: number;
  status: string;
  details: { mismatches?: Array<Record<string, unknown>> };
  created_at: string;
}

export function ReconciliationPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data: ordersData } = useQuery({
    queryKey: ['orders-for-rec'],
    queryFn: () => apiRequest<{ items: OrderItem[] }>('/api/orders?page_size=50'),
  });

  const { data: records, isLoading } = useQuery({
    queryKey: ['reconciliations'],
    queryFn: () => apiRequest<RecRecord[]>('/api/reconciliation'),
  });

  const effectiveOrderId = selectedOrderId || String(ordersData?.items?.[0]?.id || '');

  const runMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ reconciliation_code: string; status: string; discrepancy_amount: number }>('/api/reconciliation/run', {
        method: 'POST',
        body: JSON.stringify({ order_id: Number(effectiveOrderId) }),
      }),
    onSuccess: (res) => {
      setErrMsg(null);
      setMsg(
        (tUi("Reconciliation ") + (res.reconciliation_code) + tUi(" completed with status: ") + (res.status.toUpperCase()) + tUi(" (Discrepancy: ") + (formatINR(res.discrepancy_amount)) + tUi(").")),
      );
      queryClient.invalidateQueries({ queryKey: ['reconciliations'] });
      queryClient.invalidateQueries({ queryKey: ['payouts'] });
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : 'Reconciliation failed'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Financial Reconciliation")}
        subtitle={tUi("Verify accepted quality quantities against payout records, agreed rates, and paid disbursements.")}
      />

      {msg && <AlertBanner tone="success" message={msg} />}
      {errMsg && <AlertBanner tone="error" message={errMsg} />}

      <SurfaceCard title={tUi("Run Order Reconciliation Check")}>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 max-w-md">
            <label className="block text-xs font-medium mb-1">{tUi("Select Order")}</label>
            <select
              value={effectiveOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
            >
              {(ordersData?.items || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_code} · {o.product_name} ({o.accepted_quantity} {tUi("accepted @")} {formatINR(o.payout_rate_per_unit)})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!effectiveOrderId || runMutation.isPending}
            onClick={() => runMutation.mutate()}
            className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md flex items-center gap-2"
          >
            <Scale className="w-4 h-4" />
            <span>{runMutation.isPending ? tUi("Reconciling...") : tUi("Run Reconciliation")}</span>
          </button>
        </div>
      </SurfaceCard>

      <SurfaceCard title={tUi("Reconciliation Reports")}>
        {isLoading ? (
          <LoadingRows rows={4} />
        ) : !records || records.length === 0 ? (
          <EmptyState title={tUi("No reconciliation runs yet")} description="Select an order above and run a financial reconciliation check." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                  <th className="py-2.5 pr-3">{tUi("Code")}</th>
                  <th className="py-2.5 px-3">{tUi("Order")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Accepted / Payout Units")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Expected Total")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Paid Amount")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Discrepancy")}</th>
                  <th className="py-2.5 px-3">{tUi("Status")}</th>
                  <th className="py-2.5 pl-3">{tUi("Timestamp")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2EE]">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-mono-num text-xs font-semibold">{r.reconciliation_code}</td>
                    <td className="py-2.5 px-3">
                      {r.order_code} · {r.product_name}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {r.total_accepted_units} / {r.total_payout_units}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">{formatINR(r.expected_total_amount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num">{formatINR(r.paid_payout_amount)}</td>
                    <td className={`py-2.5 px-3 text-right font-mono-num font-semibold ${r.discrepancy_amount !== 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                      {formatINR(r.discrepancy_amount)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusLabel status={r.status} />
                    </td>
                    <td className="py-2.5 pl-3 font-mono-num text-xs text-[#526058] whitespace-nowrap">
                      {formatDateTime(r.created_at)}
                    </td>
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
