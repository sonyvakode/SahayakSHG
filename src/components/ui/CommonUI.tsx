import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatStatusLabel, getStatusTone } from '../../utils/format';
import { translateUiCopy } from '../../i18n/translations';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const { language } = useLanguage();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E2E6E2] pb-4 mb-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18221D]">{translateUiCopy(language, title)}</h1>
        {subtitle && <p className="mt-1 text-sm text-[#526058]">{translateUiCopy(language, subtitle)}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function SurfaceCard({
  children,
  className = '',
  title,
  subtitle,
  action,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  const { language } = useLanguage();
  return (
    <section className={`bg-white border border-[#E2E6E2] rounded-xl p-5 ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4 pb-3 border-b border-[#EFF2EF]">
          <div>
            {title && <h2 className="text-base font-semibold text-[#18221D]">{translateUiCopy(language, title)}</h2>}
            {subtitle && <p className="text-xs text-[#526058] mt-0.5">{translateUiCopy(language, subtitle)}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatMetric({
  label,
  value,
  subtext,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  tone?: 'neutral' | 'nominal' | 'warning' | 'danger' | 'lavender';
}) {
  const { language } = useLanguage();
  const toneText =
    tone === 'nominal'
      ? 'text-[#15803D]'
      : tone === 'warning'
      ? 'text-[#C2410C]'
      : tone === 'danger'
      ? 'text-[#B91C1C]'
      : tone === 'lavender'
      ? 'text-[#3B2F63]'
      : 'text-[#18221D]';

  const cardBg =
    tone === 'lavender'
      ? 'bg-[#F3F0FF] border-[#DDD6FE]'
      : 'bg-white border-[#E2E6E2]';

  return (
    <div className={`border rounded-xl p-4 ${cardBg}`}>
      <div className="text-xs font-medium text-[#526058]">{translateUiCopy(language, label)}</div>
      <div className={`mt-1.5 text-2xl font-bold font-mono-num tabular-nums ${toneText}`}>
        {value}
      </div>
      {subtext && <div className="mt-1 text-xs text-[#526058]">{translateUiCopy(language, subtext)}</div>}
    </div>
  );
}

export function MemberAvatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : (parts[0]?.slice(0, 2) || 'SH').toUpperCase();

  const sizeClass =
    size === 'lg'
      ? 'w-14 h-14 text-lg'
      : size === 'sm'
      ? 'w-9 h-9 text-xs'
      : 'w-11 h-11 text-sm';

  return (
    <div
      className={`${sizeClass} rounded-full bg-[#F3F0FF] border border-[#DDD6FE] text-[#3B2F63] font-bold flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

export function StatusLabel({ status }: { status: string }) {
  const { language } = useLanguage();
  const tone = getStatusTone(status);
  const classes =
    tone === 'nominal'
      ? 'text-[#15803D] bg-[#EEF7F0] border-[#CFE6D4]'
      : tone === 'warning'
      ? 'text-[#C2410C] bg-[#FFF7ED] border-[#FED7AA]'
      : tone === 'danger'
      ? 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
      : 'text-[#3B2F63] bg-[#F3F0FF] border-[#DDD6FE]';

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${classes}`}
    >
      {translateUiCopy(language, formatStatusLabel(status))}
    </span>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  message,
  action,
}: {
  tone?: 'info' | 'error' | 'success' | 'warning';
  title?: string;
  message: string;
  action?: React.ReactNode;
}) {
  const { language } = useLanguage();
  const styles =
    tone === 'error'
      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
      : tone === 'success'
      ? 'bg-[#EEF7F0] border-[#CFE6D4] text-[#14532D]'
      : tone === 'warning'
      ? 'bg-[#FFF7ED] border-[#FED7AA] text-[#9A3412]'
      : 'bg-[#F3F0FF] border-[#DDD6FE] text-[#3B2F63]';

  const Icon = tone === 'error' || tone === 'warning' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${styles}`} role="alert">
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          {title && <div className="font-semibold">{translateUiCopy(language, title)}</div>}
          <div>{translateUiCopy(language, message)}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  const { language } = useLanguage();
  return (
    <div className="bg-white border border-[#E2E6E2] rounded-xl p-8 text-center">
      <h3 className="text-base font-semibold text-[#18221D]">{translateUiCopy(language, title)}</h3>
      <p className="mt-1.5 text-sm text-[#526058] max-w-md mx-auto">{translateUiCopy(language, description)}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  const { language } = useLanguage();
  return (
    <div className="space-y-3" aria-busy="true" aria-label={translateUiCopy(language, 'Loading')}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-11 bg-[#EFF2EF] rounded-lg animate-pulse" />
      ))}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  busy = false,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  const { language } = useLanguage();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="bg-white border border-[#E2E6E2] rounded-xl max-w-md w-full p-6 shadow-lg">
        <h3 className="text-lg font-semibold text-[#18221D]">{translateUiCopy(language, title)}</h3>
        <p className="mt-2 text-sm text-[#526058]">{translateUiCopy(language, message)}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#18221D] bg-[#E8F3F1] hover:bg-[#D7EAE6] rounded-lg transition-colors whitespace-nowrap"
          >
            {translateUiCopy(language, 'Cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {translateUiCopy(language, busy ? 'Processing...' : confirmLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}
