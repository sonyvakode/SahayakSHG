import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { OfflineProvider } from './contexts/OfflineContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppLayout } from './layouts/AppLayout';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrdersPage } from './pages/OrdersPage';
import { CreateOrderPage } from './pages/CreateOrderPage';
import { VoiceOrderPage } from './pages/VoiceOrderPage';
import { OrderDetailsPage } from './pages/OrderDetailsPage';
import { PricingPage } from './pages/PricingPage';
import { MembersPage } from './pages/MembersPage';
import { AddMemberPage } from './pages/AddMemberPage';
import { MemberDetailsPage } from './pages/MemberDetailsPage';
import { AllocationPage } from './pages/AllocationPage';
import { AssignTargetPage } from './pages/AssignTargetPage';
import { ProductionPage } from './pages/ProductionPage';
import { QualityPage } from './pages/QualityPage';
import { RiskPage } from './pages/RiskPage';
import { EarningsPage } from './pages/EarningsPage';
import { PayoutsPage } from './pages/PayoutsPage';
import { ReconciliationPage } from './pages/ReconciliationPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { SettingsPage } from './pages/SettingsPage';
import { MemberPortalPage } from './pages/MemberPortalPage';
import { MemberEarningsPage } from './pages/MemberEarningsPage';
import { ProductCatalogPage } from './pages/ProductCatalogPage';
import { ProductDetailsPage } from './pages/ProductDetailsPage';
import { CustomerPortalPage } from './pages/CustomerPortalPage';
import { LeaderRequestsPage } from './pages/LeaderRequestsPage';
import { ManageProductsPage } from './pages/ManageProductsPage';
import { useUiText } from './i18n/useUiText';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      retry: 1,
    },
  },
});

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: Array<'leader' | 'member' | 'customer'>;
}) {
  const tUi = useUiText();
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF8F4] text-sm text-[#526058]">
        {tUi('Loading SahayakSHG...')}
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const dest =
      user.role === 'leader' ? '/dashboard' : user.role === 'customer' ? '/customer' : '/member-portal';
    return <Navigate to={dest} replace />;
  }
  return <AppLayout>{children}</AppLayout>;
}

function OptionalAppShell({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return user ? <AppLayout>{children}</AppLayout> : <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <OfflineProvider>
        <AuthProvider>
          <LanguageProvider>
            <ErrorBoundary>
            <BrowserRouter>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/catalog" element={<OptionalAppShell><ProductCatalogPage /></OptionalAppShell>} />
              <Route path="/catalog/:id" element={<OptionalAppShell><ProductDetailsPage /></OptionalAppShell>} />

              {/* Customer / Buyer Routes */}
              <Route path="/customer" element={<ProtectedRoute allowedRoles={['customer']}><CustomerPortalPage /></ProtectedRoute>} />
              <Route path="/customer/orders/:orderId" element={<ProtectedRoute allowedRoles={['customer']}><CustomerPortalPage /></ProtectedRoute>} />

              {/* Leader Operational Routes */}
              <Route path="/dashboard" element={<ProtectedRoute allowedRoles={['leader']}><DashboardPage /></ProtectedRoute>} />
              <Route path="/customer-requests" element={<ProtectedRoute allowedRoles={['leader']}><LeaderRequestsPage /></ProtectedRoute>} />
              <Route path="/manage-products" element={<ProtectedRoute allowedRoles={['leader']}><ManageProductsPage /></ProtectedRoute>} />
              <Route path="/orders/new" element={<ProtectedRoute allowedRoles={['leader']}><CreateOrderPage /></ProtectedRoute>} />
              <Route path="/orders/voice" element={<ProtectedRoute allowedRoles={['leader']}><VoiceOrderPage /></ProtectedRoute>} />
              <Route path="/pricing" element={<ProtectedRoute allowedRoles={['leader']}><PricingPage /></ProtectedRoute>} />
              <Route path="/members" element={<ProtectedRoute allowedRoles={['leader']}><MembersPage /></ProtectedRoute>} />
              <Route path="/members/new" element={<ProtectedRoute allowedRoles={['leader']}><AddMemberPage /></ProtectedRoute>} />
              <Route path="/members/:id" element={<ProtectedRoute allowedRoles={['leader']}><MemberDetailsPage /></ProtectedRoute>} />
              <Route path="/allocations" element={<ProtectedRoute allowedRoles={['leader']}><AllocationPage /></ProtectedRoute>} />
              <Route path="/targets/assign" element={<ProtectedRoute allowedRoles={['leader']}><AssignTargetPage /></ProtectedRoute>} />
              <Route path="/risk" element={<ProtectedRoute allowedRoles={['leader']}><RiskPage /></ProtectedRoute>} />
              <Route path="/earnings" element={<ProtectedRoute allowedRoles={['leader']}><EarningsPage /></ProtectedRoute>} />
              <Route path="/payouts" element={<ProtectedRoute allowedRoles={['leader']}><PayoutsPage /></ProtectedRoute>} />
              <Route path="/reconciliation" element={<ProtectedRoute allowedRoles={['leader']}><ReconciliationPage /></ProtectedRoute>} />
              <Route path="/reports" element={<ProtectedRoute allowedRoles={['leader']}><ReportsPage /></ProtectedRoute>} />
              <Route path="/audit-logs" element={<ProtectedRoute allowedRoles={['leader']}><AuditLogsPage /></ProtectedRoute>} />

              {/* Shared Internal SHG Routes (Strictly blocked for customer accounts) */}
              <Route path="/orders" element={<ProtectedRoute allowedRoles={['leader', 'member']}><OrdersPage /></ProtectedRoute>} />
              <Route path="/orders/:id" element={<ProtectedRoute allowedRoles={['leader', 'member']}><OrderDetailsPage /></ProtectedRoute>} />
              <Route path="/production" element={<ProtectedRoute allowedRoles={['leader', 'member']}><ProductionPage /></ProtectedRoute>} />
              <Route path="/quality" element={<ProtectedRoute allowedRoles={['leader', 'member']}><QualityPage /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute allowedRoles={['leader', 'member', 'customer']}><NotificationsPage /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute allowedRoles={['leader', 'member', 'customer']}><SettingsPage /></ProtectedRoute>} />
              <Route path="/member-earnings" element={<ProtectedRoute allowedRoles={['leader', 'member']}><MemberEarningsPage initialTab="audio" /></ProtectedRoute>} />

              {/* Member-Focused Routes */}
              <Route path="/member-portal" element={<ProtectedRoute allowedRoles={['member']}><MemberPortalPage /></ProtectedRoute>} />
              <Route path="/my-earnings" element={<ProtectedRoute allowedRoles={['member']}><MemberEarningsPage initialTab="earnings" /></ProtectedRoute>} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </BrowserRouter>
            </ErrorBoundary>
          </LanguageProvider>
        </AuthProvider>
      </OfflineProvider>
    </QueryClientProvider>
  );
}
