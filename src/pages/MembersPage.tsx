import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Plus, Search, Target, UserCheck, UserPlus, UserX, X } from 'lucide-react';
import {
  AlertBanner,
  EmptyState,
  LoadingRows,
  PageHeader,
  StatusLabel,
  SurfaceCard,
} from '../components/ui/CommonUI';
import { apiRequest } from '../services/api';
import type { LanguageCode, MemberItem } from '../types';
import { formatINR } from '../utils/format';

export function MembersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [skillFilter, setSkillFilter] = useState('all');
  const [newSkillName, setNewSkillName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Edit member state
  const [editingMember, setEditingMember] = useState<MemberItem | null>(null);
  const [editCapacity, setEditCapacity] = useState(120);
  const [editLang, setEditLang] = useState<LanguageCode>('te');
  const [editSkills, setEditSkills] = useState<string[]>([]);
  const [editAvailable, setEditAvailable] = useState(true);
  const [editActive, setEditActive] = useState(true);

  const { data: skills } = useQuery({
    queryKey: ['skills'],
    queryFn: () => apiRequest<Array<{ id: number; name: string }>>('/api/skills'),
  });

  const { data: members, isLoading } = useQuery({
    queryKey: ['members', search, skillFilter],
    queryFn: () =>
      apiRequest<MemberItem[]>(
        `/api/members?search=${encodeURIComponent(search)}&skill=${encodeURIComponent(skillFilter)}`,
      ),
  });

  const createSkillMutation = useMutation({
    mutationFn: (name: string) =>
      apiRequest('/api/skills', { method: 'POST', body: JSON.stringify({ name }) }),
    onSuccess: () => {
      setNewSkillName('');
      queryClient.invalidateQueries({ queryKey: ['skills'] });
    },
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: Partial<{
        available_capacity: number;
        preferred_language: LanguageCode;
        skills: string[];
        is_available: boolean;
        active_status: boolean;
      }>;
    }) =>
      apiRequest(`/api/members/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setEditingMember(null);
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update member.'),
  });

  const openEdit = (m: MemberItem) => {
    setEditingMember(m);
    setEditCapacity(m.available_capacity);
    setEditLang(m.preferred_language);
    setEditSkills(m.skills);
    setEditAvailable(m.is_available);
    setEditActive(m.active_status);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="SHG Member Management"
        subtitle="Manage members, craft skills, unit capacity, availability, and target assignments."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/targets/assign"
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg flex items-center gap-1.5"
            >
              <Target className="w-4 h-4" />
              <span>Assign Work Target</span>
            </Link>
            <Link
              to="/members/new"
              className="min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add New SHG Member</span>
            </Link>
          </div>
        }
      />

      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {editingMember && (
        <SurfaceCard
          title={`Edit Member: ${editingMember.full_name} (${editingMember.member_code})`}
          subtitle="Update capacity, skills, availability, language, or active status"
          action={
            <button
              type="button"
              onClick={() => setEditingMember(null)}
              className="p-1.5 text-[#526058] hover:text-[#18221D] rounded-lg border border-[#E2E6E2]"
              aria-label="Close edit panel"
            >
              <X className="w-4 h-4" />
            </button>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Maximum Capacity (units/cycle)</label>
                <input
                  type="number"
                  min={0}
                  value={editCapacity}
                  onChange={(e) => setEditCapacity(Math.max(0, Number(e.target.value)))}
                  className="w-full min-h-[42px] px-3 py-1.5 text-sm font-mono-num border border-[#E2E6E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Preferred Language</label>
                <select
                  value={editLang}
                  onChange={(e) => setEditLang(e.target.value as LanguageCode)}
                  className="w-full min-h-[42px] px-3 py-1.5 text-sm border border-[#E2E6E2] rounded-lg bg-white"
                >
                  <option value="te">Telugu</option>
                  <option value="hi">Hindi</option>
                  <option value="kn">Kannada</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div className="flex flex-col justify-center gap-2 pt-2">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editAvailable}
                    onChange={(e) => setEditAvailable(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C52]"
                  />
                  <span>Available for new targets</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="w-4 h-4 accent-[#0F5C52]"
                  />
                  <span>Active group member</span>
                </label>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium mb-1.5">Skills</div>
              <div className="flex flex-wrap gap-2">
                {(skills || []).map((sk) => {
                  const active = editSkills.includes(sk.name);
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      onClick={() =>
                        setEditSkills((prev) =>
                          prev.includes(sk.name) ? prev.filter((s) => s !== sk.name) : [...prev, sk.name],
                        )
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                        active ? 'bg-[#0F5C52] text-white border-[#0F5C52]' : 'bg-[#FAF8F4] text-[#526058] border-[#E2E6E2]'
                      }`}
                    >
                      {sk.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={updateMemberMutation.isPending}
                onClick={() =>
                  updateMemberMutation.mutate({
                    id: editingMember.id,
                    payload: {
                      available_capacity: editCapacity,
                      preferred_language: editLang,
                      skills: editSkills,
                      is_available: editAvailable,
                      active_status: editActive,
                    },
                  })
                }
                className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
              >
                {updateMemberMutation.isPending ? 'Saving...' : 'Save Member Changes'}
              </button>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="min-h-[42px] px-4 py-2 text-xs font-medium text-[#526058] border border-[#E2E6E2] rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        </SurfaceCard>
      )}

      <SurfaceCard>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#526058] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member name, ID, or phone..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm border border-[#DCE3DC] rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-lg"
            >
              <option value="all">All Skills</option>
              {(skills || []).map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              <input
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                placeholder="Add new skill..."
                className="min-h-[40px] px-2.5 py-1 text-xs border border-[#DCE3DC] rounded-lg w-32"
              />
              <button
                type="button"
                disabled={!newSkillName.trim() || createSkillMutation.isPending}
                onClick={() => createSkillMutation.mutate(newSkillName.trim())}
                className="min-h-[40px] px-3 py-1 text-xs font-medium bg-[#EEF4EF] border border-[#DCE3DC] rounded-lg flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Skill</span>
              </button>
            </div>
          </div>
        </div>

        {isLoading ? (
          <LoadingRows rows={5} />
        ) : !members || members.length === 0 ? (
          <EmptyState
            title="No members found"
            description="Onboard your first SHG member or clear your search filter."
            action={
              <Link
                to="/members/new"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] rounded-lg inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add New SHG Member</span>
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DCE3DC] text-xs font-semibold text-[#526058]">
                  <th className="py-2.5 pr-3">Member</th>
                  <th className="py-2.5 px-3">Skills</th>
                  <th className="py-2.5 px-3 text-right">Capacity</th>
                  <th className="py-2.5 px-3 text-right">Workload</th>
                  <th className="py-2.5 px-3 text-right">Accepted</th>
                  <th className="py-2.5 px-3 text-right">Earnings</th>
                  <th className="py-2.5 px-3">Availability</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2EE]">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-[#FAF8F4]">
                    <td className="py-3 pr-3">
                      <Link to={`/members/${m.id}`} className="font-medium text-[#0F5C52] hover:underline">
                        {m.full_name}
                      </Link>
                      <div className="text-xs text-[#526058] font-mono-num">
                        {m.member_code} · {m.phone}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#526058]">{m.skills.join(', ') || '—'}</td>
                    <td className="py-3 px-3 text-right font-mono-num">{m.available_capacity}</td>
                    <td className="py-3 px-3 text-right font-mono-num">
                      {m.assigned_workload} ({m.remaining_capacity} free)
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num">{m.accepted_units}</td>
                    <td className="py-3 px-3 text-right font-mono-num font-semibold">{formatINR(m.total_earnings)}</td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() =>
                          updateMemberMutation.mutate({
                            id: m.id,
                            payload: { is_available: !m.is_available },
                          })
                        }
                        className={`px-2 py-1 text-xs font-medium rounded border ${
                          m.is_available
                            ? 'bg-[#EEF7F0] text-[#15803D] border-[#CFE6D4]'
                            : 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]'
                        }`}
                      >
                        {m.is_available ? 'Available' : 'Unavailable'}
                      </button>
                    </td>
                    <td className="py-3 px-3">
                      <StatusLabel status={m.active_status ? 'approved' : 'cancelled'} />
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to={`/targets/assign?memberId=${m.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded hover:bg-[#D7EAE6]"
                        >
                          <Target className="w-3.5 h-3.5" />
                          <span>Target</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-[#DCE3DC] rounded hover:bg-[#EEF4EF]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMemberMutation.mutate({
                              id: m.id,
                              payload: { active_status: !m.active_status },
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-[#DCE3DC] rounded hover:bg-[#EEF4EF]"
                        >
                          {m.active_status ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          <span>{m.active_status ? 'Deactivate' : 'Activate'}</span>
                        </button>
                      </div>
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
