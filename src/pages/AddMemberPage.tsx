import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, CheckCircle2, MailPlus, Plus, Search, UserPlus } from 'lucide-react';
import { AlertBanner, LoadingRows, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { MemberItem, RegisteredMemberCandidate } from '../types';
import { useUiText } from '../i18n/useUiText';
import { LanguageOptions } from '../components/LanguageOptions';

const addMemberSchema = z
  .object({
    full_name: z.string().min(2, 'Member name is required'),
    phone: z.string().min(7, 'Valid phone number is required'),
    preferred_language: z.enum(['en', 'hi', 'te', 'kn']),
    available_capacity: z.coerce.number().int().min(0, 'Capacity must be 0 or higher'),
    joined_date: z.string().min(1, 'Joining date is required'),
    is_available: z.boolean(),
    active_status: z.boolean(),
    create_login: z.boolean(),
    email: z.string().optional(),
    password: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.create_login) {
      if (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'Valid login email is required when portal login is enabled',
        });
      }
      if (!data.password || data.password.length < 8) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'Password must be at least 8 characters',
        });
      }
    }
  });

type AddMemberFormValues = z.infer<typeof addMemberSchema>;

export function AddMemberPage() {
  const tUi = useUiText();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [mode, setMode] = useState<'new' | 'registered'>('registered');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [directEmail, setDirectEmail] = useState('');
  const [selectedSkills, setSelectedSkills] = useState<string[]>(['Stitching', 'Finishing']);
  const [newSkillName, setNewSkillName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdMember, setCreatedMember] = useState<MemberItem | null>(null);

  const { data: skills } = useQuery({
    queryKey: ['skills'],
    queryFn: () => apiRequest<Array<{ id: number; name: string }>>('/api/skills'),
  });

  const { data: registeredCandidates, isLoading: loadingCandidates } = useQuery({
    queryKey: ['registered-member-candidates', candidateSearch],
    queryFn: () =>
      apiRequest<RegisteredMemberCandidate[]>(
        `/api/members/registered-candidates?search=${encodeURIComponent(candidateSearch)}`,
      ),
    enabled: mode === 'registered',
  });

  const addRegisteredMutation = useMutation({
    mutationFn: (payload: { user_id?: number; email?: string }) =>
      apiRequest<MemberItem>('/api/members/add-registered', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          skills: selectedSkills,
        }),
      }),
    onSuccess: (added) => {
      setErrorMsg(null);
      setCreatedMember(added);
      setDirectEmail('');
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['registered-member-candidates'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to add registered member.'),
  });

  const form = useForm<z.input<typeof addMemberSchema>, unknown, AddMemberFormValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: {
      full_name: '',
      phone: '',
      preferred_language: 'te',
      available_capacity: 120,
      joined_date: todayStr,
      is_available: true,
      active_status: true,
      create_login: false,
      email: '',
      password: '',
    },
  });

  const createLogin = form.watch('create_login');
  const isAvailable = form.watch('is_available');
  const activeStatus = form.watch('active_status');

  const createSkillMutation = useMutation({
    mutationFn: (name: string) =>
      apiRequest<{ id: number; name: string }>('/api/skills', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),
    onSuccess: (created) => {
      setNewSkillName('');
      setSelectedSkills((prev) => (prev.includes(created.name) ? prev : [...prev, created.name]));
      queryClient.invalidateQueries({ queryKey: ['skills'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to add skill'),
  });

  const onSubmit = async (values: AddMemberFormValues) => {
    setErrorMsg(null);
    try {
      const created = await apiRequest<MemberItem>('/api/members', {
        method: 'POST',
        body: JSON.stringify({
          full_name: values.full_name,
          phone: values.phone,
          preferred_language: values.preferred_language,
          available_capacity: values.available_capacity,
          joined_date: values.joined_date,
          is_available: values.is_available,
          active_status: values.active_status,
          create_login: values.create_login,
          email: values.create_login ? values.email?.trim() : null,
          password: values.create_login ? values.password : null,
          skills: selectedSkills,
        }),
      });
      setCreatedMember(created);
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      form.reset({
        full_name: '',
        phone: '',
        preferred_language: 'te',
        available_capacity: 120,
        joined_date: todayStr,
        is_available: true,
        active_status: true,
        create_login: false,
        email: '',
        password: '',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to onboard SHG member.');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <PageHeader
        title={tUi("Add New SHG Member")}
        subtitle={tUi("Onboard a group member with craft skills, capacity, availability, and language preference.")}
        actions={
          <Link
            to="/members"
            className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{tUi("Members Directory")}</span>
          </Link>
        }
      />

      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {createdMember && (
        <div className="bg-[#EEF7F0] border border-[#CFE6D4] rounded-xl p-5 space-y-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-[#15803D]">
                {createdMember.full_name} ({createdMember.member_code}{tUi(") added to SHG directory")}
              </div>
              <p className="text-xs text-[#18221D] mt-1">
                {tUi("Capacity:")} <strong className="font-mono-num">{createdMember.available_capacity}</strong> {tUi("units · Skills:")}{' '}
                {createdMember.skills.join(', ') || 'General'} ·{' '}
                {createdMember.active_status && createdMember.is_available
                  ? tUi("Eligible for AI work allocation & target assignment.")
                  : tUi("Saved as inactive/unavailable for now.")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => navigate(`/targets/assign?memberId=${createdMember.id}`)}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5"
            >
              <span>{tUi("Assign Work Target to")} {createdMember.full_name}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <Link
              to="/members"
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#18221D] bg-white border border-[#CFE6D4] rounded-lg flex items-center"
            >
              {tUi("View All Members")}
            </Link>
          </div>
        </div>
      )}

      <div className="flex gap-1.5 p-1 bg-[#EEF4EF] border border-[#DCE3DC] rounded-xl">
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setMode('registered');
          }}
          className={`flex-1 py-2.5 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
            mode === 'registered' ? 'bg-white text-[#0F5C52] shadow-sm' : 'text-[#526058]'
          }`}
        >
          <MailPlus className="w-4 h-4" />
          <span>{tUi("Add Already-Registered Member")}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setMode('new');
          }}
          className={`flex-1 py-2.5 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
            mode === 'new' ? 'bg-white text-[#0F5C52] shadow-sm' : 'text-[#526058]'
          }`}
        >
          <UserPlus className="w-4 h-4" />
          <span>{tUi("Create New Member Profile")}</span>
        </button>
      </div>

      {mode === 'registered' ? (
        <SurfaceCard
          title={tUi("Add Registered Member into Your SHG Group")}
          subtitle={tUi("Select a member who has already created an account, or enter her registered email address.")}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#18221D] mb-1">
                  {tUi("Search Registered Members")}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#526058] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder={tUi("Name, email, or phone...")}
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm border border-[#DCE3DC] rounded-lg bg-white"
                  />
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!directEmail.trim()) return;
                  addRegisteredMutation.mutate({ email: directEmail.trim() });
                }}
                className="flex items-end gap-2"
              >
                <div className="flex-1">
                  <label className="block text-xs font-medium text-[#18221D] mb-1">
                    {tUi("Or Add by Registered Email")}
                  </label>
                  <input
                    type="email"
                    value={directEmail}
                    onChange={(e) => setDirectEmail(e.target.value)}
                    placeholder={tUi("member@example.org")}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#DCE3DC] rounded-lg bg-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!directEmail.trim() || addRegisteredMutation.isPending}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-lg shrink-0"
                >
                  {addRegisteredMutation.isPending ? tUi("Adding...") : tUi("Add")}
                </button>
              </form>
            </div>

            {loadingCandidates ? (
              <LoadingRows rows={3} />
            ) : !registeredCandidates || registeredCandidates.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] text-xs text-[#526058]">
                {tUi("No unadded registered member accounts found matching your search. Members who register on the Sign In / Create Account page will appear here, or switch to \"Create New Member Profile\" to add someone offline.")}
              </div>
            ) : (
              <div className="space-y-2.5">
                {registeredCandidates.map((cand) => (
                  <div
                    key={cand.user_id}
                    className="p-3.5 bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#18221D]">{cand.full_name}</div>
                      <div className="text-xs text-[#526058]">
                        {cand.email} · {cand.phone}
                      </div>
                      <div className="text-[11px] text-[#526058] mt-0.5">
                        {tUi("Capacity:")} {cand.available_capacity} {tUi("units")}
                        {cand.skills.length > 0 ? (tUi(" · Skills: ") + (cand.skills.join(', '))) : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={cand.has_active_work || addRegisteredMutation.isPending}
                      onClick={() => addRegisteredMutation.mutate({ user_id: cand.user_id })}
                      className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-lg shrink-0"
                    >
                      {cand.has_active_work ? tUi("Active in Another Group") : tUi("Add to My Group")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SurfaceCard>
      ) : (
      <SurfaceCard
        title={tUi("Member Onboarding Form")}
        subtitle={tUi("New active and available members automatically appear in future AI allocation recommendations.")}
      >
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="member-name" className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Member Name *")}
              </label>
              <input
                id="member-name"
                {...form.register('full_name')}
                placeholder={tUi("e.g., Padma Kumari")}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.full_name && (
                <p className="mt-1 text-xs text-[#B91C1C]">{tUi(form.formState.errors.full_name.message ?? '')}</p>
              )}
            </div>

            <div>
              <label htmlFor="member-phone" className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Phone Number *")}
              </label>
              <input
                id="member-phone"
                {...form.register('phone')}
                placeholder={tUi("e.g., +91 98480 33445")}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.phone && (
                <p className="mt-1 text-xs text-[#B91C1C]">{tUi(form.formState.errors.phone.message ?? '')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="member-lang" className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Preferred Language *")}
              </label>
              <select
                id="member-lang"
                {...form.register('preferred_language')}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              >
                <LanguageOptions />
              </select>
            </div>

            <div>
              <label htmlFor="member-capacity" className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Maximum Capacity (units/cycle) *")}
              </label>
              <input
                id="member-capacity"
                type="number"
                min={0}
                {...form.register('available_capacity')}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-num border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.available_capacity && (
                <p className="mt-1 text-xs text-[#B91C1C]">{tUi(form.formState.errors.available_capacity.message ?? '')}</p>
              )}
            </div>

            <div>
              <label htmlFor="member-joined" className="block text-xs font-medium text-[#18221D] mb-1">
                {tUi("Joining Date *")}
              </label>
              <input
                id="member-joined"
                type="date"
                {...form.register('joined_date')}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-num border border-[#E2E6E2] rounded-lg bg-white"
              />
            </div>
          </div>

          {/* Skills selector */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#18221D]">{tUi("Craft & Production Skills")}</div>
            <div className="flex flex-wrap gap-2">
              {(skills || []).map((sk) => {
                const active = selectedSkills.includes(sk.name);
                return (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() =>
                      setSelectedSkills((prev) =>
                        prev.includes(sk.name) ? prev.filter((s) => s !== sk.name) : [...prev, sk.name],
                      )
                    }
                    className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      active
                        ? 'bg-[#0F5C52] text-white border-[#0F5C52]'
                        : 'bg-[#FAF8F4] text-[#526058] border-[#E2E6E2] hover:bg-[#E8F3F1]'
                    }`}
                  >
                    {sk.name}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                placeholder={tUi("Add custom skill (e.g., Block Printing)")}
                className="flex-1 max-w-xs min-h-[38px] px-3 py-1.5 text-xs border border-[#E2E6E2] rounded-lg bg-white"
              />
              <button
                type="button"
                disabled={!newSkillName.trim() || createSkillMutation.isPending}
                onClick={() => createSkillMutation.mutate(newSkillName.trim())}
                className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tUi("Add Skill")}</span>
              </button>
            </div>
          </div>

          {/* Availability & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl p-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isAvailable}
                onChange={(e) => form.setValue('is_available', e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#0F5C52]"
              />
              <div>
                <div className="text-xs font-semibold text-[#18221D]">{tUi("Available for Work Assignments")}</div>
                <div className="text-xs text-[#526058]">
                  {tUi("Include this member when generating AI work allocation suggestions.")}
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={activeStatus}
                onChange={(e) => form.setValue('active_status', e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#0F5C52]"
              />
              <div>
                <div className="text-xs font-semibold text-[#18221D]">{tUi("Active Group Membership")}</div>
                <div className="text-xs text-[#526058]">
                  {tUi("Active status allows production logging, quality inspection, and payouts.")}
                </div>
              </div>
            </label>
          </div>

          {/* Optional Member Portal Login */}
          <div className="bg-[#F3F0FF] border border-[#DDD6FE] rounded-xl p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={createLogin}
                onChange={(e) => form.setValue('create_login', e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#0F5C52]"
              />
              <div>
                <div className="text-xs font-semibold text-[#3B2F63]">{tUi("Create Member Self-Service Login Account")}</div>
                <div className="text-xs text-[#526058]">
                  {tUi("Optional. Leave unchecked if the Group Leader logs production and audio playback on her behalf.")}
                </div>
              </div>
            </label>

            {createLogin && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Member Login Email *")}</label>
                  <input
                    type="email"
                    {...form.register('email')}
                    placeholder={tUi("member@example.org")}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm border border-[#DDD6FE] rounded-lg bg-white"
                  />
                  {form.formState.errors.email && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{tUi(form.formState.errors.email.message ?? '')}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#18221D] mb-1">{tUi("Initial Password (min 8 chars) *")}</label>
                  <input
                    type="password"
                    {...form.register('password')}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm border border-[#DDD6FE] rounded-lg bg-white"
                  />
                  {form.formState.errors.password && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{tUi(form.formState.errors.password.message ?? '')}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="submit"
              disabled={form.formState.isSubmitting}
              className="min-h-[46px] px-6 py-2.5 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 rounded-lg flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>{form.formState.isSubmitting ? tUi("Saving Member...") : tUi("Save SHG Member")}</span>
            </button>
            <Link
              to="/members"
              className="min-h-[46px] px-5 py-2.5 text-sm font-medium text-[#526058] bg-white border border-[#E2E6E2] rounded-lg flex items-center"
            >
              {tUi("Cancel")}
            </Link>
          </div>
        </form>
      </SurfaceCard>
      )}
    </div>
  );
}
