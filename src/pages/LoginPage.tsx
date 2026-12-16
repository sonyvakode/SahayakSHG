import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, Lock, RefreshCw, Shield, ShoppingBag, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AlertBanner, MemberAvatar } from '../components/ui/CommonUI';
import { LanguageSelector } from '../components/LanguageSelector';
import { LanguageOptions } from '../components/LanguageOptions';
import { apiRequest } from '../services/api';
import type { LanguageCode, PublicSHGGroup, WorkspaceAccount } from '../types';
import { useUiText } from '../i18n/useUiText';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const setupSchema = z.object({
  group_name: z.string().min(2, 'SHG group name is required'),
  village_or_city: z.string().optional(),
  district: z.string().optional(),
  state: z.string().optional(),
  leader_name: z.string().min(2, 'Leader full name is required'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  preferred_language: z.enum(['en', 'hi', 'te', 'kn']),
});

const memberRegisterSchema = z.object({
  full_name: z.string().min(2, 'Full name is required'),
  phone: z.string().min(7, 'Phone number is required'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  preferred_language: z.enum(['en', 'hi', 'te', 'kn']),
  group_id: z.string().optional(),
});

const customerRegisterSchema = z.object({
  full_name: z.string().min(2, 'Full name is required'),
  organization_name: z.string().optional(),
  phone: z.string().min(7, 'Phone number is required'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  preferred_language: z.enum(['en', 'hi', 'te', 'kn']),
});

type LoginForm = z.infer<typeof loginSchema>;
type SetupForm = z.infer<typeof setupSchema>;
type MemberRegisterForm = z.infer<typeof memberRegisterSchema>;
type CustomerRegisterForm = z.infer<typeof customerRegisterSchema>;

export function LoginPage() {
  const tUi = useUiText();
  const {
    backendUnavailable,
    backendEndpointMissing,
    refreshSession,
    login,
    loginWithGoogle,
    registerLeader,
    registerMember,
    registerCustomer,
    launchDemo,
    switchAccount,
  } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [switchingUserId, setSwitchingUserId] = useState<number | null>(null);

  const { data: workspaceAccounts } = useQuery({
    queryKey: ['public-workspace-accounts'],
    queryFn: () =>
      apiRequest<{ group_name: string; accounts: WorkspaceAccount[] }>('/api/public/workspace-accounts'),
    enabled: !backendUnavailable,
  });

  const { data: shgGroups } = useQuery({
    queryKey: ['public-shg-groups'],
    queryFn: () => apiRequest<PublicSHGGroup[]>('/api/public/shg-groups'),
    enabled: !backendUnavailable,
  });

  const initialTab = searchParams.get('tab');
  const [mode, setMode] = useState<'login' | 'create'>(
    initialTab === 'customer' || initialTab === 'create' || initialTab === 'member' || initialTab === 'leader'
      ? 'create'
      : 'login',
  );
  const [createType, setCreateType] = useState<'member' | 'customer' | 'leader'>(
    initialTab === 'customer' ? 'customer' : initialTab === 'leader' ? 'leader' : 'member',
  );

  const getRoleDestination = (role: string) =>
    role === 'leader' ? '/dashboard' : role === 'customer' ? '/customer' : '/member-portal';

  useEffect(() => {
    if (backendUnavailable && !backendEndpointMissing) {
      const timer = setTimeout(() => {
        void refreshSession();
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [backendUnavailable, backendEndpointMissing, refreshSession]);

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const setupForm = useForm<SetupForm>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      group_name: '',
      village_or_city: '',
      district: '',
      state: '',
      leader_name: '',
      email: '',
      phone: '',
      password: '',
      preferred_language: 'en',
    },
  });

  const memberForm = useForm<MemberRegisterForm>({
    resolver: zodResolver(memberRegisterSchema),
    defaultValues: {
      full_name: '',
      phone: '',
      email: '',
      password: '',
      preferred_language: 'en',
      group_id: '',
    },
  });

  const customerForm = useForm<CustomerRegisterForm>({
    resolver: zodResolver(customerRegisterSchema),
    defaultValues: {
      full_name: '',
      organization_name: '',
      phone: '',
      email: '',
      password: '',
      preferred_language: 'en',
    },
  });

  const onLoginSubmit = async (values: LoginForm) => {
    setErrorMsg(null);
    try {
      const user = await login(values.email, values.password);
      navigate(getRoleDestination(user.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  const onSetupSubmit = async (values: SetupForm) => {
    setErrorMsg(null);
    try {
      await registerLeader({
        ...values,
        preferred_language: values.preferred_language as LanguageCode,
      });
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create SHG group and leader account.');
    }
  };

  const onMemberRegisterSubmit = async (values: MemberRegisterForm) => {
    setErrorMsg(null);
    try {
      const parsedGroupId = values.group_id ? Number(values.group_id) : undefined;
      await registerMember({
        full_name: values.full_name,
        phone: values.phone,
        email: values.email,
        password: values.password,
        preferred_language: values.preferred_language as LanguageCode,
        group_id: parsedGroupId && Number.isFinite(parsedGroupId) ? parsedGroupId : undefined,
      });
      navigate('/member-portal');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create account.');
    }
  };

  const onCustomerRegisterSubmit = async (values: CustomerRegisterForm) => {
    setErrorMsg(null);
    try {
      await registerCustomer({
        ...values,
        preferred_language: values.preferred_language as LanguageCode,
      });
      navigate('/customer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create buyer account.');
    }
  };

  const handleGoogleSignIn = async (accountType: 'auto' | 'member' | 'customer' | 'leader') => {
    setErrorMsg(null);
    if (accountType === 'leader') {
      const gName = (setupForm.getValues('group_name') || '').trim();
      if (gName.length < 2) {
        setupForm.setError('group_name', {
          type: 'manual',
          message: 'Enter your SHG Group Name below first before continuing with Google.',
        });
        setErrorMsg(tUi("Please enter your SHG Group Name below first, then click Continue with Google as SHG Leader."));
        return;
      }
    }

    setGoogleLoading(true);
    try {
      const selectedGroupId = memberForm.getValues('group_id')
        ? Number(memberForm.getValues('group_id'))
        : undefined;
      const signedInUser = await loginWithGoogle({
        accountType,
        group_name: accountType === 'leader' ? setupForm.getValues('group_name')?.trim() : undefined,
        village_or_city: accountType === 'leader' ? setupForm.getValues('village_or_city')?.trim() : undefined,
        state: accountType === 'leader' ? setupForm.getValues('state')?.trim() : undefined,
        preferred_language:
          accountType === 'leader'
            ? (setupForm.getValues('preferred_language') as LanguageCode)
            : accountType === 'member'
            ? (memberForm.getValues('preferred_language') as LanguageCode)
            : 'en',
        group_id: accountType === 'member' && selectedGroupId ? selectedGroupId : undefined,
      });
      navigate(getRoleDestination(signedInUser.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleOpenSakhiWorkspace = async () => {
    setErrorMsg(null);
    setOpeningWorkspace(true);
    try {
      const res = await launchDemo();
      navigate(getRoleDestination(res.user.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open workspace.');
    } finally {
      setOpeningWorkspace(false);
    }
  };

  const handleSwitchWorkspaceAccount = async (userId: number) => {
    setErrorMsg(null);
    setSwitchingUserId(userId);
    try {
      const switched = await switchAccount(userId);
      navigate(getRoleDestination(switched.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch account.');
    } finally {
      setSwitchingUserId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col justify-center px-4 py-10">
      <div className="max-w-md w-full mx-auto">
        <div className="mb-4 flex items-center justify-between gap-2">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C52] hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{tUi("Back to SahayakSHG Home")}</span>
          </Link>
          <div className="flex items-center gap-3">
            <LanguageSelector className="min-h-[38px] px-2.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-lg" />
            <Link to="/catalog" className="text-xs font-semibold text-[#0F5C52] hover:underline">
              {tUi("Browse Product Catalog →")}
            </Link>
          </div>
        </div>
        <div className="mb-6">
          <div className="text-xs font-medium text-[#526058]">{tUi("Women's Self-Help Group Operations")}</div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#0F5C52]">{tUi("SahayakSHG")}</h1>
          <p className="mt-1 text-sm text-[#526058]">
            {tUi("Order intake, fair work allocation, quality inspection, and transparent member earnings.")}
          </p>
        </div>

        <div className="mb-4 flex gap-1 p-1 bg-[#EEF4EF] border border-[#DCE3DC] rounded-lg">
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setMode('login');
            }}
            className={`flex-1 py-2.5 px-3 text-xs font-semibold rounded-md transition-colors ${
              mode === 'login' ? 'bg-white text-[#0F5C52] shadow-sm' : 'text-[#526058]'
            }`}
          >
            {tUi("Sign In")}
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setMode('create');
            }}
            className={`flex-1 py-2.5 px-3 text-xs font-semibold rounded-md transition-colors ${
              mode === 'create' ? 'bg-white text-[#0F5C52] shadow-sm' : 'text-[#526058]'
            }`}
          >
            {tUi("Create Account")}
          </button>
        </div>

        <div className="bg-white border border-[#DCE3DC] rounded-lg p-6">
          {backendUnavailable && (
            <div className="mb-4 space-y-2">
              <AlertBanner
                tone="warning"
                title={backendEndpointMissing ? tUi("Backend API Not Connected") : tUi("Connecting to Backend API")}
                message={
                  backendEndpointMissing
                    ? 'The FastAPI /api backend is not responding on this domain. Redeploy with Vercel Python functions (vercel.json + api/index.py) or set VITE_API_BASE_URL.'
                    : 'The FastAPI service is starting up. Retrying automatically...'
                }
              />
              <button
                type="button"
                onClick={() => refreshSession()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5C52] underline"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tUi("Retry Now")}</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4">
              <AlertBanner tone="error" message={errorMsg} />
            </div>
          )}

          {mode === 'login' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={googleLoading}
                onClick={() => void handleGoogleSignIn('auto')}
                className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-[#18221D] bg-white hover:bg-[#F5F7F5] border border-[#DCE3DC] rounded-md transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>{googleLoading ? tUi("Signing in with Google...") : tUi("Continue with Google")}</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E5ECE6]" />
                <span className="mx-3 text-[11px] font-medium text-[#526058]">{tUi("or sign in with email")}</span>
                <div className="flex-grow border-t border-[#E5ECE6]" />
              </div>

              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#18221D]">
                  <Lock className="w-4 h-4 text-[#0F5C52]" />
                  <span>{tUi("Sign In to Your Account")}</span>
                </div>

                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-[#18221D] mb-1">
                    {tUi("Email Address")}
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    {...loginForm.register('email')}
                    placeholder={tUi("name@example.org")}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                  />
                  {loginForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{tUi(loginForm.formState.errors.email.message ?? '')}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-[#18221D] mb-1">
                    {tUi("Password")}
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    {...loginForm.register('password')}
                    className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                  />
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{tUi(loginForm.formState.errors.password.message ?? '')}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting || googleLoading}
                  className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md transition-colors disabled:opacity-60"
                >
                  {loginForm.formState.isSubmitting ? tUi("Signing In...") : tUi("Sign In")}
                </button>

                <div className="text-center text-xs text-[#526058]">
                  {tUi("New to SahayakSHG?")}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMode('create');
                    }}
                    className="font-semibold text-[#0F5C52] hover:underline"
                  >
                    {tUi("Create an account")}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#FAF8F4] border border-[#DCE3DC] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setCreateType('member');
                  }}
                  className={`py-2 px-2 text-[11px] font-semibold rounded-md transition-colors ${
                    createType === 'member'
                      ? 'bg-[#0F5C52] text-white'
                      : 'text-[#526058] hover:text-[#18221D]'
                  }`}
                >
                  {tUi("SHG Member")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setCreateType('leader');
                  }}
                  className={`py-2 px-2 text-[11px] font-semibold rounded-md transition-colors ${
                    createType === 'leader'
                      ? 'bg-[#0F5C52] text-white'
                      : 'text-[#526058] hover:text-[#18221D]'
                  }`}
                >
                  {tUi("SHG Leader")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setCreateType('customer');
                  }}
                  className={`py-2 px-2 text-[11px] font-semibold rounded-md transition-colors ${
                    createType === 'customer'
                      ? 'bg-[#0F5C52] text-white'
                      : 'text-[#526058] hover:text-[#18221D]'
                  }`}
                >
                  {tUi("Customer / Buyer")}
                </button>
              </div>

              {createType === 'leader' && (
                <div className="p-3.5 bg-[#FAF8F4] border border-[#DCE3DC] rounded-lg space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0F5C52]">
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>{tUi("New SHG Group Details (required for Leader registration)")}</span>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("SHG Group Name *")}</label>
                    <input
                      {...setupForm.register('group_name')}
                      placeholder={tUi("e.g., Nari Shakti Mahila SHG")}
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#DCE3DC] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
                    />
                    {setupForm.formState.errors.group_name && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{tUi(setupForm.formState.errors.group_name.message ?? '')}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Village / City")}</label>
                      <input
                        {...setupForm.register('village_or_city')}
                        placeholder={tUi("e.g., Warangal")}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("State")}</label>
                      <input
                        {...setupForm.register('state')}
                        placeholder={tUi("e.g., Telangana")}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#DCE3DC] rounded-md"
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={googleLoading}
                onClick={() => void handleGoogleSignIn(createType)}
                className="w-full min-h-[42px] py-2 px-4 text-xs font-semibold text-[#18221D] bg-white hover:bg-[#F5F7F5] border border-[#DCE3DC] rounded-md transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>
                  {googleLoading
                    ? tUi("Connecting Google Account...")
                    : createType === 'customer'
                    ? tUi("Continue with Google as Buyer")
                    : createType === 'leader'
                    ? tUi("Continue with Google as SHG Leader")
                    : tUi("Continue with Google as SHG Member")}
                </span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-[#E5ECE6]" />
                <span className="mx-3 text-[11px] font-medium text-[#526058]">{tUi("or register with email")}</span>
                <div className="flex-grow border-t border-[#E5ECE6]" />
              </div>

              {createType === 'customer' ? (
                <form onSubmit={customerForm.handleSubmit(onCustomerRegisterSubmit)} className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#18221D]">
                    <ShoppingBag className="w-4 h-4 text-[#0F5C52]" />
                    <span>{tUi("Create Customer / Buyer Account")}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Full Name *")}</label>
                      <input
                        {...customerForm.register('full_name')}
                        placeholder={tUi("e.g., Priya Nair")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {customerForm.formState.errors.full_name && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(customerForm.formState.errors.full_name.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Organization / Store")}</label>
                      <input
                        {...customerForm.register('organization_name')}
                        placeholder={tUi("e.g., Green Craft Retail")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Phone Number *")}</label>
                      <input
                        {...customerForm.register('phone')}
                        placeholder={tUi("e.g., 9876543210")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {customerForm.formState.errors.phone && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(customerForm.formState.errors.phone.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Email Address *")}</label>
                      <input
                        type="email"
                        {...customerForm.register('email')}
                        placeholder={tUi("buyer@company.org")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {customerForm.formState.errors.email && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(customerForm.formState.errors.email.message ?? '')}</p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Password (min 8 chars) *")}</label>
                    <input
                      type="password"
                      {...customerForm.register('password')}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                    />
                    {customerForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{tUi(customerForm.formState.errors.password.message ?? '')}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={customerForm.formState.isSubmitting || googleLoading}
                    className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md transition-colors disabled:opacity-60"
                  >
                    {customerForm.formState.isSubmitting ? tUi("Creating Buyer Account...") : tUi("Create Buyer Account & Continue")}
                  </button>
                </form>
              ) : createType === 'leader' ? (
                <form onSubmit={setupForm.handleSubmit(onSetupSubmit)} className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#18221D]">
                    <UserPlus className="w-4 h-4 text-[#0F5C52]" />
                    <span>{tUi("Register SHG Leader Account")}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Leader Full Name *")}</label>
                      <input
                        {...setupForm.register('leader_name')}
                        placeholder={tUi("e.g., Sunita Devi")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {setupForm.formState.errors.leader_name && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(setupForm.formState.errors.leader_name.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Phone Number")}</label>
                      <input
                        {...setupForm.register('phone')}
                        placeholder={tUi("e.g., 9876543210")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Email *")}</label>
                      <input
                        type="email"
                        {...setupForm.register('email')}
                        placeholder={tUi("leader@example.org")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {setupForm.formState.errors.email && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(setupForm.formState.errors.email.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Language")}</label>
                      <select
                        {...setupForm.register('preferred_language')}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md bg-white"
                      >
                        <LanguageOptions />
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Password (min 8 chars) *")}</label>
                    <input
                      type="password"
                      {...setupForm.register('password')}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                    />
                    {setupForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{tUi(setupForm.formState.errors.password.message ?? '')}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={setupForm.formState.isSubmitting || googleLoading}
                    className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md transition-colors disabled:opacity-60"
                  >
                    {setupForm.formState.isSubmitting ? tUi("Creating Group...") : tUi("Create SHG Group & Sign In")}
                  </button>
                </form>
              ) : (
                <form onSubmit={memberForm.handleSubmit(onMemberRegisterSubmit)} className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#18221D]">
                    <UserPlus className="w-4 h-4 text-[#0F5C52]" />
                    <span>{tUi("Create SHG Member Account")}</span>
                  </div>

                  {shgGroups && shgGroups.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">
                        {tUi("SHG Group (optional — or your Leader can add you after signup)")}
                      </label>
                      <select
                        {...memberForm.register('group_id')}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md bg-white"
                      >
                        <option value="">{tUi("Default / Let my SHG Leader add me later")}</option>
                        {shgGroups.map((g) => (
                          <option key={g.id} value={String(g.id)}>
                            {g.name}
                            {g.village_or_city ? ` (${g.village_or_city})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Full Name *")}</label>
                      <input
                        {...memberForm.register('full_name')}
                        placeholder={tUi("e.g., Lakshmi Devi")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {memberForm.formState.errors.full_name && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(memberForm.formState.errors.full_name.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Phone Number *")}</label>
                      <input
                        {...memberForm.register('phone')}
                        placeholder={tUi("e.g., 9876543210")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {memberForm.formState.errors.phone && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(memberForm.formState.errors.phone.message ?? '')}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Email Address *")}</label>
                      <input
                        type="email"
                        {...memberForm.register('email')}
                        placeholder={tUi("name@example.org")}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                      />
                      {memberForm.formState.errors.email && (
                        <p className="mt-1 text-xs text-[#B91C1C]">{tUi(memberForm.formState.errors.email.message ?? '')}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Preferred Language")}</label>
                      <select
                        {...memberForm.register('preferred_language')}
                        className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md bg-white"
                      >
                        <LanguageOptions />
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Password (min 8 chars) *")}</label>
                    <input
                      type="password"
                      {...memberForm.register('password')}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-md"
                    />
                    {memberForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-[#B91C1C]">{tUi(memberForm.formState.errors.password.message ?? '')}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={memberForm.formState.isSubmitting || googleLoading}
                    className="w-full min-h-[44px] py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-md transition-colors disabled:opacity-60"
                  >
                    {memberForm.formState.isSubmitting ? tUi("Creating Account...") : tUi("Create Account & Sign In")}
                  </button>
                </form>
              )}
            </div>
          )}

          {!backendUnavailable && (
            <div className="mt-6 pt-5 border-t border-[#EEF2EE] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#18221D]">
                  {tUi("Switch Account ·")} {workspaceAccounts?.group_name || "Sakhi Women's Self-Help Group"}
                </div>
              </div>

              {workspaceAccounts && workspaceAccounts.accounts.length > 0 ? (
                <div className="space-y-2">
                  {workspaceAccounts.accounts
                    .filter((a) => a.role === 'leader')
                    .map((leaderAcc) => (
                      <button
                        key={leaderAcc.user_id}
                        type="button"
                        disabled={switchingUserId !== null}
                        onClick={() => void handleSwitchWorkspaceAccount(leaderAcc.user_id)}
                        className="w-full p-2.5 text-left bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Shield className="w-4 h-4 text-[#0F5C52] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#18221D] truncate">{leaderAcc.full_name}</div>
                            <div className="text-[11px] text-[#526058]">{tUi("Group Leader · Full Workspace")}</div>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-[#0F5C52] shrink-0">
                          {switchingUserId === leaderAcc.user_id ? tUi("Opening...") : tUi("Open")}
                        </span>
                      </button>
                    ))}

                  <div className="pt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#526058]">
                    <Users className="w-3.5 h-3.5 text-[#3B2F63]" />
                    <span>{tUi("Individual Worker Accounts")}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {workspaceAccounts.accounts
                      .filter((a) => a.role === 'member')
                      .map((mAcc) => (
                        <button
                          key={mAcc.user_id}
                          type="button"
                          disabled={switchingUserId !== null}
                          onClick={() => void handleSwitchWorkspaceAccount(mAcc.user_id)}
                          className="p-2 text-left bg-[#FAF8F4] hover:bg-[#E8F3F1] border border-[#E2E6E2] rounded-lg flex items-center gap-2 transition-colors"
                        >
                          <MemberAvatar name={mAcc.full_name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[#18221D] truncate">{mAcc.full_name}</div>
                            <div className="text-[10px] text-[#526058] truncate">
                              {mAcc.skills.join(', ') || 'Member'}
                            </div>
                          </div>
                        </button>
                      ))}
                  </div>

                  {workspaceAccounts.accounts.some((a) => a.role === 'customer') && (
                    <>
                      <div className="pt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#526058]">
                        <ShoppingBag className="w-3.5 h-3.5 text-[#0F5C52]" />
                        <span>{tUi("Customer / Buyer Portal")}</span>
                      </div>
                      {workspaceAccounts.accounts
                        .filter((a) => a.role === 'customer')
                        .map((custAcc) => (
                          <button
                            key={custAcc.user_id}
                            type="button"
                            disabled={switchingUserId !== null}
                            onClick={() => void handleSwitchWorkspaceAccount(custAcc.user_id)}
                            className="w-full p-2.5 text-left bg-[#F3F0FF] hover:bg-[#EAE4FF] border border-[#DDD6FE] rounded-lg flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ShoppingBag className="w-4 h-4 text-[#3B2F63] shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#18221D] truncate">{custAcc.full_name}</div>
                                <div className="text-[11px] text-[#526058] truncate">
                                  {custAcc.organization_name || 'Bulk Buyer Account'}
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold text-[#3B2F63] shrink-0">
                              {switchingUserId === custAcc.user_id ? tUi("Opening...") : tUi("Open Buyer View")}
                            </span>
                          </button>
                        ))}
                    </>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleOpenSakhiWorkspace()}
                  disabled={openingWorkspace}
                  className="w-full min-h-[42px] py-2 px-4 text-xs font-semibold text-[#0F5C52] bg-[#EEF4EF] hover:bg-[#DFE9E1] border border-[#DCE3DC] rounded-md transition-colors flex items-center justify-center gap-2"
                >
                  <span>{openingWorkspace ? tUi("Opening Workspace...") : tUi("Continue to Sakhi SHG Workspace")}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
