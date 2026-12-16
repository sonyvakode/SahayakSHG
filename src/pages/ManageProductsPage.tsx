import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, ExternalLink, PackagePlus, Plus, Trash2, X } from 'lucide-react';
import { AlertBanner, LoadingRows, PageHeader } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { ProductAvailabilityStatus, ProductItem } from '../types';
import { formatINR } from '../utils/format';
import { PRODUCT_IMAGE_OPTIONS, resolveProductImage } from '../utils/productImages';
import { useUiText } from '../i18n/useUiText';

interface ProductFormState {
  name: string;
  category: string;
  description: string;
  image_key: string;
  indicative_price: number;
  unit: string;
  minimum_order_quantity: number;
  lead_time_days: number;
  material_cost_estimate: number;
  labour_cost_estimate: number;
  overhead_cost_estimate: number;
  recommended_payout_rate: number;
  customization_options_text: string;
  required_skills_text: string;
  availability_status: ProductAvailabilityStatus;
}

const INITIAL_FORM: ProductFormState = {
  name: '',
  category: 'Bags & Totes',
  description: '',
  image_key: 'cotton_tote_bags',
  indicative_price: 190,
  unit: 'pieces',
  minimum_order_quantity: 50,
  lead_time_days: 14,
  material_cost_estimate: 90,
  labour_cost_estimate: 45,
  overhead_cost_estimate: 15,
  recommended_payout_rate: 25,
  customization_options_text: 'Custom Logo Print, Reinforced Handles',
  required_skills_text: 'Stitching, Finishing',
  availability_status: 'available',
};

