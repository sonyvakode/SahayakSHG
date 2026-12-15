import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider, syncFirebaseUserProfile } from '../firebase';
import {
  ApiError,
  apiRequest,
  registerTokenRefreshHandler,
  registerUnauthorizedHandler,
  setInMemoryToken,
} from '../services/api';
import type { BootstrapStatus, LanguageCode, UserProfile } from '../types';

export interface GoogleLoginOptions {
  accountType?: 'auto' | 'member' | 'customer' | 'leader';
  organization_name?: string;
  phone?: string;
  preferred_language?: LanguageCode;
  group_name?: string;
  village_or_city?: string;
  district?: string;
  state?: string;
  group_id?: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  authReady: boolean;
  bootstrapStatus: BootstrapStatus | null;
  backendUnavailable: boolean;
  backendEndpointMissing: boolean;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (options?: GoogleLoginOptions) => Promise<UserProfile>;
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
  registerLeader: (payload: {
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
    group_id?: number;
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

function formatFirebaseAuthError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code?: unknown }).code || '');
    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'Google sign-in popup was closed before finishing. Please try again.';
      case 'auth/cancelled-popup-request':
        return 'Google sign-in was cancelled. Please click the button again.';
      case 'auth/popup-blocked':
        return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
      case 'auth/unauthorized-domain': {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        return `Google sign-in is not yet authorized for "${host}". Add this domain under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
      }
      case 'auth/network-request-failed':
        return 'Network error during Google sign-in. Check your connection and try again.';
      case 'auth/account-exists-with-different-credential':
        return 'An account already exists with this email using a different sign-in method.';
      default:
        break;
    }
  }
  return error instanceof Error ? error.message : 'Google sign-in failed. Please try again.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [backendEndpointMissing, setBackendEndpointMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const googleAuthInFlightRef = useRef(false);
  const queryClient = useQueryClient();

  const exchangeFirebaseToken = useCallback(
    async (idToken: string, options?: GoogleLoginOptions): Promise<UserProfile> => {
      const res = await apiRequest<{ access_token: string; user: UserProfile; created?: boolean }>(
        '/api/auth/firebase',
        {
          method: 'POST',
          body: JSON.stringify({
            id_token: idToken,
            account_type: options?.accountType ?? 'auto',
            organization_name: options?.organization_name || undefined,
            phone: options?.phone || undefined,
            preferred_language: options?.preferred_language ?? 'en',
            group_name: options?.group_name || undefined,
            village_or_city: options?.village_or_city || undefined,
            district: options?.district || undefined,
            state: options?.state || undefined,
            group_id: options?.group_id ?? undefined,
          }),
        },
      );
      setInMemoryToken(res.access_token);
      setUser(res.user);
      setBackendUnavailable(false);
      return res.user;
    },
    [],
  );

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      await auth.authStateReady();
      const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(bs);
      setBackendUnavailable(false);
      setBackendEndpointMissing(false);

      let authenticatedUser: UserProfile | null = null;
      if (bs.initialized || bs.has_demo_data) {
        try {
          authenticatedUser = await apiRequest<UserProfile>('/api/auth/me');
        } catch {
          authenticatedUser = null;
        }
      }

      if (!authenticatedUser && auth.currentUser?.emailVerified && !googleAuthInFlightRef.current) {
        try {
          const idToken = await auth.currentUser.getIdToken();
          authenticatedUser = await exchangeFirebaseToken(idToken, { accountType: 'auto' });
          const refreshedBs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
          setBootstrapStatus(refreshedBs);
        } catch {
          authenticatedUser = null;
          setInMemoryToken(null);
        }
      } else if (!authenticatedUser) {
        setInMemoryToken(null);
      }

      setUser(authenticatedUser);
    } catch (err) {
      setBootstrapStatus(null);
      setBackendUnavailable(true);
      setBackendEndpointMissing(err instanceof ApiError && err.status === 404);
    } finally {
      setLoading(false);
    }
  }, [exchangeFirebaseToken]);

  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setUser(null);
      setInMemoryToken(null);
      queryClient.clear();
    });

    registerTokenRefreshHandler(async () => {
      if (!auth.currentUser?.emailVerified) return null;
      if (refreshPromiseRef.current) return refreshPromiseRef.current;

      refreshPromiseRef.current = (async () => {
        try {
          const idToken = await auth.currentUser!.getIdToken(true);
          const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/firebase', {
            method: 'POST',
            body: JSON.stringify({ id_token: idToken, account_type: 'auto' }),
          });
          setInMemoryToken(res.access_token);
          setUser(res.user);
          return res.access_token;
        } catch {
          return null;
        } finally {
          refreshPromiseRef.current = null;
        }
      })();

      return refreshPromiseRef.current;
    });

    const unsubscribe = onAuthStateChanged(auth, () => {
      setAuthReady(true);
    });

    void refreshSession();
    return () => {
      registerTokenRefreshHandler(null);
      unsubscribe();
    };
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

  const loginWithGoogle = async (options?: GoogleLoginOptions): Promise<UserProfile> => {
    googleAuthInFlightRef.current = true;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const profile = await exchangeFirebaseToken(idToken, options);
      try {
        await syncFirebaseUserProfile(profile);
      } catch (firestoreErr) {
        console.warn('Firestore profile sync warning:', firestoreErr);
      }
      const bs = await apiRequest<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(bs);
      queryClient.clear();
      return profile;
    } catch (error) {
      throw new Error(formatFirebaseAuthError(error));
    } finally {
      googleAuthInFlightRef.current = false;
    }
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error during logout
    }
    try {
      await signOut(auth);
    } catch {
      // ignore Firebase sign-out error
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

  const registerLeader: AuthContextValue['registerLeader'] = async (payload) => {
    const res = await apiRequest<{ access_token: string; user: UserProfile }>('/api/auth/register-leader', {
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
        authReady,
        bootstrapStatus,
        backendUnavailable,
        backendEndpointMissing,
        refreshSession,
        login,
        loginWithGoogle,
        logout,
        bootstrapLeader,
        registerLeader,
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
