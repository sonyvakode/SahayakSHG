export function formatINR(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getStatusTone(status: string): 'nominal' | 'warning' | 'danger' | 'neutral' {
  const s = status.toLowerCase();
  if (['approved', 'completed', 'delivered', 'paid', 'reconciled', 'matched', 'low', 'reviewed'].includes(s)) {
    return 'nominal';
  }
  if (['awaiting_confirmation', 'in_production', 'quality_check', 'moderate', 'pending', 'submitted'].includes(s)) {
    return 'warning';
  }
  if (['high', 'cancelled', 'mismatch', 'rejected'].includes(s)) {
    return 'danger';
  }
  return 'neutral';
}