export function ManageProductsPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ProductFormState>(INITIAL_FORM);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: products, isLoading } = useQuery({
    queryKey: ['leader-products'],
    queryFn: () => apiRequest<ProductItem[]>('/api/products'),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(),
        category: form.category.trim(),
        description: form.description.trim(),
        image_key: form.image_key,
        indicative_price: Number(form.indicative_price),
        unit: form.unit.trim(),
        minimum_order_quantity: Number(form.minimum_order_quantity),
        lead_time_days: Number(form.lead_time_days),
        material_cost_estimate: Number(form.material_cost_estimate),
        labour_cost_estimate: Number(form.labour_cost_estimate),
        overhead_cost_estimate: Number(form.overhead_cost_estimate),
        recommended_payout_rate: Number(form.recommended_payout_rate),
        customization_options: form.customization_options_text
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        required_skills: form.required_skills_text
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        availability_status: form.availability_status,
      };
      if (editingId) {
        return apiRequest<ProductItem>(`/api/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ ...payload, is_active: true }),
        });
      }
      return apiRequest<ProductItem>('/api/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      setErrorMsg(null);
      setFeedback(((saved.name) + tUi(" saved to catalog.")));
      setShowForm(false);
      setEditingId(null);
      setForm(INITIAL_FORM);
      queryClient.invalidateQueries({ queryKey: ['leader-products'] });
      queryClient.invalidateQueries({ queryKey: ['public-catalog'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to save product.'),
  });

  const archiveMutation = useMutation({
    mutationFn: (productId: number) => apiRequest(`/api/products/${productId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFeedback(tUi("Product removed from active customer catalog."));
      queryClient.invalidateQueries({ queryKey: ['leader-products'] });
      queryClient.invalidateQueries({ queryKey: ['public-catalog'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to archive product.'),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(INITIAL_FORM);
    setErrorMsg(null);
    setShowForm(true);
  };

  const openEdit = (p: ProductItem) => {
    setEditingId(p.id);
    setForm({
      name: p.name,
      category: p.category,
      description: p.description,
      image_key: p.image_key,
      indicative_price: p.indicative_price,
      unit: p.unit,
      minimum_order_quantity: p.minimum_order_quantity,
      lead_time_days: p.lead_time_days,
      material_cost_estimate: p.material_cost_estimate,
      labour_cost_estimate: p.labour_cost_estimate,
      overhead_cost_estimate: p.overhead_cost_estimate,
      recommended_payout_rate: p.recommended_payout_rate,
      customization_options_text: p.customization_options.join(', '),
      required_skills_text: p.required_skills.join(', '),
      availability_status: p.availability_status,
    });
    setErrorMsg(null);
    setShowForm(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Product Catalog Management")}
        subtitle={tUi("Manage the SHG products visible to buyers, including indicative pricing, MOQ, lead time, and cost estimates.")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/catalog"
              className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{tUi("Preview Customer Catalog")}</span>
            </Link>
            <button
              type="button"
              onClick={openCreate}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{tUi("Add Catalog Product")}</span>
            </button>
          </div>
        }
      />

      {feedback && <AlertBanner tone="success" message={feedback} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {showForm && (
        <div className="bg-white border border-[#E2E6E2] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EFF2EF] pb-3">
            <div className="flex items-center gap-2 text-base font-bold text-[#18221D]">
              <PackagePlus className="w-4 h-4 text-[#0F5C52]" />
              <span>{editingId ? tUi("Edit Product Details") : tUi("Add New Catalog Product")}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-[#526058] hover:bg-[#FAF8F4]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
            className="space-y-4 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Product Name *")}</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Category *")}</span>
                <input
                  required
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Product Photography *")}</span>
                <select
                  value={form.image_key}
                  onChange={(e) => setForm((f) => ({ ...f, image_key: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-lg"
                >
                  {PRODUCT_IMAGE_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {tUi(opt.label)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-[#18221D]">{tUi("Customer-Facing Description *")}</span>
              <textarea
                required
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
              />
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Indicative Price (₹) *")}</span>
                <input
                  type="number"
                  min={1}
                  step="0.5"
                  required
                  value={form.indicative_price}
                  onChange={(e) => setForm((f) => ({ ...f, indicative_price: Number(e.target.value) }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Unit *")}</span>
                <input
                  required
                  value={form.unit}
                  onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Min. Order Qty *")}</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.minimum_order_quantity}
                  onChange={(e) => setForm((f) => ({ ...f, minimum_order_quantity: Number(e.target.value) }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Lead Time (days) *")}</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.lead_time_days}
                  onChange={(e) => setForm((f) => ({ ...f, lead_time_days: Number(e.target.value) }))}
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Material Cost Est. (₹)")}</span>
                <input
                  type="number"
                  min={0}
                  value={form.material_cost_estimate}
                  onChange={(e) => setForm((f) => ({ ...f, material_cost_estimate: Number(e.target.value) }))}
                  className="w-full min-h-[38px] px-3 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Labour Cost Est. (₹)")}</span>
                <input
                  type="number"
                  min={0}
                  value={form.labour_cost_estimate}
                  onChange={(e) => setForm((f) => ({ ...f, labour_cost_estimate: Number(e.target.value) }))}
                  className="w-full min-h-[38px] px-3 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Member Payout Rate (₹)")}</span>
                <input
                  type="number"
                  min={0}
                  value={form.recommended_payout_rate}
                  onChange={(e) => setForm((f) => ({ ...f, recommended_payout_rate: Number(e.target.value) }))}
                  className="w-full min-h-[38px] px-3 py-1 text-sm font-mono-num border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Availability Status")}</span>
                <select
                  value={form.availability_status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, availability_status: e.target.value as ProductAvailabilityStatus }))
                  }
                  className="w-full min-h-[38px] px-3 py-1 text-sm bg-white border border-[#DCE3DC] rounded-lg"
                >
                  <option value="available">{tUi("Available")}</option>
                  <option value="made_to_order">{tUi("Made to Order")}</option>
                  <option value="limited_capacity">{tUi("Limited Capacity")}</option>
                  <option value="unavailable">{tUi("Unavailable")}</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Customization Options (comma-separated)")}</span>
                <input
                  value={form.customization_options_text}
                  onChange={(e) => setForm((f) => ({ ...f, customization_options_text: e.target.value }))}
                  className="w-full min-h-[38px] px-3 py-1 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-[#18221D]">{tUi("Required Member Skills (comma-separated)")}</span>
                <input
                  value={form.required_skills_text}
                  onChange={(e) => setForm((f) => ({ ...f, required_skills_text: e.target.value }))}
                  className="w-full min-h-[38px] px-3 py-1 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#526058] bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg"
              >
                {tUi("Cancel")}
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="min-h-[40px] px-5 py-2 text-xs font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
              >
                {saveMutation.isPending ? tUi("Saving...") : editingId ? tUi("Update Product") : tUi("Create Product")}
              </button>
            </div>
          </form>
        </div>
      )}

      {isLoading ? (
        <LoadingRows rows={5} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {(products || []).map((p) => (
            <div key={p.id} className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[16/10] bg-[#F5F2EB]">
                <img
                  src={resolveProductImage(p.image_key)}
                  alt={p.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className="text-[#0F5C52] font-mono-num">{p.product_code}</span>
                    <span className="text-[#526058] uppercase">{p.availability_status.replace('_', ' ')}</span>
                  </div>
                  <h3 className="text-base font-bold text-[#18221D] mt-0.5">{p.name}</h3>
                  <div className="text-xs text-[#526058] mt-1 font-mono-num">
                    {formatINR(p.indicative_price)} / {p.unit} {tUi("· MOQ")} {p.minimum_order_quantity} · {p.lead_time_days}{tUi("d lead")}
                  </div>
                  <div className="text-[11px] text-[#526058] mt-1 font-mono-num">
                    {tUi("Est. Cost")} {formatINR(p.material_cost_estimate + p.labour_cost_estimate + p.overhead_cost_estimate)} {tUi("· Payout")} {formatINR(p.recommended_payout_rate)}/{p.unit}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#EFF2EF] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="flex-1 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] rounded-lg inline-flex items-center justify-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{tUi("Edit")}</span>
                  </button>
                  {p.is_active && (
                    <button
                      type="button"
                      disabled={archiveMutation.isPending}
                      onClick={() => archiveMutation.mutate(p.id)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg inline-flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tUi("Hide")}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
