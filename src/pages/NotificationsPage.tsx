import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { EmptyState, LoadingRows, PageHeader, StatusLabel, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import { formatDateTime } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  is_read: boolean;
  created_at: string;
}

export function NotificationsPage() {
  const tUi = useUiText();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState('all');

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', category],
    queryFn: () =>
      apiRequest<{ unread_count: number; items: NotificationItem[] }>(
        `/api/notifications?category=${encodeURIComponent(category)}`,
      ),
  });

  const markOneMutation = useMutation({
    mutationFn: (id: number) => apiRequest(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiRequest('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Notifications")}
        subtitle={(tUi("Unread notifications: ") + (data?.unread_count ?? 0))}
        actions={
          <button
            type="button"
            onClick={() => markAllMutation.mutate()}
            disabled={!data?.unread_count || markAllMutation.isPending}
            className="min-h-[40px] px-4 py-2 text-sm font-medium bg-[#EEF4EF] text-[#0F5C52] border border-[#DCE3DC] rounded-md flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCheck className="w-4 h-4" />
            <span>{tUi("Mark All Read")}</span>
          </button>
        }
      />

      <SurfaceCard>
        <div className="flex flex-wrap gap-1 p-1 bg-[#FAF8F4] border border-[#DCE3DC] rounded-md mb-4 w-fit">
          {['all', 'allocation', 'production', 'quality', 'payout', 'risk_alert'].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded capitalize ${
                category === cat ? 'bg-[#0F5C52] text-white' : 'text-[#526058]'
              }`}
            >
              {cat.replace('_', ' ')}
            </button>
          ))}
        </div>

        {isLoading ? (
          <LoadingRows rows={4} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title={tUi("No notifications")} description="Alerts for assignments, quality reviews, risk warnings, and payouts appear here." />
        ) : (
          <div className="divide-y divide-[#EEF2EE]">
            {data.items.map((n) => (
              <div
                key={n.id}
                className={`py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  n.is_read ? 'opacity-75' : ''
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#18221D]">{tUi(n.title)}</span>
                    <StatusLabel status={n.is_read ? 'reviewed' : 'pending'} />
                  </div>
                  <p className="text-sm text-[#526058] mt-0.5">{tUi(n.message)}</p>
                  <div className="text-xs font-mono-num text-[#526058] mt-1">{formatDateTime(n.created_at)}</div>
                </div>
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => markOneMutation.mutate(n.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#EEF4EF] border border-[#DCE3DC] rounded shrink-0"
                  >
                    {tUi("Mark Read")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
