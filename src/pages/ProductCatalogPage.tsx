import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin, Package, Search, ShoppingBag } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { ProductAvailabilityStatus, ProductItem } from '../types';
import { formatINR } from '../utils/format';
import { resolveProductImage } from '../utils/productImages';
import { useUiText } from '../i18n/useUiText';
import { LanguageSelector } from '../components/LanguageSelector';

const AVAILABILITY_LABELS: Record<ProductAvailabilityStatus, { label: string; cls: string }> = {
  available: { label: 'Available', cls: 'bg-[#EEF7F0] text-[#15803D] border-[#CFE6D4]' },
  made_to_order: { label: 'Made to Order', cls: 'bg-[#E8F3F1] text-[#0F5C52] border-[#CFE6D4]' },
  limited_capacity: { label: 'Limited Capacity', cls: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]' },
  unavailable: { label: 'Unavailable', cls: 'bg-[#F3F4F6] text-[#526058] border-[#E2E6E2]' },
};

export function ProductCatalogPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const [category, setCategory] = useState('all');
  const [availability, setAvailability] = useState('all');
  const [search, setSearch] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-catalog', category, availability, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (category !== 'all') params.set('category', category);
      if (availability !== 'all') params.set('availability', availability);
      if (search.trim()) params.set('search', search.trim());
      return apiRequest<{
        group_name: string;
        group_location: string;
        categories: string[];
        items: ProductItem[];
      }>(`/api/catalog/products?${params.toString()}`);
    },
  });

  const items = data?.items || [];
  const categories = data?.categories || [];

  const content = (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E2E6E2]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{data?.group_name || "Sakhi Women's Self-Help Group"}</span>
            {data?.group_location && (
              <span className="inline-flex items-center gap-1 text-[#526058] font-normal normal-case">
                · <MapPin className="w-3 h-3" /> {data.group_location}
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#18221D] font-display">
            {tUi("Handcrafted Bulk Product Catalog")}
          </h1>
          <p className="text-sm text-[#526058] max-w-2xl">
            {tUi("Browse verified artisanal goods produced by our women's Self-Help Group. Request a formal quotation with custom quantities, branding, and delivery timelines.")}
          </p>
        </div>

        {user?.role === 'customer' ? (
          <Link
            to="/customer"
            className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg inline-flex items-center gap-1.5 shrink-0"
          >
            <span>{tUi("My Requests & Orders")}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        ) : !user ? (
          <Link
            to="/login"
            className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg inline-flex items-center gap-1.5 shrink-0"
          >
            <span>{tUi("Customer Sign In / Register")}</span>
          </Link>
        ) : null}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-[#E2E6E2] rounded-xl p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#526058] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tUi("Search cotton tote bags, cushion covers, jute pouches...")}
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={tUi("Filter by category")}
            className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg text-[#18221D]"
          >
            <option value="all">{tUi("All Categories")}</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
            aria-label={tUi("Filter by availability")}
            className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg text-[#18221D]"
          >
            <option value="all">{tUi("All Availability")}</option>
            <option value="available">{tUi("Available")}</option>
            <option value="made_to_order">{tUi("Made to Order")}</option>
            <option value="limited_capacity">{tUi("Limited Capacity")}</option>
          </select>
        </div>
      </div>

      {/* Catalog Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-[#EFECE4]" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 bg-[#EFECE4] rounded w-2/3" />
                <div className="h-3 bg-[#EFECE4] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-sm text-[#B91C1C]">
          {error instanceof Error ? error.message : tUi("Unable to load product catalog.")}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-[#E2E6E2] rounded-2xl p-10 text-center space-y-2">
          <Package className="w-8 h-8 text-[#526058] mx-auto" />
          <div className="text-base font-semibold text-[#18221D]">{tUi("No matching products found")}</div>
          <p className="text-sm text-[#526058]">{tUi("Try clearing your search or selecting another category.")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((product) => {
            const avail = AVAILABILITY_LABELS[product.availability_status] || AVAILABILITY_LABELS.available;
            return (
              <Link
                key={product.id}
                to={`/catalog/${product.id}`}
                className="group bg-white border border-[#E2E6E2] hover:border-[#0F5C52] rounded-2xl overflow-hidden flex flex-col transition-colors"
              >
                <div className="aspect-[4/3] bg-[#F5F2EB] overflow-hidden relative">
                  <img
                    src={resolveProductImage(product.image_key)}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#526058]">{product.category}</span>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${avail.cls}`}>
                        {tUi(avail.label)}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-[#18221D] group-hover:text-[#0F5C52] transition-colors">
                      {product.name}
                    </h2>
                    <p className="text-xs text-[#526058] line-clamp-2 leading-relaxed">
                      {product.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#EFF2EF] flex items-center justify-between gap-2">
                    <div>
                      <div className="text-base font-bold font-mono-num text-[#0F5C52]">
                        {formatINR(product.indicative_price)}{' '}
                        <span className="text-xs font-normal text-[#526058]">/ {product.unit}</span>
                      </div>
                      <div className="text-[11px] text-[#526058] font-mono-num">
                        {tUi("Min.")} {product.minimum_order_quantity} {product.unit} · {product.lead_time_days}{tUi("d lead time")}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[#0F5C52] inline-flex items-center gap-1 shrink-0">
                      <span>{tUi("Request Quote")}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );

  // If signed in, AppLayout wraps it via route; if unauthenticated, show clean public header
  if (user) {
    return content;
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
            <LanguageSelector className="min-h-[38px] px-2.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-lg" />
            <Link to="/" className="text-[#526058] hover:text-[#0F5C52]">
              {tUi("Home")}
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
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8">{content}</main>
    </div>
  );
}
