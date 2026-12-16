import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  IndianRupee,
  Info,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  AlertBanner,
  LoadingRows,
  MemberAvatar,
  StatusLabel,
} from '../components/ui/CommonUI';
import { useLanguage } from '../contexts/LanguageContext';
import { apiRequest } from '../services/api';
import type { LanguageCode } from '../types';
import { formatDate, formatINR } from '../utils/format';
import { useUiText } from '../i18n/useUiText';

interface MyEarningsSummary {
  member: {
    id: number;
    member_code: string;
    full_name: string;
    preferred_language: LanguageCode;
  };
  group_members?: Array<{
    id: number;
    member_code: string;
    full_name: string;
  }>;
  totals: {
    total_accepted_units: number;
    total_earnings: number;
    pending_amount: number;
    approved_amount: number;
    paid_amount: number;
  };
  earnings: Array<{
    id: number;
    order_id: number;
    order_code: string;
    product_name: string;
    unit: string;
    assigned_units: number;
    completed_units: number;
    accepted_units: number;
    rejected_units: number;
    rate_per_unit: number;
    total_earnings: number;
    payment_status: string;
  }>;
  payouts: Array<{
    id: number;
    payout_code: string;
    order_id: number;
    amount: number;
    status: string;
    payout_reference: string | null;
    paid_at: string | null;
    created_at: string;
  }>;
  speech_summary: {
    language: string;
    text: string;
  };
}

const AUDIO_LANG_OPTIONS: Array<{ code: LanguageCode; label: string }> = [
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'en', label: 'English' },
];

