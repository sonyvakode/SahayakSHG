import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertBanner, PageHeader, SurfaceCard } from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { apiRequest } from '../services/api';
import type { LanguageCode, SHGGroup } from '../types';

export function SettingsPage() {
  const { user, refreshSession } = useAuth();
  const { setLanguage } = useLanguage();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState(user?.full_name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [prefLang, setPrefLang] = useState<LanguageCode>(user?.preferred_language || 'en');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const { data: group } = useQuery({
    queryKey: ['shg-group'],
    queryFn: () => apiRequest<SHGGroup>('/api/group'),
  });

  const [groupName, setGroupName] = useState('');
  const [regNo, setRegNo] = useState('');
  const [village, setVillage] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [defaultRate, setDefaultRate] = useState(25);
  const [defaultMarkup, setDefaultMarkup] = useState(20);

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (group) {
      setGroupName(group.name || '');
      setRegNo(group.registration_no || '');
      setVillage(group.village_or_city || '');
      setDistrict(group.district || '');
      setStateName(group.state || '');
      setDefaultRate(group.default_payout_rate);
      setDefaultMarkup(group.default_markup_pct);
    }
  }, [group]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setMsg(null);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ full_name: fullName, phone, preferred_language: prefLang }),
      });
      setLanguage(prefLang);
      await refreshSession();
      setMsg('Profile updated.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update profile');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setMsg(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMsg('Password changed successfully.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to change password');
    }
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setMsg(null);
    try {
      await apiRequest('/api/group', {
        method: 'PUT',
        body: JSON.stringify({
          name: groupName,
          registration_no: regNo || null,
          village_or_city: village || null,
          district: district || null,
          state: stateName || null,
          default_payout_rate: Number(defaultRate),
          default_markup_pct: Number(defaultMarkup),
        }),
      });
      queryClient.invalidateQueries({ queryKey: ['shg-group'] });
      await refreshSession();
      setMsg('SHG Group settings updated.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update group settings');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Account & Group Settings" subtitle="Manage your profile, password, language preference, and SHG group configuration." />

      {msg && <AlertBanner tone="success" message={msg} />}
      {errMsg && <AlertBanner tone="error" message={errMsg} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard title="My Profile">
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Phone</label>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Preferred Language</label>
                <select value={prefLang} onChange={(e) => setPrefLang(e.target.value as LanguageCode)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md bg-white">
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="te">Telugu</option>
                  <option value="kn">Kannada</option>
                </select>
              </div>
            </div>
            <button type="submit" className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#0F5C52] rounded-md">
              Save Profile
            </button>
          </form>
        </SurfaceCard>

        <SurfaceCard title="Change Password">
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Current Password</label>
              <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">New Password (min 8 characters)</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <button type="submit" className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#0F5C52] rounded-md">
              Update Password
            </button>
          </form>
        </SurfaceCard>
      </div>

      {user?.role === 'leader' && (
        <SurfaceCard title="SHG Group Configuration">
          <form onSubmit={handleSaveGroup} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Group Name</label>
              <input value={groupName} onChange={(e) => setGroupName(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Registration No.</label>
              <input value={regNo} onChange={(e) => setRegNo(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Village / City</label>
              <input value={village} onChange={(e) => setVillage(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">District</label>
              <input value={district} onChange={(e) => setDistrict(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">State</label>
              <input value={stateName} onChange={(e) => setStateName(e.target.value)} className="w-full min-h-[40px] px-3 py-1.5 text-sm border border-[#DCE3DC] rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Default Payout Rate (₹/unit)</label>
              <input type="number" value={defaultRate} onChange={(e) => setDefaultRate(Number(e.target.value))} className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono-num border border-[#DCE3DC] rounded-md" />
            </div>
            <div className="sm:col-span-3">
              <button type="submit" className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#0F5C52] rounded-md">
                Save Group Settings
              </button>
            </div>
          </form>
        </SurfaceCard>
      )}
    </div>
  );
}
