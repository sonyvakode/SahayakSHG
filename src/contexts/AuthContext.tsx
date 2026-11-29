import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, registerUnauthorizedHandler, setInMemoryToken } from '../services/api';
import type { BootstrapStatus, LanguageCode, UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  bootstrapStatus: BootstrapStatus | null;
  backendUnavailable: boolean;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  bootstrapLeader: (payload: {
    group_name: string;
    village_or_city?: string;
    district?: string;
    state?: string;
    leader_name: string;
    email: string;
    phone?: string;
    password: string;
    preferred_language: LanguageCode;
  }) => Promise<UserProfile>;
  registerMember: (payload: {
    full_name: string;
    email: string;
    phone: string;
    password: string;
    preferred_language: LanguageCode;
    available_capacity?: number;
  }) => Promise<UserProfile>;
  registerCustomer: (payload: {
    full_name: string;
    organization_name?: string;
    email: string;
    phone: string;
    password: string;
    preferred_language: LanguageCode;
  }) => Promise<UserProfile>;
  seedDemoDataset: () => Promise<{ seeded: boolean; leader_email?: string; member_emails?: string[]; orders_created?: number }>;
  launchDemo: () => Promise<{ user: UserProfile; demo_order_id: number | null }>;
  switchAccount: (userId: number) => Promise<UserProfile>;
  resetDemo: () => Promise<{ demo_order_id: number | null }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(bs);
      setBackendUnavailable(false);
      if (bs.initialized || bs.has_demo_data) {
        try {
          const me = await apiRequest<UserProfile>('/api/auth/me');
          setUser(me);
        } catch {
          setUser(null);
          setInMemoryToken(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setBootstrapStatus(null);
      setBackendUnavailable(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setUser(null);
      setInMemoryToken(null);
      queryClient.clear();
    });
    refreshSession();
  }, [refreshSession, queryClient]);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    setBackendUnavailable(false);
    queryClient.clear();
    return res.user;
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error during logout
    }
    setInMemoryToken(null);
    setUser(null);
    queryClient.clear();
  };

  const bootstrapLeader: AuthContextValue['bootstrapLeader'] = async (payload) => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/bootstrap-leader', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
    setBootstrapStatus(bs);
    queryClient.clear();
    return res.user;
  };

  const registerMember: AuthContextValue['registerMember'] = async (payload) => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
    setBootstrapStatus(bs);
    queryClient.clear();
    return res.user;
  };

  const registerCustomer: AuthContextValue['registerCustomer'] = async (payload) => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/register-customer', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
    setBootstrapStatus(bs);
    queryClient.clear();
    return res.user;
  };

  const seedDemoDataset = async () => {
    const res = await apiRequest<{ seeded: boolean; leader_email?: string; member_emails?: string[]; orders_created?: number }>(
      '/api/system/seed-demo',
      { method: 'POST' },
    );
    const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
    setBootstrapStatus(bs);
    return res;
  };

  const launchDemo = async () => {
    const res = await apiRequest<{
      access_token: string;
      user: UserProfile;
      demo_order_id: number | null;
    }>('/api/system/open-workspace', { method: 'POST' });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    setBackendUnavailable(false);
    const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
    setBootstrapStatus(bs);
    queryClient.clear();
    return { user: res.user, demo_order_id: res.demo_order_id };
  };

  const switchAccount = async (userId: number): Promise<UserProfile> => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/switch-account', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
    setInMemoryToken(res.access_token);
    setUser(res.user);
    setBackendUnavailable(false);
    queryClient.clear();
    return res.user;
  };

  const resetDemo = async () => {
    const res = await apiRequest<{
      access_token?: string | null;
      user?: UserProfile | null;
      demo_order_id: number | null;
    }>('/api/system/reset-demo', { method: 'POST' });
    if (res.access_token && res.user) {
      setInMemoryToken(res.access_token);
      setUser(res.user);
    }
    queryClient.invalidateQueries();
    return { demo_order_id: res.demo_order_id };
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        bootstrapStatus,
        backendUnavailable,
        refreshSession,
        login,
        logout,
        bootstrapLeader,
        registerMember,
        registerCustomer,
        seedDemoDataset,
        launchDemo,
        switchAccount,
        resetDemo,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
