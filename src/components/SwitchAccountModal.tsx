import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, Shield, ShoppingBag, Users, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import type { WorkspaceAccount } from '../types';
import { LANGUAGE_LABELS } from '../utils/i18n';
import { MemberAvatar } from './ui/CommonUI';
import { useUiText } from '../i18n/useUiText';

interface SwitchAccountModalProps {
  open: boolean;
  onClose: () => void;
}

export function SwitchAccountModal({ open, onClose }: SwitchAccountModalProps) {
  const tUi = useUiText();
  const { user, switchAccount } = useAuth();
  const navigate = useNavigate();
  const [switchingId, setSwitchingId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['public-workspace-accounts'],
    queryFn: () =>
      apiRequest<{ group_name: string; accounts: WorkspaceAccount[] }>('/api/public/workspace-accounts'),
    enabled: open,
  });

  if (!open) return null;

  const handleSelectAccount = async (account: WorkspaceAccount) => {
    setErrorMsg(null);
    setSwitchingId(account.user_id);
    try {
      const switchedUser = await switchAccount(account.user_id);
      onClose();
      navigate(
        switchedUser.role === 'leader'
          ? '/dashboard'
          : switchedUser.role === 'customer'
          ? '/customer'
          : '/member-portal'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch account.');
    } finally {
      setSwitchingId(null);
    }
  };

  const accounts = data?.accounts || [];
  const leaderAccount = accounts.find((a) => a.role === 'leader');
  const memberAccounts = accounts.filter((a) => a.role === 'member');
  const customerAccounts = accounts.filter((a) => a.role === 'customer');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="switch-account-title"
        className="relative z-10 w-full max-w-2xl bg-[#FAF8F4] border border-[#E2E6E2] rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="bg-white px-5 py-4 border-b border-[#E2E6E2] flex items-center justify-between gap-3">
          <div>
            <h2 id="switch-account-title" className="text-lg font-bold text-[#18221D] font-display">
              {tUi("Switch Account")}
            </h2>
            <p className="text-xs text-[#526058]">
              {data?.group_name || "Sakhi Women's Self-Help Group"} {tUi("· Select Leader, Member, or Buyer view")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tUi("Close account switcher")}
            className="p-2 rounded-lg text-[#526058] hover:bg-[#E8F3F1] hover:text-[#0F5C52] min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {errorMsg}
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-white border border-[#E2E6E2] animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {leaderAccount && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">
                    <Shield className="w-3.5 h-3.5" />
                    <span>{tUi("Group Leader Account")}</span>
                  </div>
                  <button
                    type="button"
                    disabled={switchingId !== null}
                    onClick={() => void handleSelectAccount(leaderAccount)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                      user?.id === leaderAccount.user_id
                        ? 'bg-[#E8F3F1] border-[#0F5C52]'
                        : 'bg-white border-[#E2E6E2] hover:border-[#0F5C52]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MemberAvatar name={leaderAccount.full_name} />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[#18221D] truncate">
                          {leaderAccount.full_name}
                        </div>
                        <div className="text-xs text-[#526058]">
                          {tUi("SHG Group Leader · Full workspace management (orders, allocation, quality, payouts)")}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      {switchingId === leaderAccount.user_id ? (
                        <span className="text-xs font-semibold text-[#0F5C52]">{tUi("Switching...")}</span>
                      ) : user?.id === leaderAccount.user_id ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5C52]">
                          <Check className="w-4 h-4" />
                          {tUi("Active")}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-[#0F5C52]">{tUi("Open Leader View")}</span>
                      )}
                    </div>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#3B2F63]">
                  <Users className="w-3.5 h-3.5" />
                  <span>{tUi("Individual Worker Accounts (")}{memberAccounts.length})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {memberAccounts.map((acc) => {
                    const isCurrent = user?.id === acc.user_id;
                    const isBusy = switchingId === acc.user_id;
                    return (
                      <button
                        key={acc.user_id}
                        type="button"
                        disabled={switchingId !== null}
                        onClick={() => void handleSelectAccount(acc)}
                        className={`text-left p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-2.5 ${
                          isCurrent
                            ? 'bg-[#E8F3F1] border-[#0F5C52]'
                            : 'bg-white border-[#E2E6E2] hover:border-[#0F5C52]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <MemberAvatar name={acc.full_name} size="sm" />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[#18221D] truncate">
                              {acc.full_name}
                            </div>
                            <div className="text-[11px] text-[#526058] truncate">
                              {acc.skills.join(' & ') || 'SHG Member'}
                            </div>
                            <div className="text-[11px] text-[#526058] mt-0.5 font-mono-num">
                              {acc.member_code} · {tUi(LANGUAGE_LABELS[acc.preferred_language] || acc.preferred_language)}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-[11px] font-semibold text-[#0F5C52]">
                          {isBusy ? tUi("Opening...") : isCurrent ? tUi("Active") : tUi("Switch")}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              {customerAccounts.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>{tUi("Customer / Buyer Account")}</span>
                  </div>
                  <div className="space-y-2">
                    {customerAccounts.map((acc) => {
                      const isCurrent = user?.id === acc.user_id;
                      const isBusy = switchingId === acc.user_id;
                      return (
                        <button
                          key={acc.user_id}
                          type="button"
                          disabled={switchingId !== null}
                          onClick={() => void handleSelectAccount(acc)}
                          className={`w-full text-left p-4 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                            isCurrent
                              ? 'bg-[#F3F0FF] border-[#3B2F63]'
                              : 'bg-white border-[#E2E6E2] hover:border-[#0F5C52]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-[#F3F0FF] border border-[#DDD6FE] text-[#3B2F63] flex items-center justify-center shrink-0">
                              <ShoppingBag className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-[#18221D] truncate">{acc.full_name}</div>
                              <div className="text-xs text-[#526058] truncate">
                                {acc.organization_name || 'Buyer Organization'} {tUi("· Browse catalog, request bulk quotes & track orders")}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-xs font-semibold text-[#3B2F63]">
                            {isBusy ? tUi("Switching...") : isCurrent ? tUi("Active") : tUi("Open Buyer Portal")}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-white px-5 py-3.5 border-t border-[#E2E6E2] flex flex-wrap items-center justify-between gap-2 text-xs">
          <Link to="/catalog" onClick={onClose} className="font-semibold text-[#0F5C52] hover:underline">
            {tUi("Browse Public Product Catalog →")}
          </Link>
          <Link
            to="/login"
            onClick={onClose}
            className="font-semibold text-[#0F5C52] hover:underline"
          >
            {tUi("Sign In / Create Account")}
          </Link>
        </div>
      </div>
    </div>
  );
}
