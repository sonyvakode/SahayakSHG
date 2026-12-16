import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { AlertBanner, PageHeader, StatMetric, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { OrderItem, PricingBreakdown } from '../types';
import { formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

const COLORS = ['#0F5C52', '#407056', '#84A98C', '#C2410C'];

export function PricingPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [materialCost, setMaterialCost] = useState(100);
  const [labourCost, setLabourCost] = useState(50);
  const [overheadCost, setOverheadCost] = useState(15);
  const [additionalCost, setAdditionalCost] = useState(0);
  const [quantity, setQuantity] = useState(500);
  const [markupPct, setMarkupPct] = useState(20);
  const [customSellingPrice, setCustomSellingPrice] = useState<string>('');
  const [result, setResult] = useState<PricingBreakdown | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: ordersData } = useQuery({
    queryKey: ['orders-for-pricing'],
    queryFn: () => apiRequest<{ items: OrderItem[] }>('/api/orders?page_size=50'),
  });

  const handleSelectOrder = (idStr: string) => {
    setSelectedOrderId(idStr);
    const o = ordersData?.items.find((item) => String(item.id) === idStr);
    if (o) {
      setMaterialCost(o.material_cost_per_unit);
      setLabourCost(o.labour_cost_per_unit);
      setOverheadCost(o.overhead_cost_per_unit);
      setAdditionalCost(o.additional_cost_per_unit);
      setQuantity(o.quantity);
      setMarkupPct(o.markup_percentage);
      setCustomSellingPrice(String(o.selling_price));
    }
  };

  useEffect(() => {
    let active = true;
    const runCalc = async () => {
      try {
        const res = await apiRequest<PricingBreakdown>('/api/pricing/calculate', {
          method: 'POST',
          body: JSON.stringify({
            material_cost: Number(materialCost) || 0,
            labour_cost: Number(labourCost) || 0,
            overhead_cost: Number(overheadCost) || 0,
            additional_cost: Number(additionalCost) || 0,
            quantity: Math.max(1, Number(quantity) || 1),
            markup_percentage: Number(markupPct) || 0,
            custom_selling_price: customSellingPrice !== '' ? Number(customSellingPrice) : null,
          }),
        });
        if (active) setResult(res);
      } catch {
        // handled on explicit actions
      }
    };
    runCalc();
    return () => {
      active = false;
    };
  }, [materialCost, labourCost, overheadCost, additionalCost, quantity, markupPct, customSellingPrice]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/pricing/save', {
        method: 'POST',
        body: JSON.stringify({
          order_id: Number(selectedOrderId),
          material_cost: Number(materialCost),
          labour_cost: Number(labourCost),
          overhead_cost: Number(overheadCost),
          additional_cost: Number(additionalCost),
          quantity: Number(quantity),
          markup_percentage: Number(markupPct),
          custom_selling_price: customSellingPrice !== '' ? Number(customSellingPrice) : null,
        }),
      }),
    onSuccess: () => {
      setSaveMessage('Pricing saved to order and logged in pricing history.');
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['order', selectedOrderId] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save pricing');
    },
  });

  const pieData = result
    ? [
        { name: 'Material', value: result.cost_breakdown.material_total },
        { name: 'Labour', value: result.cost_breakdown.labour_total },
        { name: 'Overhead', value: result.cost_breakdown.overhead_total },
        { name: 'Additional', value: result.cost_breakdown.additional_total },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Deterministic Pricing Engine")}
        subtitle={tUi("Calculate unit cost, recommended price, break-even price, markup vs. profit margin, and save directly to an order.")}
      />

      {saveMessage && <AlertBanner tone="success" message={saveMessage} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}
      {result?.below_cost_warning && (
        <AlertBanner
          tone="error"
          title={tUi("Below-Cost Selling Price Warning")}
          message={`Selling price (${formatINR(result.selling_price_per_unit)}) is below total cost per unit (${formatINR(result.total_cost_per_unit)}). This order will incur a loss.`}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SurfaceCard title={tUi("Cost & Markup Inputs")} subtitle={tUi("All calculations verified by backend service")}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Load / Save to Order (Optional)")}</label>
              <select
                value={selectedOrderId}
                onChange={(e) => handleSelectOrder(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
              >
                <option value="">{tUi("Standalone Calculation")}</option>
                {(ordersData?.items || []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_code} · {o.product_name} ({o.quantity} {o.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Material Cost / Unit (₹)")}</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={materialCost}
                  onChange={(e) => setMaterialCost(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Labour Cost / Unit (₹)")}</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={labourCost}
                  onChange={(e) => setLabourCost(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Overhead / Unit (₹)")}</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={overheadCost}
                  onChange={(e) => setOverheadCost(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Additional / Unit (₹)")}</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={additionalCost}
                  onChange={(e) => setAdditionalCost(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Order Quantity")}</label>
                <input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Target Markup (%)")}</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={markupPct}
                  onChange={(e) => setMarkupPct(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Custom Selling Price / Unit (₹) — leave blank for recommended")}
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={customSellingPrice}
                placeholder={result ? String(result.recommended_price_per_unit) : ''}
                onChange={(e) => setCustomSellingPrice(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>

            {selectedOrderId && (
              <button
                type="button"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="w-full min-h-[44px] mt-2 px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md"
              >
                {saveMutation.isPending ? tUi("Saving...") : tUi("Save Pricing to Order")}
              </button>
            )}
          </div>
        </SurfaceCard>

        <div className="lg:col-span-2 space-y-6">
          {result && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <StatMetric label="Total Cost / Unit" value={formatINR(result.total_cost_per_unit)} subtext="Break-even price" />
                <StatMetric label="Recommended Price" value={formatINR(result.recommended_price_per_unit)} subtext={`${result.markup_percentage}% markup on cost`} />
                <StatMetric
                  label="Selling Price / Unit"
                  value={formatINR(result.selling_price_per_unit)}
                  tone={result.below_cost_warning ? 'danger' : 'nominal'}
                />
                <StatMetric
                  label="Expected Total Profit"
                  value={formatINR(result.expected_total_profit)}
                  tone={result.expected_total_profit < 0 ? 'danger' : 'nominal'}
                  subtext={`${formatINR(result.expected_profit_per_unit)} / unit`}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <SurfaceCard title={tUi("Financial Summary & Margin vs. Markup")}>
                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
                      <span className="text-[#526058]">{tUi("Total Order Cost")}</span>
                      <span className="font-mono-num font-semibold">{formatINR(result.total_order_cost)}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
                      <span className="text-[#526058]">{tUi("Effective Order Revenue")}</span>
                      <span className="font-mono-num font-semibold">{formatINR(result.effective_order_revenue)}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
                      <span className="text-[#526058]">{tUi("Realized Markup (Profit / Cost)")}</span>
                      <span className="font-mono-num font-semibold">{result.realized_markup_pct}%</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-[#526058]">{tUi("Profit Margin (Profit / Selling Price)")}</span>
                      <span className="font-mono-num font-semibold">{result.profit_margin_pct}%</span>
                    </div>
                  </div>
                </SurfaceCard>

                <SurfaceCard title={tUi("Total Order Cost Breakdown")}>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                          {pieData.map((_entry, idx) => (
                            <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </SurfaceCard>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