export function MemberEarningsPage({ initialTab = 'audio' }: { initialTab?: 'audio' | 'earnings' }) {
  const tUi = useUiText();
  const navigate = useNavigate();
  const { language, setLanguage, speakText, pauseSpeaking, resumeSpeaking, stopSpeaking, isSpeaking, isPaused, t } =
    useLanguage();
  const [ttsFallbackMsg, setTtsFallbackMsg] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [showDetails, setShowDetails] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['my-earnings-summary', language, selectedMemberId],
    queryFn: () => {
      const qs = new URLSearchParams({ lang: language });
      if (selectedMemberId) qs.set('member_id', selectedMemberId);
      return apiRequest<MyEarningsSummary>(`/api/earnings/my-summary?${qs.toString()}`);
    },
  });

  const handlePlayOrResume = () => {
    if (!data?.speech_summary?.text) return;
    setTtsFallbackMsg(null);
    if (isSpeaking && isPaused) {
      resumeSpeaking();
      return;
    }
    const res = speakText(data.speech_summary.text, language);
    if (!res.supported || !res.voiceFound) {
      setTtsFallbackMsg(res.message || t('tts.unavailable'));
    }
  };

  const handleReplay = () => {
    if (!data?.speech_summary?.text) return;
    setTtsFallbackMsg(null);
    stopSpeaking();
    const res = speakText(data.speech_summary.text, language);
    if (!res.supported || !res.voiceFound) {
      setTtsFallbackMsg(res.message || t('tts.unavailable'));
    }
  };

  const primaryEarning = data?.earnings?.[0];

  return (
    <div className="max-w-md mx-auto space-y-5">
      {/* Top Bar matching Screen 5 */}
      <div className="flex items-center justify-between py-1 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#18221D] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Back")}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-[#18221D]">
          {initialTab === 'earnings' ? tUi("My Earnings") : tUi("Member Audio Playback")}
        </h1>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526058] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Close")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {isLoading ? (
        <LoadingRows rows={5} />
      ) : error || !data ? (
        <AlertBanner tone="error" message={error instanceof Error ? error.message : 'Could not load your earnings summary'} />
      ) : (
        <>
          {data.group_members && data.group_members.length > 0 && (
            <select
              value={selectedMemberId || String(data.member.id)}
              onChange={(e) => {
                stopSpeaking();
                setSelectedMemberId(e.target.value);
              }}
              aria-label={tUi("Select SHG Member")}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-white border border-[#E2E6E2] rounded-xl font-medium"
            >
              {data.group_members.map((gm) => (
                <option key={gm.id} value={gm.id}>
                  {gm.full_name} ({gm.member_code})
                </option>
              ))}
            </select>
          )}

          {/* Member Header Card matching Screen 5 */}
          <div className="bg-white border border-[#E2E6E2] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3 min-w-0">
              <MemberAvatar name={data.member.full_name} size="md" />
              <div className="min-w-0">
                <div className="text-base font-bold text-[#18221D] truncate">{data.member.full_name}</div>
                <div className="text-xs text-[#526058]">{tUi("SHG Member")}</div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xs text-[#526058]">{tUi("Earnings")}</div>
              <div className="text-lg font-bold font-mono-num text-[#18221D]">
                {formatINR(data.totals.total_earnings)}
              </div>
            </div>
          </div>

          {/* Centered Earnings Summary Audio Button matching Screen 5 */}
          <div className="space-y-4">
            <h2 className="text-sm font-bold text-[#18221D]">{tUi("Earnings Summary")}</h2>

            <div className="flex flex-col items-center justify-center py-2 text-center space-y-3">
              <button
                type="button"
                onClick={isSpeaking && !isPaused ? pauseSpeaking : handlePlayOrResume}
                className="w-24 h-24 rounded-full bg-[#0F5C52] hover:bg-[#0B463E] text-white flex items-center justify-center shadow-md transition-transform active:scale-95"
                aria-label={isSpeaking && !isPaused ? tUi("Pause audio") : tUi("Play earnings summary")}
              >
                {isSpeaking && !isPaused ? (
                  <Pause className="w-10 h-10" />
                ) : (
                  <Play className="w-10 h-10 ml-1" />
                )}
              </button>

              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex flex-col items-center gap-1 text-xs font-semibold text-[#18221D] hover:text-[#0F5C52]"
              >
                <RotateCcw className="w-5 h-5 text-[#526058]" />
                <span>{isSpeaking && !isPaused ? tUi("Playing Summary...") : tUi("Play Earnings Summary")}</span>
              </button>
            </div>

            {/* Language Selector Pills matching Screen 5 */}
            <div className="grid grid-cols-4 gap-2">
              {AUDIO_LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    setLanguage(opt.code);
                  }}
                  className={`min-h-[38px] px-2 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                    language === opt.code
                      ? 'bg-[#0F5C52] text-white'
                      : 'bg-[#EFECE4] text-[#18221D] hover:bg-[#E5E1D6]'
                  }`}
                >
                  {tUi(opt.label)}
                </button>
              ))}
            </div>
          </div>

          {ttsFallbackMsg && <AlertBanner tone="warning" message={ttsFallbackMsg} />}

          {/* Clean 3-Row Breakdown Card matching Screen 5 */}
          <div className="bg-white border border-[#E2E6E2] rounded-2xl divide-y divide-[#EFF2EF] shadow-xs">
            <div className="px-4 py-3.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-2.5 text-[#526058]">
                <CheckSquare className="w-4 h-4 text-[#0F5C52]" />
                <span>{tUi("Accepted Pieces")}</span>
              </span>
              <span className="font-bold font-mono-num text-[#18221D]">
                {primaryEarning ? primaryEarning.accepted_units : data.totals.total_accepted_units}
              </span>
            </div>

            <div className="px-4 py-3.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-2.5 text-[#526058]">
                <IndianRupee className="w-4 h-4 text-[#0F5C52]" />
                <span>{tUi("Rate per Piece")}</span>
              </span>
              <span className="font-bold font-mono-num text-[#18221D]">
                {primaryEarning ? formatINR(primaryEarning.rate_per_unit) : '—'}
              </span>
            </div>

            <div className="px-4 py-3.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-2.5 font-semibold text-[#18221D]">
                <Info className="w-4 h-4 text-[#0F5C52]" />
                <span>{tUi("Total Amount")}</span>
              </span>
              <div className="flex items-center gap-2">
                {primaryEarning && <StatusLabel status={primaryEarning.payment_status} />}
                <span className="font-bold font-mono-num text-base text-[#0F5C52]">
                  {formatINR(data.totals.total_earnings)}
                </span>
              </div>
            </div>
          </div>

          {/* Collapsible Spoken Text & Payment History */}
          <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-xs">
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-[#526058]"
            >
              <span>{tUi("Spoken Summary Text & Payment History")}</span>
              {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showDetails && (
              <div className="px-4 pb-4 pt-2 border-t border-[#EFF2EF] space-y-3 text-xs">
                <div className="p-3 bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl text-sm text-[#18221D] leading-relaxed">
                  {data.speech_summary.text}
                </div>

                {data.payouts.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-[#526058]">{tUi("Payments")}</div>
                    {data.payouts.map((p) => (
                      <div key={p.id} className="p-2.5 bg-[#FAF8F4] border border-[#E2E6E2] rounded-lg flex items-center justify-between">
                        <div>
                          <div className="font-mono-num font-semibold text-[#18221D]">{p.payout_code}</div>
                          <div className="text-[#526058]">
                            {p.payout_reference || 'Pending'} {p.paid_at ? `(${formatDate(p.paid_at)})` : ''}
                          </div>
                        </div>
                        <div className="text-right space-y-1">
                          <div className="font-bold font-mono-num">{formatINR(p.amount)}</div>
                          <StatusLabel status={p.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
