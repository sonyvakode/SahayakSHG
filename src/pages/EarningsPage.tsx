import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Scale, Volume2, Wallet } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatMetric,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { EarningItem } from '../types';
import { formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface EarningsResponse {
  items: EarningItem[];
  summary: {
    total_earnings: number;
    accepted_units: number;
    pending: number;
    approved: number;
    paid: number;
  };
}

export function EarningsPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['earnings'],
    queryFn: () => apiRequest<EarningsResponse>('/api/earnings'),
  });

  const createPayoutMutation = useMutation({
    mutationFn: (earningId: number) =>
      apiRequest<{ payout_code: string; amount: number }>('/api/payouts', {
        method: 'POST',
        body: JSON.stringify({ earning_id: earningId }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setMessage(
        tUi('Created payout record ') +
          res.payout_code +
          tUi(' for ') +
          formatINR(res.amount) +
          tUi('. Go to Payouts to approve.'),
      );
      queryClient.invalidateQueries({ queryKey: ['earnings'] });
      queryClient.invalidateQueries({ queryKey: ['payouts'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create payout'),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Member Earnings Ledger")}
        subtitle={tUi("Member earnings are calculated automatically from accepted pieces multiplied by the agreed order payout rate.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/payouts"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{tUi("Payout Summary")}</span>
            </Link>
            <Link
              to="/reconciliation"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#18221D] bg-white border border-[#DCE3DC] hover:bg-[#FAF8F4] rounded-md"
            >
              <Scale className="w-3.5 h-3.5 text-[#0F5C52]" />
              <span>{tUi("Reconciliation")}</span>
            </Link>
            <Link
              to="/member-earnings"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#3B2F63] bg-[#F3F0FF] border border-[#DDD6FE] hover:bg-[#EDE9FE] rounded-md"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{tUi("Audio Summaries")}</span>
            </Link>
          </div>
        }
      />

      {message && <AlertBanner tone="success" message={message} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <StatMetric label="Total Accepted Units" value={data.summary.accepted_units.toLocaleString('en-IN')} />
          <StatMetric label="Total Calculated Earnings" value={formatINR(data.summary.total_earnings)} />
          <StatMetric label="Pending / Approved" value={formatINR(data.summary.pending + data.summary.approved)} tone="warning" />
          <StatMetric label="Paid / Reconciled" value={formatINR(data.summary.paid)} tone="nominal" />
        </div>
      )}

      <SurfaceCard title={tUi("Order-wise & Member-wise Earnings")}>
        {isLoading ? (
          <LoadingRows rows={5} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title={tUi("No earnings recorded yet")} description="Earnings are computed automatically when quality inspection accepts units." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                  <th className="py-2.5 pr-3">{tUi("Member")}</th>
                  <th className="py-2.5 px-3">{tUi("Order")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Assigned")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Accepted")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Rate")}</th>
                  <th className="py-2.5 px-3 text-right">{tUi("Total Earnings")}</th>
                  <th className="py-2.5 px-3">{tUi("Status")}</th>
                  <th className="py-2.5 pl-3 text-right">{tUi("Payout")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2EE]">
                {data.items.map((e) => (
                  <tr key={e.id}>
                    <td className="py-3 pr-3 font-medium">
                      {e.member_name} <span className="text-xs text-[#526058] font-mono-num">({e.member_code})</span>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <span className="font-mono-num font-semibold">{e.order_code}</span> · {e.product_name}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num">{e.assigned_units}</td>
                    <td className="py-3 px-3 text-right font-mono-num font-semibold text-[#15803D]">{e.accepted_units}</td>
                    <td className="py-3 px-3 text-right font-mono-num">{formatINR(e.rate_per_unit)}</td>
                    <td className="py-3 px-3 text-right font-mono-num font-bold">{formatINR(e.total_earnings)}</td>
                    <td className="py-3 px-3">
                      <StatusLabel status={e.payment_status} />
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {e.payout_code ? (
                        <span className="text-xs font-mono-num text-[#526058]">{e.payout_code}</span>
                      ) : e.accepted_units > 0 ? (
                        <button
                          type="button"
                          onClick={() => createPayoutMutation.mutate(e.id)}
                          disabled={createPayoutMutation.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#0F5C52] rounded hover:bg-[#0B463E]"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>{tUi("Generate Payout")}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-[#526058]">—</span>
                      )}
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
