import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertBanner, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import { formatINR } from '../utils/format';

const orderSchema = z.object({
  buyer_name: z.string().min(2, 'Buyer/client name is required'),
  product_name: z.string().min(2, 'Product name is required'),
  product_description: z.string().optional(),
  quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
  unit: z.string().min(1, 'Unit is required'),
  material_cost_per_unit: z.coerce.number().min(0, 'Cannot be negative'),
  labour_cost_per_unit: z.coerce.number().min(0, 'Cannot be negative'),
  overhead_cost_per_unit: z.coerce.number().min(0, 'Cannot be negative'),
  additional_cost_per_unit: z.coerce.number().min(0, 'Cannot be negative'),
  markup_percentage: z.coerce.number().min(0).max(500),
  selling_price: z.union([z.coerce.number().min(0), z.literal('')]).optional(),
  payout_rate_per_unit: z.coerce.number().min(0, 'Cannot be negative'),
  delivery_deadline: z.string().min(10, 'Delivery deadline is required'),
  status: z.enum(['draft', 'awaiting_confirmation', 'approved']),
  quality_requirements: z.string().optional(),
  notes: z.string().optional(),
});

type OrderFormValues = z.infer<typeof orderSchema>;

export function CreateOrderPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedSkills, setSelectedSkills] = useState<string[]>(['Stitching', 'Packing']);
  const [serverError, setServerError] = useState<string | null>(null);

  const { data: skills } = useQuery({
    queryKey: ['skills'],
    queryFn: () => apiRequest<Array<{ id: number; name: string }>>('/api/skills'),
  });

  const defaultDeadline = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 20);
    return d.toISOString().split('T')[0];
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof orderSchema>, unknown, OrderFormValues>({
    resolver: zodResolver(orderSchema),
    defaultValues: {
      buyer_name: '',
      product_name: '',
      product_description: '',
      quantity: 500,
      unit: 'bags',
      material_cost_per_unit: 100,
      labour_cost_per_unit: 50,
      overhead_cost_per_unit: 15,
      additional_cost_per_unit: 0,
      markup_percentage: 20,
      selling_price: '',
      payout_rate_per_unit: 25,
      delivery_deadline: defaultDeadline,
      status: 'awaiting_confirmation',
      quality_requirements: '',
      notes: '',
    },
  });

  const w = watch();
  const totalCostUnit =
    Number(w.material_cost_per_unit || 0) +
    Number(w.labour_cost_per_unit || 0) +
    Number(w.overhead_cost_per_unit || 0) +
    Number(w.additional_cost_per_unit || 0);
  const recPrice = Number((totalCostUnit * (1 + Number(w.markup_percentage || 0) / 100)).toFixed(2));
  const effPrice = w.selling_price !== '' && w.selling_price !== undefined ? Number(w.selling_price) : recPrice;
  const qty = Number(w.quantity || 0);
  const expectedProfit = Number(((effPrice - totalCostUnit) * qty).toFixed(2));
  const belowCost = effPrice < totalCostUnit;

  const toggleSkill = (name: string) => {
    setSelectedSkills((prev) => (prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]));
  };

  const onSubmit = async (values: OrderFormValues) => {
    setServerError(null);
    try {
      const payload = {
        ...values,
        selling_price: values.selling_price === '' || values.selling_price === undefined ? undefined : Number(values.selling_price),
        required_skills: selectedSkills,
        source_type: 'manual',
      };
      const created = await apiRequest<{ id: number }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      navigate(`/orders/${created.id}`);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Could not create order.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Create Bulk Order" subtitle="Enter order details manually with live deterministic cost & profit preview." />

      {serverError && <AlertBanner tone="error" message={serverError} />}

      <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SurfaceCard className="lg:col-span-2 space-y-4" title="Order Specifications">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Buyer / Client Name *</label>
              <input
                {...register('buyer_name')}
                placeholder="e.g., Telangana Co-op Store"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
              />
              {errors.buyer_name && <p className="mt-1 text-xs text-[#B91C1C]">{errors.buyer_name.message}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Product Name *</label>
              <input
                {...register('product_name')}
                placeholder="e.g., Cotton Bags"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
              />
              {errors.product_name && <p className="mt-1 text-xs text-[#B91C1C]">{errors.product_name.message}</p>}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#18221D] mb-1">Product Description</label>
            <textarea
              {...register('product_description')}
              rows={2}
              className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Quantity *</label>
              <input
                type="number"
                {...register('quantity')}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
              {errors.quantity && <p className="mt-1 text-xs text-[#B91C1C]">{errors.quantity.message}</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Unit *</label>
              <input
                {...register('unit')}
                placeholder="bags, pieces, packs"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Delivery Deadline *</label>
              <input
                type="date"
                {...register('delivery_deadline')}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-[#18221D] mb-1.5">Required Member Skills</div>
            <div className="flex flex-wrap gap-2">
              {(skills || []).map((sk) => {
                const active = selectedSkills.includes(sk.name);
                return (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => toggleSkill(sk.name)}
                    className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                      active
                        ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                        : 'bg-[#FAF8F4] text-[#526058] border-[#DCE3DC] hover:text-[#18221D]'
                    }`}
                  >
                    {sk.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Material / Unit (₹)</label>
              <input
                type="number"
                step="0.01"
                {...register('material_cost_per_unit')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Labour / Unit (₹)</label>
              <input
                type="number"
                step="0.01"
                {...register('labour_cost_per_unit')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Overhead / Unit (₹)</label>
              <input
                type="number"
                step="0.01"
                {...register('overhead_cost_per_unit')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Additional / Unit (₹)</label>
              <input
                type="number"
                step="0.01"
                {...register('additional_cost_per_unit')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Markup %</label>
              <input
                type="number"
                step="0.1"
                {...register('markup_percentage')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Custom Selling Price (₹)</label>
              <input
                type="number"
                step="0.01"
                placeholder={`Auto (${recPrice})`}
                {...register('selling_price')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Member Payout Rate / Unit (₹)</label>
              <input
                type="number"
                step="0.01"
                {...register('payout_rate_per_unit')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Quality Requirements</label>
              <input
                {...register('quality_requirements')}
                placeholder="e.g., Double stitching, no loose threads"
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#18221D] mb-1">Initial Order Status</label>
              <select
                {...register('status')}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md bg-white"
              >
                <option value="awaiting_confirmation">Awaiting Confirmation</option>
                <option value="draft">Draft</option>
                <option value="approved">Approved</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#18221D] mb-1">Notes</label>
            <textarea {...register('notes')} rows={2} className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-md" />
          </div>
        </SurfaceCard>

        {/* Live Preview Panel */}
        <SurfaceCard title="Order & Pricing Preview" subtitle="Deterministic calculation">
          <div className="space-y-3 text-sm">
            <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
              <span className="text-[#526058]">Total Cost / Unit</span>
              <span className="font-mono-num font-semibold">{formatINR(totalCostUnit)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
              <span className="text-[#526058]">Recommended Price / Unit</span>
              <span className="font-mono-num font-semibold">{formatINR(recPrice)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
              <span className="text-[#526058]">Effective Selling Price</span>
              <span className="font-mono-num font-semibold text-[#0F5C52]">{formatINR(effPrice)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
              <span className="text-[#526058]">Total Order Cost</span>
              <span className="font-mono-num">{formatINR(totalCostUnit * qty)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#EEF2EE]">
              <span className="text-[#526058]">Expected Total Profit</span>
              <span className={`font-mono-num font-bold ${belowCost ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                {formatINR(expectedProfit)}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[#526058]">Max Member Payout Pool</span>
              <span className="font-mono-num">{formatINR(Number(w.payout_rate_per_unit || 0) * qty)}</span>
            </div>

            {belowCost && (
              <AlertBanner
                tone="warning"
                message="Selling price is below unit cost price. Please review before confirming."
              />
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] mt-4 py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md transition-colors disabled:opacity-60"
            >
              {isSubmitting ? 'Saving Order...' : 'Save & Create Order'}
            </button>
          </div>
        </SurfaceCard>
      </form>
    </div>
  );
}
