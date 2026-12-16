import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, CheckCircle2, Clock, MapPin, Package, ShieldCheck, UserCheck } from 'lucide-react';
import { AlertBanner } from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { CustomerOrderRequestItem, ProductItem, WorkspaceAccount } from '../types';
import { formatINR } from '../utils/format';
import { resolveProductImage } from '../utils/productImages';
import { useUiText } from '../i18n/useUiText';

function defaultDeliveryDate(leadDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(leadDays + 3, 14));
  return d.toISOString().split('T')[0];
}

export function ProductDetailsPage() {
  const tUi = useUiText();
  const { id } = useParams();
  const { user, switchAccount } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: product, isLoading, error } = useQuery({
    queryKey: ['public-product', id],
    queryFn: () => apiRequest<ProductItem>(`/api/catalog/products/${id}`),
  });

  const { data: workspaceAccounts } = useQuery({
    queryKey: ['public-workspace-accounts'],
    queryFn: () =>
      apiRequest<{ group_name: string; accounts: WorkspaceAccount[] }>('/api/public/workspace-accounts'),
    enabled: !user || user.role !== 'customer',
  });

  const [selectedCustomizations, setSelectedCustomizations] = useState<string[]>([]);
  const [customNotes, setCustomNotes] = useState('');
  const [quantity, setQuantity] = useState(50);
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [preferredDate, setPreferredDate] = useState(defaultDeliveryDate(14));
  const [customerName, setCustomerName] = useState('');
  const [customerOrg, setCustomerOrg] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedRequest, setSubmittedRequest] = useState<CustomerOrderRequestItem | null>(null);
  const [switchingCustomer, setSwitchingCustomer] = useState(false);

  useEffect(() => {
    if (product) {
      setQuantity((prev) => Math.max(prev, product.minimum_order_quantity));
      setPreferredDate(defaultDeliveryDate(product.lead_time_days));
    }
  }, [product]);

  useEffect(() => {
    if (user && user.role === 'customer') {
      setCustomerName((prev) => prev || user.full_name || '');
      setCustomerOrg((prev) => prev || user.organization_name || '');
      setCustomerPhone((prev) => prev || user.phone || '');
      setCustomerEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  const toggleCustomization = (opt: string) => {
    setSelectedCustomizations((prev) =>
      prev.includes(opt) ? prev.filter((item) => item !== opt) : [...prev, opt],
    );
  };

  const requestMutation = useMutation({
    mutationFn: () => {
      const customizationSummary = [
        selectedCustomizations.length > 0 ? `Options: ${selectedCustomizations.join(', ')}` : '',
        customNotes.trim(),
      ]
        .filter(Boolean)
        .join(' | ');

      return apiRequest<CustomerOrderRequestItem>('/api/customer/requests', {
        method: 'POST',
        body: JSON.stringify({
          product_id: product?.id,
          quantity: Number(quantity),
          customization_requirements: customizationSummary || null,
          delivery_location: deliveryLocation.trim(),
          preferred_delivery_date: preferredDate,
          customer_name: customerName.trim(),
          customer_organization: customerOrg.trim() || null,
          customer_phone: customerPhone.trim(),
          customer_email: customerEmail.trim(),
          additional_instructions: additionalInstructions.trim() || null,
        }),
      });
    },
    onSuccess: (created) => {
      setFormError(null);
      setSubmittedRequest(created);
      queryClient.invalidateQueries({ queryKey: ['customer-requests'] });
      queryClient.invalidateQueries({ queryKey: ['leader-customer-requests'] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Unable to submit order request.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!product) return;
    if (quantity < product.minimum_order_quantity) {
      setFormError(`Minimum order quantity for this item is ${product.minimum_order_quantity} ${product.unit}.`);
      return;
    }
    if (!deliveryLocation.trim() || !customerName.trim() || !customerPhone.trim() || !customerEmail.trim()) {
      setFormError('Please complete delivery location, contact name, phone number, and email.');
      return;
    }
    requestMutation.mutate();
  };

  const seededCustomerAccount = workspaceAccounts?.accounts.find((a) => a.role === 'customer');

  const handleSwitchToCustomer = async () => {
    if (!seededCustomerAccount) return;
    setSwitchingCustomer(true);
    setFormError(null);
    try {
      await switchAccount(seededCustomerAccount.user_id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to switch to customer account.');
    } finally {
      setSwitchingCustomer(false);
    }
  };

  const innerContent = isLoading ? (
    <div className="bg-white border border-[#E2E6E2] rounded-2xl p-8 text-sm text-[#526058]">
      {tUi("Loading product details...")}
    </div>
  ) : error || !product ? (
    <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Product not found.'} />
  ) : (
    <div className="space-y-6">
      <div>
        <Link
          to="/catalog"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C52] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{tUi("Back to Product Catalog")}</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Product Showcase & Specifications */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden">
            <div className="aspect-[4/3] bg-[#F5F2EB]">
              <img
                src={resolveProductImage(product.image_key)}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">
                  {product.category} · {product.product_code}
                </div>
                <h1 className="mt-1 text-2xl font-bold text-[#18221D] font-display">{product.name}</h1>
                <p className="mt-2 text-sm text-[#526058] leading-relaxed">{product.description}</p>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#EFF2EF]">
                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2]">
                  <div className="text-[11px] text-[#526058]">{tUi("Indicative Price")}</div>
                  <div className="text-base font-bold font-mono-num text-[#0F5C52] mt-0.5">
                    {formatINR(product.indicative_price)}
                  </div>
                  <div className="text-[11px] text-[#526058]">{tUi("per")} {product.unit}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2]">
                  <div className="text-[11px] text-[#526058]">{tUi("Minimum Order")}</div>
                  <div className="text-base font-bold font-mono-num text-[#18221D] mt-0.5">
                    {product.minimum_order_quantity}
                  </div>
                  <div className="text-[11px] text-[#526058]">{product.unit}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2]">
                  <div className="text-[11px] text-[#526058]">{tUi("Est. Lead Time")}</div>
                  <div className="text-base font-bold font-mono-num text-[#18221D] mt-0.5">
                    {product.lead_time_days} {tUi("days")}
                  </div>
                  <div className="text-[11px] text-[#526058]">{tUi("after quote approval")}</div>
                </div>
              </div>

              {product.customization_options.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-xs font-semibold text-[#18221D]">{tUi("Available Customization Options")}</div>
                  <div className="flex flex-wrap gap-2">
                    {product.customization_options.map((opt) => {
                      const active = selectedCustomizations.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => toggleCustomization(opt)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            active
                              ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                              : 'bg-[#FAF8F4] text-[#18221D] border-[#E2E6E2] hover:border-[#0F5C52]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#EFF2EF] flex flex-wrap items-center gap-4 text-xs text-[#526058]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#0F5C52]" />
                  <span>{tUi("Crafted by")} {product.group_name}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#0F5C52]" />
                  <span>{product.group_location}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Bulk Order Request Form */}
        <div className="lg:col-span-6 bg-white border border-[#E2E6E2] rounded-2xl p-6 space-y-4">
          <div className="border-b border-[#EFF2EF] pb-3">
            <h2 className="text-lg font-bold text-[#18221D] font-display">{tUi("Request Bulk Quotation")}</h2>
            <p className="text-xs text-[#526058] mt-1">
              {tUi("Submit your requirements below. Our SHG Group Leader reviews capacity and sends a formal quotation for your confirmation before production starts.")}
            </p>
          </div>

          {submittedRequest ? (
            <div className="p-5 rounded-xl bg-[#EEF7F0] border border-[#CFE6D4] space-y-3">
              <div className="flex items-center gap-2 text-[#15803D] font-bold text-base">
                <CheckCircle2 className="w-5 h-5" />
                <span>{tUi("Request Submitted (")}{submittedRequest.request_code})</span>
              </div>
              <p className="text-sm text-[#18221D]">
                {tUi("Your bulk order request for")}{' '}
                <strong className="font-mono-num">
                  {submittedRequest.quantity} {submittedRequest.unit}
                </strong>{' '}
                {tUi("of")} <strong>{submittedRequest.product_name}</strong> {tUi("has been sent to the SHG Group Leader for quotation review.")}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/customer')}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
                >
                  {tUi("Track in Customer Portal")}
                </button>
                <button
                  type="button"
                  onClick={() => setSubmittedRequest(null)}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-white border border-[#CFE6D4] rounded-lg"
                >
                  {tUi("Submit Another Request")}
                </button>
              </div>
            </div>
          ) : user?.role !== 'customer' ? (
            <div className="p-5 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#18221D]">
                <UserCheck className="w-4 h-4 text-[#0F5C52]" />
                <span>{tUi("Customer Account Required to Submit Request")}</span>
              </div>
              <p className="text-xs text-[#526058] leading-relaxed">
                {user
                  ? (tUi("You are currently signed in as ") + (user.full_name) + tUi(" (") + (user.role) + tUi("). Switch to a Customer account or register as a buyer to submit and track bulk order requests."))
                  : tUi("Sign in with a Customer account or create a buyer account to submit a bulk order request and receive formal quotations.")}
              </p>
              {formError && <AlertBanner tone="error" message={formError} />}
              <div className="flex flex-wrap gap-2.5 pt-1">
                {seededCustomerAccount && (
                  <button
                    type="button"
                    disabled={switchingCustomer}
                    onClick={() => void handleSwitchToCustomer()}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
                  >
                    {switchingCustomer
                      ? tUi("Switching...")
                      : (tUi("Use Buyer Account (") + (seededCustomerAccount.full_name) + tUi(")"))}
                  </button>
                )}
                <Link
                  to="/login?tab=customer"
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-white border border-[#DCE3DC] hover:bg-[#E8F3F1] rounded-lg inline-flex items-center"
                >
                  {tUi("Sign In / Create Buyer Account")}
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <AlertBanner tone="error" message={formError} />}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">
                    {tUi("Quantity (")}{product.unit}) *
                  </label>
                  <input
                    type="number"
                    min={product.minimum_order_quantity}
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    required
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono-num border border-[#DCE3DC] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                  />
                  <div className="mt-1 text-[11px] text-[#526058] font-mono-num">
                    {tUi("Min.")} {product.minimum_order_quantity} {tUi("· Est. total ~")}{' '}
                    {formatINR(Number(quantity || 0) * product.indicative_price)}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">
                    {tUi("Preferred Delivery Date *")}
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-[#526058] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      value={preferredDate}
                      onChange={(e) => setPreferredDate(e.target.value)}
                      required
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm font-mono-num border border-[#DCE3DC] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#18221D] mb-1">
                  {tUi("Delivery Location (City / Address) *")}
                </label>
                <input
                  type="text"
                  value={deliveryLocation}
                  onChange={(e) => setDeliveryLocation(e.target.value)}
                  placeholder={tUi("e.g., Banjara Hills, Hyderabad, Telangana")}
                  required
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#18221D] mb-1">
                  {tUi("Customization & Packaging Details")}
                </label>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder={tUi("Logo placement, preferred print colors, bundle size...")}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">{tUi("Contact Name *")}</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    required
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">{tUi("Organization / Store")}</label>
                  <input
                    type="text"
                    value={customerOrg}
                    onChange={(e) => setCustomerOrg(e.target.value)}
                    placeholder={tUi("Optional business or NGO name")}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">{tUi("Phone Number *")}</label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    required
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#18221D] mb-1">{tUi("Email Address *")}</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    required
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#18221D] mb-1">
                  {tUi("Additional Instructions")}
                </label>
                <textarea
                  rows={2}
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value)}
                  placeholder={tUi("Any delivery window notes, sample requests, or inspection requirements...")}
                  className="w-full px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg"
                />
              </div>

              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] text-xs text-[#526058] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0F5C52] shrink-0" />
                <span>
                  {tUi("Orders are confirmed only after you review and accept the formal quotation issued by the SHG Group Leader.")}
                </span>
              </div>

              <button
                type="submit"
                disabled={requestMutation.isPending || product.availability_status === 'unavailable'}
                className="w-full min-h-[46px] px-5 py-2.5 text-sm font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2"
              >
                <Package className="w-4 h-4" />
                <span>
                  {requestMutation.isPending
                    ? tUi("Submitting Request...")
                    : product.availability_status === 'unavailable'
                    ? tUi("Currently Unavailable")
                    : tUi("Submit Bulk Order Request")}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  if (user) {
    return innerContent;
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#18221D]">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E2E6E2]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F5C52] text-white flex items-center justify-center font-bold text-sm font-display">
              {tUi("S")}
            </span>
            <span className="text-lg font-bold tracking-tight text-[#0F5C52] font-display whitespace-nowrap">
              {tUi("SahayakSHG")}
            </span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link to="/catalog" className="text-[#0F5C52]">
              {tUi("Catalog")}
            </Link>
            <Link
              to="/login"
              className="px-4 py-2 text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
            >
              {tUi("Sign In")}
            </Link>
          </div>
        </div>
      </header>
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8">{innerContent}</main>
    </div>
  );
}
