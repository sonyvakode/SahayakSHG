import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  CheckSquare,
  ClipboardList,
  GitMerge,
  Home,
  Inbox,
  IndianRupee,
  LogOut,
  Menu,
  Mic,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  UserCircle,
  Users,
  Volume2,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { SwitchAccountModal } from '../components/SwitchAccountModal';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useOffline } from '../contexts/OfflineContext';
import { apiRequest } from '../services/api';
import type { LanguageCode } from '../types';
import { LANGUAGE_LABELS } from '../utils/i18n';
import { useUiText } from '../i18n/useUiText';

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<'leader' | 'member' | 'customer'>;
  matchPrefixes?: string[];
}

const NAV_ITEMS: NavItem[] = [
  // Simple workflow-first Leader navigation
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: Home, roles: ['leader'] },
  { to: '/customer-requests', labelKey: 'nav.customer_requests', icon: Inbox, roles: ['leader'] },
  { to: '/manage-products', labelKey: 'nav.manage_products', icon: ShoppingBag, roles: ['leader'] },
  { to: '/orders/voice', labelKey: 'nav.voice_order', icon: Mic, roles: ['leader'] },
  {
    to: '/allocations',
    labelKey: 'nav.allocation',
    icon: GitMerge,
    roles: ['leader'],
    matchPrefixes: ['/allocations', '/targets'],
  },
  {
    to: '/orders',
    labelKey: 'nav.orders',
    icon: ClipboardList,
    roles: ['leader'],
    matchPrefixes: ['/orders', '/pricing', '/risk', '/production', '/quality'],
  },
  {
    to: '/payouts',
    labelKey: 'nav.payouts',
    icon: Wallet,
    roles: ['leader'],
    matchPrefixes: ['/payouts', '/earnings', '/reconciliation'],
  },
  { to: '/member-earnings', labelKey: 'nav.member_earnings', icon: Volume2, roles: ['leader'] },
  {
    to: '/members',
    labelKey: 'nav.members',
    icon: Users,
    roles: ['leader'],
    matchPrefixes: ['/members'],
  },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, roles: ['leader'] },

  // Simplified Member Portal navigation
  { to: '/member-portal', labelKey: 'nav.member_portal', icon: Home, roles: ['member'] },
  { to: '/production', labelKey: 'nav.member_progress', icon: CheckSquare, roles: ['member'] },
  { to: '/my-earnings', labelKey: 'nav.member_my_earnings', icon: IndianRupee, roles: ['member'] },
  { to: '/member-earnings', labelKey: 'nav.member_earnings', icon: Volume2, roles: ['member'] },
  { to: '/notifications', labelKey: 'nav.notifications', icon: Bell, roles: ['member'] },
  { to: '/settings', labelKey: 'nav.member_profile', icon: UserCircle, roles: ['member'] },

  // Customer / Buyer Portal navigation (strictly isolated from internal member/earnings screens)
  {
    to: '/customer',
    labelKey: 'nav.customer_portal',
    icon: Package,
    roles: ['customer'],
    matchPrefixes: ['/customer'],
  },
  {
    to: '/catalog',
    labelKey: 'nav.catalog',
    icon: ShoppingBag,
    roles: ['customer'],
    matchPrefixes: ['/catalog'],
  },
  { to: '/notifications', labelKey: 'nav.notifications', icon: Bell, roles: ['customer'] },
  { to: '/settings', labelKey: 'nav.member_profile', icon: UserCircle, roles: ['customer'] },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const tUi = useUiText();
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const { isOnline, pendingQueue, syncing, lastSyncMessage, syncNow, clearSyncMessage } = useOffline();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const { data: notifData } = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: () => apiRequest<{ unread_count: number }>('/api/notifications?unread_only=true'),
    enabled: Boolean(user),
    refetchInterval: 30000,
  });

  if (!user) return <>{children}</>;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const unreadCount = notifData?.unread_count ?? 0;

  const mobileQuickLinks =
    user.role === 'customer'
      ? [
          { to: '/customer', label: t('nav.customer_portal'), icon: Package },
          { to: '/catalog', label: t('nav.catalog'), icon: ShoppingBag },
          { to: '/notifications', label: t('nav.notifications'), icon: Bell },
          { to: '/settings', label: t('nav.member_profile'), icon: UserCircle },
        ]
      : user.role === 'member'
      ? [
          { to: '/member-portal', label: t('nav.member_portal'), icon: Home },
          { to: '/production', label: t('nav.member_progress'), icon: CheckSquare },
          { to: '/member-earnings', label: t('nav.member_earnings'), icon: Volume2 },
          { to: '/settings', label: t('nav.member_profile'), icon: UserCircle },
        ]
      : [
          { to: '/dashboard', label: t('nav.dashboard'), icon: Home },
          { to: '/customer-requests', label: 'Quotes', icon: Inbox },
          { to: '/allocations', label: 'Allocate', icon: GitMerge },
          { to: '/payouts', label: t('nav.payouts'), icon: Wallet },
        ];

  const isNavItemActive = (item: NavItem) => {
    if (location.pathname === item.to) return true;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(p + '/'));
    }
    return item.to !== '/dashboard' && location.pathname.startsWith(item.to + '/');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-[#FAF8F4] text-[#18221D]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0D4A42] text-white border-r border-[#0B3D36]">
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <Link
            to="/"
            className="text-lg font-bold tracking-tight whitespace-nowrap font-display"
          >
            {t('app.name')}
          </Link>
        </div>

        <div className="px-5 py-3 border-b border-white/10 text-xs text-white/80">
          <div className="font-medium text-white truncate">
            {user.role === 'customer' ? user.organization_name || 'Buyer Account' : user.group_name || 'SHG Workspace'}
          </div>
          <div className="mt-0.5 truncate">
            {user.full_name} · {user.role === 'leader' ? tUi("Group Leader") : user.role === 'customer' ? tUi("Customer / Buyer") : tUi("Member")}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5" aria-label={tUi("Primary Navigation")}>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(item);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors min-h-[42px] ${
                  active ? 'bg-white text-[#0F5C52]' : 'text-white/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </span>
                {item.to === '/notifications' && unreadCount > 0 && (
                  <span className={`font-mono-num text-xs font-semibold ${active ? 'text-[#0F5C52]' : 'text-[#DDD6FE]'}`}>
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1">
          <button
            type="button"
            onClick={() => setSwitchOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-white/90 hover:bg-white/10 rounded-lg transition-colors min-h-[40px]"
          >
            <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{tUi("Switch Account")}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-white/90 hover:bg-white/10 rounded-lg transition-colors min-h-[40px]"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('action.sign_out')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-[#0D4A42] text-white flex flex-col h-full z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
              <Link to="/" onClick={() => setMobileOpen(false)} className="text-lg font-bold font-display">
                {t('app.name')}
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 text-white hover:bg-white/10 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label={tUi("Close menu")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-4 py-3 border-b border-white/10 text-xs text-white/80">
              <div className="font-medium text-white truncate">
                {user.role === 'customer' ? user.organization_name || 'Buyer Account' : user.group_name || 'SHG Workspace'}
              </div>
              <div className="mt-0.5 truncate">
                {user.full_name} · {user.role === 'leader' ? tUi("Group Leader") : user.role === 'customer' ? tUi("Customer / Buyer") : tUi("Member")}
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(item);
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium min-h-[42px] ${
                      active ? 'bg-white text-[#0F5C52]' : 'text-white/90 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{t(item.labelKey)}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setSwitchOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-white hover:bg-white/10 rounded-lg min-h-[42px]"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{tUi("Switch Account")}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-white hover:bg-white/10 rounded-lg min-h-[42px]"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('action.sign_out')}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#E2E6E2] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#18221D] hover:bg-[#E8F3F1] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label={tUi("Open navigation menu")}
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-[#18221D] truncate">
              {user.role === 'customer' ? user.organization_name || 'Buyer Portal' : user.group_name || 'SahayakSHG'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <label htmlFor="global-lang-select" className="sr-only">
              {tUi("Select Language")}
            </label>
            <select
              id="global-lang-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="h-9 px-2.5 text-xs font-medium bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg text-[#18221D] focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
            >
              {(Object.keys(LANGUAGE_LABELS) as LanguageCode[]).map((code) => (
                <option key={code} value={code}>
                  {tUi(LANGUAGE_LABELS[code])}
                </option>
              ))}
            </select>

            <Link
              to="/notifications"
              className="relative p-2 text-[#18221D] hover:bg-[#E8F3F1] rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5 text-xs font-medium min-h-[38px]"
              aria-label={tUi("Notifications")}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="font-mono-num text-xs font-semibold text-[#C2410C]">{unreadCount}</span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setSwitchOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg transition-colors whitespace-nowrap min-h-[38px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tUi("Switch Account")}</span>
            </button>

            <Link
              to="/settings"
              className="p-2 text-[#0F5C52] bg-[#F3F0FF] border border-[#DDD6FE] hover:bg-[#EDE9FE] rounded-lg transition-colors flex items-center justify-center min-h-[38px] min-w-[38px]"
              aria-label={tUi("Profile Settings")}
              title={user.full_name}
            >
              <UserCircle className="w-4 h-4 text-[#3B2F63]" />
            </Link>

            {user.role === 'leader' ? (
              <Link
                to="/orders/voice"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{t('nav.voice_order')}</span>
              </Link>
            ) : user.role === 'customer' ? (
              <Link
                to="/catalog"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{t('nav.catalog')}</span>
              </Link>
            ) : (
              <Link
                to="/member-earnings"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{t('action.listen_summary')}</span>
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1360px] w-full mx-auto space-y-4">
          {(!isOnline || pendingQueue.length > 0 || lastSyncMessage) && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                !isOnline
                  ? 'bg-[#FFF7ED] border-[#FED7AA] text-[#9A3412]'
                  : pendingQueue.length > 0
                  ? 'bg-[#F3F0FF] border-[#DDD6FE] text-[#3B2F63]'
                  : 'bg-[#EEF7F0] border-[#CFE6D4] text-[#15803D]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {!isOnline && <WifiOff className="w-4 h-4 shrink-0" />}
                <span>
                  {!isOnline
                    ? (tUi("Offline mode active · Cached pages remain readable. ") + (pendingQueue.length > 0
                          ? `${pendingQueue.length} update(s) queued to sync.`
                          : 'New production logs will queue locally.'))
                    : pendingQueue.length > 0
                    ? ((pendingQueue.length) + tUi(" offline production update(s) ready to sync."))
                    : lastSyncMessage
                    ? tUi(lastSyncMessage)
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isOnline && pendingQueue.length > 0 && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void syncNow()}
                    className="px-3 py-1.5 font-semibold text-white bg-[#0F5C52] rounded-lg hover:bg-[#0B463E] disabled:opacity-50"
                  >
                    {syncing ? tUi("Syncing...") : tUi("Sync Now")}
                  </button>
                )}
                {lastSyncMessage && pendingQueue.length === 0 && isOnline && (
                  <button
                    type="button"
                    onClick={clearSyncMessage}
                    className="px-2 py-1 font-semibold underline"
                  >
                    {tUi("Dismiss")}
                  </button>
                )}
              </div>
            </div>
          )}
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E2E6E2] grid grid-cols-4 h-16"
          aria-label={tUi("Mobile Quick Navigation")}
        >
          {mobileQuickLinks.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium px-1 truncate ${
                  active ? 'text-[#0F5C52] bg-[#E8F3F1]' : 'text-[#526058]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate max-w-full">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <SwitchAccountModal open={switchOpen} onClose={() => setSwitchOpen(false)} />
    </div>
  );
}
