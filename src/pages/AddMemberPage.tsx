import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, CheckCircle2, Plus, UserPlus } from 'lucide-react';
import { AlertBanner, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { MemberItem } from '../types';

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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [selectedSkills, setSelectedSkills] = useState<string[]>(['Stitching', 'Finishing']);
  const [newSkillName, setNewSkillName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdMember, setCreatedMember] = useState<MemberItem | null>(null);

  const { data: skills } = useQuery({
    queryKey: ['skills'],
    queryFn: () => apiRequest<Array<{ id: number; name: string }>>('/api/skills'),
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
        title="Add New SHG Member"
        subtitle="Onboard a group member with craft skills, capacity, availability, and language preference."
        actions={
          <Link
            to="/members"
            className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Members Directory</span>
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
                {createdMember.full_name} ({createdMember.member_code}) added to SHG directory
              </div>
              <p className="text-xs text-[#18221D] mt-1">
                Capacity: <strong className="font-mono-num">{createdMember.available_capacity}</strong> units · Skills:{' '}
                {createdMember.skills.join(', ') || 'General'} ·{' '}
                {createdMember.active_status && createdMember.is_available
                  ? 'Eligible for AI work allocation & target assignment.'
                  : 'Saved as inactive/unavailable for now.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => navigate(`/targets/assign?memberId=${createdMember.id}`)}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5"
            >
              <span>Assign Work Target to {createdMember.full_name}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <Link
              to="/members"
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#18221D] bg-white border border-[#CFE6D4] rounded-lg flex items-center"
            >
              View All Members
            </Link>
          </div>
        </div>
      )}

      <SurfaceCard
        title="Member Onboarding Form"
        subtitle="New active and available members automatically appear in future AI allocation recommendations."
      >
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="member-name" className="block text-xs font-medium text-[#18221D] mb-1">
                Member Name *
              </label>
              <input
                id="member-name"
                {...form.register('full_name')}
                placeholder="e.g., Padma Kumari"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.full_name && (
                <p className="mt-1 text-xs text-[#B91C1C]">{form.formState.errors.full_name.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="member-phone" className="block text-xs font-medium text-[#18221D] mb-1">
                Phone Number *
              </label>
              <input
                id="member-phone"
                {...form.register('phone')}
                placeholder="e.g., +91 98480 33445"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.phone && (
                <p className="mt-1 text-xs text-[#B91C1C]">{form.formState.errors.phone.message}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="member-lang" className="block text-xs font-medium text-[#18221D] mb-1">
                Preferred Language *
              </label>
              <select
                id="member-lang"
                {...form.register('preferred_language')}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-[#E2E6E2] rounded-lg bg-white"
              >
                <option value="te">Telugu (తెలుగు)</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="en">English</option>
              </select>
            </div>

            <div>
              <label htmlFor="member-capacity" className="block text-xs font-medium text-[#18221D] mb-1">
                Maximum Capacity (units/cycle) *
              </label>
              <input
                id="member-capacity"
                type="number"
                min={0}
                {...form.register('available_capacity')}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono-num border border-[#E2E6E2] rounded-lg bg-white"
              />
              {form.formState.errors.available_capacity && (
                <p className="mt-1 text-xs text-[#B91C1C]">{form.formState.errors.available_capacity.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="member-joined" className="block text-xs font-medium text-[#18221D] mb-1">
                Joining Date *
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
            <div className="text-xs font-medium text-[#18221D]">Craft &amp; Production Skills</div>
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
                placeholder="Add custom skill (e.g., Block Printing)"
                className="flex-1 max-w-xs min-h-[38px] px-3 py-1.5 text-xs border border-[#E2E6E2] rounded-lg bg-white"
              />
              <button
                type="button"
                disabled={!newSkillName.trim() || createSkillMutation.isPending}
                onClick={() => createSkillMutation.mutate(newSkillName.trim())}
                className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Skill</span>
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
                <div className="text-xs font-semibold text-[#18221D]">Available for Work Assignments</div>
                <div className="text-xs text-[#526058]">
                  Include this member when generating AI work allocation suggestions.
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
                <div className="text-xs font-semibold text-[#18221D]">Active Group Membership</div>
                <div className="text-xs text-[#526058]">
                  Active status allows production logging, quality inspection, and payouts.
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
                <div className="text-xs font-semibold text-[#3B2F63]">Create Member Self-Service Login Account</div>
                <div className="text-xs text-[#526058]">
                  Optional. Leave unchecked if the Group Leader logs production and audio playback on her behalf.
                </div>
              </div>
            </label>

            {createLogin && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-[#18221D] mb-1">Member Login Email *</label>
                  <input
                    type="email"
                    {...form.register('email')}
                    placeholder="member@example.org"
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm border border-[#DDD6FE] rounded-lg bg-white"
                  />
                  {form.formState.errors.email && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{form.formState.errors.email.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#18221D] mb-1">Initial Password (min 8 chars) *</label>
                  <input
                    type="password"
                    {...form.register('password')}
                    className="w-full min-h-[42px] px-3 py-1.5 text-sm border border-[#DDD6FE] rounded-lg bg-white"
                  />
                  {form.formState.errors.password && (
                    <p className="mt-1 text-xs text-[#B91C1C]">{form.formState.errors.password.message}</p>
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
              <span>{form.formState.isSubmitting ? 'Saving Member...' : 'Save SHG Member'}</span>
            </button>
            <Link
              to="/members"
              className="min-h-[46px] px-5 py-2.5 text-sm font-medium text-[#526058] bg-white border border-[#E2E6E2] rounded-lg flex items-center"
            >
              Cancel
            </Link>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
