import React from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { RiskPredictionResult } from '../types';
import { formatDate } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface ModelInfo {
  model_name: string;
  model_version: string;
  algorithm: string;
  dataset_type: string;
  dataset_rows: number;
  metrics: {
    accuracy: number;
    precision: number;
    recall: number;
    f1_score: number;
    roc_auc: number;
  };
  disclaimer: string;
}

export function RiskPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();

  const { data: modelInfo } = useQuery({
    queryKey: ['risk-model-info'],
    queryFn: () => apiRequest<ModelInfo>('/api/risk/model-info'),
  });

  const { data: predictions, isLoading, error } = useQuery({
    queryKey: ['risk-orders'],
    queryFn: () => apiRequest<RiskPredictionResult[]>('/api/risk/orders'),
  });

  const runMutation = useMutation({
    mutationFn: (orderId: number) =>
      apiRequest('/api/risk/predict', {
        method: 'POST',
        body: JSON.stringify({ order_id: orderId }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['risk-orders'] }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Order Delivery Risk Forecast")}
        subtitle={tUi("Early delay warnings based on remaining days, production progress, and group workload.")}
      />

      {modelInfo && (
        <AlertBanner
          tone="info"
          title={tUi("Delivery Forecast Active")}
          message="Evaluates order deadlines, current completion pace, and member capacity utilization to highlight orders that may need extra support."
        />
      )}

      {isLoading ? (
        <LoadingRows rows={5} />
      ) : error ? (
        <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Failed to load risk predictions'} />
      ) : !predictions || predictions.length === 0 ? (
        <EmptyState title={tUi("No active orders to assess")} description="Active orders in production or awaiting confirmation will appear here." />
      ) : (
        <div className="space-y-4">
          {predictions.map((p) => (
            <SurfaceCard key={p.order_id}>
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <Link to={`/orders/${p.order_id}`} className="text-base font-bold text-[#0F5C52] hover:underline">
                      {p.order_code} · {p.product_name}
                    </Link>
                    <StatusLabel status={p.risk_category} />
                    <span className="text-xs font-mono-num text-[#526058]">
                      {tUi("Estimated Delay Probability:")} <strong className="text-[#18221D]">{p.delay_probability_pct}%</strong>
                    </span>
                  </div>

                  <div className="text-xs text-[#526058] font-mono-num">
                    {tUi("Deadline:")} {formatDate(p.delivery_deadline)} ({p.features.days_remaining} {tUi("days left) · Completion:")}{' '}
                    {p.features.completion_pct}{tUi("% · Capacity Utilization:")} {(p.features.capacity_utilization * 100).toFixed(0)}%
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div>
                      <div className="text-xs font-semibold text-[#18221D] mb-1">{tUi("Contributing Risk Reasons")}</div>
                      <ul className="space-y-1 text-xs text-[#526058] list-disc pl-4">
                        {p.reasons.map((r, i) => (
                          <li key={i}>
                            <strong className="text-[#18221D]">{tUi(r.label)}:</strong> {tUi(r.detail)}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-[#18221D] mb-1">{tUi("Recommended Leader Actions (Advisory)")}</div>
                      <ul className="space-y-1 text-xs text-[#18221D] list-disc pl-4">
                        {p.recommended_actions.map((act, i) => (
                          <li key={i}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 flex flex-row lg:flex-col items-end gap-2">
                  <button
                    type="button"
                    onClick={() => runMutation.mutate(p.order_id)}
                    disabled={runMutation.isPending}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#0F5C52] bg-[#EEF4EF] border border-[#DCE3DC] hover:bg-[#DFE9E1] rounded flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{tUi("Save Fresh Prediction")}</span>
                  </button>
                  <div className="text-[11px] text-[#526058] flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-[#C2410C]" />
                    <span>{tUi("Estimate only")}</span>
                  </div>
                </div>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}
    </div>
  );
}
