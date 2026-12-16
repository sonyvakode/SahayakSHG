import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, LoadingRows, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import { formatDateTime } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface AuditItem {
  id: number;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  created_at: string;
}

export function AuditLogsPage() {
  const tUi = useUiText();
  const [entityType, setEntityType] = useState('all');
  const [actionSearch, setActionSearch] = useState('');

  const { data: logs, isLoading } = useQuery({
    queryKey: ['audit-logs', entityType, actionSearch],
    queryFn: () =>
      apiRequest<AuditItem[]>(
        `/api/audit-logs?entity_type=${encodeURIComponent(entityType)}&action=${encodeURIComponent(actionSearch)}`,
      ),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tUi("Append-Only Audit Logs")}
        subtitle={tUi("Immutable record of logins, order changes, allocations, quality inspections, payouts, and reconciliations.")}
      />

      <SurfaceCard>
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
          >
            <option value="all">{tUi("All Entities")}</option>
            <option value="user">{tUi("User / Auth")}</option>
            <option value="order">{tUi("Order")}</option>
            <option value="member">{tUi("Member")}</option>
            <option value="production_update">{tUi("Production")}</option>
            <option value="quality_inspection">{tUi("Quality")}</option>
            <option value="payout">{tUi("Payout")}</option>
            <option value="reconciliation">{tUi("Reconciliation")}</option>
          </select>
          <input
            value={actionSearch}
            onChange={(e) => setActionSearch(e.target.value)}
            placeholder={tUi("Filter by action (e.g., payout_approved)...")}
            className="min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md flex-1 max-w-sm"
          />
        </div>

        {isLoading ? (
          <LoadingRows rows={6} />
        ) : !logs || logs.length === 0 ? (
          <EmptyState title={tUi("No audit log entries match your filter")} description="Important system actions are recorded here automatically." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE3DC] text-[#526058] font-semibold">
                  <th className="py-2.5 pr-3">{tUi("Timestamp")}</th>
                  <th className="py-2.5 px-3">{tUi("Actor")}</th>
                  <th className="py-2.5 px-3">{tUi("Action")}</th>
                  <th className="py-2.5 px-3">{tUi("Entity")}</th>
                  <th className="py-2.5 pl-3">{tUi("State Change")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2EE]">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-mono-num whitespace-nowrap text-[#526058]">
                      {formatDateTime(l.created_at)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#18221D]">{l.user_name}</td>
                    <td className="py-2.5 px-3 font-mono-num font-semibold text-[#0F5C52]">{l.action}</td>
                    <td className="py-2.5 px-3 font-mono-num">
                      {l.entity_type} #{l.entity_id}
                    </td>
                    <td className="py-2.5 pl-3 font-mono-num text-[#526058] max-w-md truncate">
                      {l.new_state ? JSON.stringify(l.new_state) : l.previous_state ? JSON.stringify(l.previous_state) : '—'}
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
