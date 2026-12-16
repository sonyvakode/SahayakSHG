import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  Check,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  Package,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AlertBanner } from '../components/ui/CommonUI';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { apiRequest } from '../services/api';
import type { LanguageCode } from '../types';
import { SPEECH_LOCALES } from '../utils/i18n';
import { useUiText } from '../i18n/useUiText';

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ExtractedOrderPayload {
  product_name: string;
  quantity: number;
  unit: string;
  buyer_name: string | null;
  delivery_days: number | null;
  delivery_date: string | null;
  resolved_delivery_deadline: string;
  material_cost_per_unit: number | null;
  labour_cost_per_unit: number | null;
  overhead_cost_per_unit: number | null;
  quality_requirements: string | null;
  required_skills: string[];
  notes: string | null;
  detected_language: string;
  model_used: string;
  extraction_mode?: string;
  missing_fields?: string[];
  follow_up_prompts?: string[];
}

const VOICE_LANG_OPTIONS: Array<{ code: LanguageCode; label: string }> = [
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'en', label: 'English' },
];

export function VoiceOrderPage() {
  const tUi = useUiText();
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [speechLang, setSpeechLang] = useState<LanguageCode>(language === 'en' ? 'te' : language);
  const [transcript, setTranscript] = useState('');
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [recordingState, setRecordingState] = useState<'idle' | 'listening' | 'processing' | 'extracted'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedOrderPayload | null>(null);
  const [isEditingDetails, setIsEditingDetails] = useState(false);

  const [buyerName, setBuyerName] = useState('Local Retail Buyer');
  const [productName, setProductName] = useState('');
  const [quantity, setQuantity] = useState(500);
  const [unit, setUnit] = useState('bags');
  const [deadline, setDeadline] = useState('');
  const [materialCost, setMaterialCost] = useState(100);
  const [labourCost, setLabourCost] = useState(50);
  const [overheadCost, setOverheadCost] = useState(10);
  const [markupPct, setMarkupPct] = useState(20);
  const [payoutRate, setPayoutRate] = useState(25);
  const [qualityReq, setQualityReq] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
      setMicPermission('unsupported');
    }
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const extractOrderText = async (textToParse: string) => {
    if (textToParse.trim().length < 5) {
      setErrorMsg(tUi("Please speak or enter a short order request first."));
      return;
    }
    setErrorMsg(null);
    setRecordingState('processing');
    try {
      const res = await apiRequest<ExtractedOrderPayload>('/api/ai/extract-order', {
        method: 'POST',
        body: JSON.stringify({ transcript: textToParse.trim(), language: speechLang }),
      });
      setExtracted(res);
      setProductName(res.product_name || '');
      setBuyerName(res.buyer_name || 'Local Retail Buyer');
      setQuantity(res.quantity || 100);
      setUnit(res.unit || 'units');
      setDeadline(res.resolved_delivery_deadline || '');
      setMaterialCost(res.material_cost_per_unit ?? 0);
      setLabourCost(res.labour_cost_per_unit ?? 0);
      setOverheadCost(res.overhead_cost_per_unit ?? 10);
      setQualityReq(res.quality_requirements || '');
      setNotes(res.notes || '');
      setIsEditingDetails(false);
      setRecordingState('extracted');
    } catch (err) {
      setRecordingState('idle');
      setErrorMsg(err instanceof Error ? err.message : 'Order extraction failed.');
    }
  };

  const startListening = async () => {
    setErrorMsg(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicPermission('unsupported');
      setErrorMsg(t('voice.unavailable'));
      return;
    }

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((tr) => tr.stop());
      }
      setMicPermission('granted');
    } catch {
      setMicPermission('denied');
      setErrorMsg(tUi("Microphone permission denied. Allow mic access or type your order note below."));
      return;
    }

    const rec = new SpeechRec();
    rec.lang = SPEECH_LOCALES[speechLang];
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i++) {
        parts.push(event.results[i][0].transcript);
      }
      setTranscript(parts.join(' ').trim());
    };

    rec.onerror = (ev) => {
      setRecordingState('idle');
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setMicPermission('denied');
        setErrorMsg(tUi("Microphone access was blocked. Type your order note below instead."));
      } else {
        setErrorMsg((tUi("Voice capture stopped (") + (ev.error) + tUi("). You can edit the note below and tap Extract Order.")));
      }
    };

    rec.onend = () => {
      setRecordingState((prev) => (prev === 'listening' ? 'idle' : prev));
    };

    recognitionRef.current = rec;
    setRecordingState('listening');
    rec.start();
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setRecordingState('idle');
    if (transcript.trim().length >= 5) {
      void extractOrderText(transcript);
    }
  };

  const handleRecordAgain = () => {
    recognitionRef.current?.stop();
    setTranscript('');
    setExtracted(null);
    setIsEditingDetails(false);
    setRecordingState('idle');
    setErrorMsg(null);
  };

  const handleConfirmOrder = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const created = await apiRequest<{ id: number }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          buyer_name: buyerName || 'Local Retail Buyer',
          product_name: productName,
          quantity: Number(quantity),
          unit: unit || 'units',
          material_cost_per_unit: Number(materialCost),
          labour_cost_per_unit: Number(labourCost),
          overhead_cost_per_unit: Number(overheadCost),
          additional_cost_per_unit: 0,
          markup_percentage: Number(markupPct),
          payout_rate_per_unit: Number(payoutRate),
          delivery_deadline: deadline,
          status: 'approved',
          source_type: 'voice',
          source_transcript: transcript,
          source_language: speechLang,
          required_skills: extracted?.required_skills || [],
          quality_requirements: qualityReq,
          notes,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders-for-alloc'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      navigate(`/allocations?orderId=${created.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save order.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-5">
      {/* Top Bar matching reference screen 1 */}
      <div className="flex items-center justify-between py-1 border-b border-[#E2E6E2]">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#18221D] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Back")}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-[#18221D]">{tUi("Voice Order Intake")}</h1>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#526058] rounded-lg hover:bg-[#E8F3F1]"
          aria-label={tUi("Close to workspace")}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Welcome Prompt */}
      <div>
        <div className="text-2xl font-bold text-[#18221D]">{tUi("Welcome,")}</div>
        <div className="text-base text-[#526058]">{tUi("Tell me what you need")}</div>
      </div>

      {/* Group / Mic Tag Pill */}
      <div className="flex justify-center">
        <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white border border-[#E2E6E2] text-xs font-semibold text-[#18221D] shadow-2xs">
          <span
            className={`w-2 h-2 rounded-full ${
              recordingState === 'listening' ? 'bg-[#DC2626] animate-pulse' : 'bg-[#0F5C52]'
            }`}
          />
          <span>{user?.group_name || 'SHG Group'}</span>
        </span>
      </div>

      {micPermission === 'unsupported' && (
        <AlertBanner tone="warning" message={t('voice.unavailable')} />
      )}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} />}

      {/* Concentric Circular Microphone Control */}
      <div className="flex flex-col items-center justify-center text-center space-y-3 py-1">
        <div className="flex items-center justify-center w-36 h-36 rounded-full bg-[#DCE9E6]">
          <div className="flex items-center justify-center w-28 h-28 rounded-full bg-[#B5D3CE]">
            {recordingState !== 'listening' ? (
              <button
                type="button"
                onClick={startListening}
                disabled={micPermission === 'unsupported' || recordingState === 'processing'}
                className="w-20 h-20 rounded-full bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 text-white flex items-center justify-center shadow-md transition-transform active:scale-95"
                aria-label={tUi("Tap microphone to speak")}
              >
                <Mic className="w-8 h-8" />
              </button>
            ) : (
              <button
                type="button"
                onClick={stopListening}
                className="w-20 h-20 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white flex items-center justify-center shadow-md animate-pulse"
                aria-label={tUi("Stop listening")}
              >
                <MicOff className="w-8 h-8" />
              </button>
            )}
          </div>
        </div>

        <div className="px-5 py-1.5 rounded-full bg-white border border-[#E2E6E2] text-xs font-semibold text-[#18221D] shadow-2xs">
          {recordingState === 'listening'
            ? tUi("Listening...")
            : recordingState === 'processing'
            ? tUi("Understanding order...")
            : extracted
            ? tUi("Order Ready")
            : tUi("Tap Mic to Speak")}
        </div>
        <p className="text-xs text-[#526058]">{tUi("Speak now or tap the mic to order")}</p>
      </div>

      {/* Live Transcription Card matching Screen 1 */}
      <div className="bg-white border border-[#E2E6E2] rounded-2xl p-4 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#18221D]">{tUi("Live Transcription")}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const sample = 'We need 500 cotton bags. Delivery required in 20 days.';
                setTranscript(sample);
                void extractOrderText(sample);
              }}
              className="text-xs font-semibold text-[#0F5C52] hover:underline"
            >
              {tUi("Example Voice Note")}
            </button>
            {transcript.trim().length >= 5 && (
              <Check className="w-4 h-4 text-[#15803D]" />
            )}
          </div>
        </div>
        <textarea
          rows={2}
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder={tUi("We need 500 cotton bags, delivery in 20 days...")}
          className="w-full px-3 py-2 text-sm text-[#18221D] bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F5C52]"
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleRecordAgain}
            className="text-xs font-medium text-[#526058] hover:text-[#18221D] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tUi("Clear")}</span>
          </button>
          <button
            type="button"
            disabled={recordingState === 'processing' || transcript.trim().length < 5}
            onClick={() => extractOrderText(transcript)}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-45 rounded-lg inline-flex items-center gap-1.5"
          >
            {recordingState === 'processing' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{tUi("Reading...")}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tUi("Extract Details")}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Item & Delivery By Summary Card matching Screen 1 */}
      {extracted && (
        <div className="bg-white border border-[#E2E6E2] rounded-2xl p-4 space-y-3 shadow-xs">
          {!isEditingDetails ? (
            <>
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-[#526058]">
                  <Package className="w-4 h-4 text-[#0F5C52]" />
                  <span>{tUi("Item")}</span>
                </span>
                <span className="font-bold text-[#18221D]">
                  {quantity} {productName}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-[#526058]">
                  <Calendar className="w-4 h-4 text-[#0F5C52]" />
                  <span>{tUi("Delivery By")}</span>
                </span>
                <span className="font-bold font-mono-num text-[#18221D]">{deadline}</span>
              </div>
              <div className="pt-2 border-t border-[#EFF2EF] flex items-center justify-between text-xs text-[#526058]">
                <span>{tUi("Buyer:")} {buyerName}</span>
                <button
                  type="button"
                  onClick={() => setIsEditingDetails(true)}
                  className="text-[#0F5C52] font-semibold inline-flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{tUi("Edit Details")}</span>
                </button>
              </div>
              {((extracted.required_skills && extracted.required_skills.length > 0) ||
                extracted.quality_requirements) && (
                <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2] text-xs space-y-1">
                  {extracted.required_skills && extracted.required_skills.length > 0 && (
                    <div className="text-[#18221D]">
                      <span className="text-[#526058]">{tUi("Suggested Skills:")} </span>
                      <span className="font-semibold">{extracted.required_skills.join(', ')}</span>
                    </div>
                  )}
                  {extracted.quality_requirements && (
                    <div className="text-[#526058]">{tUi("Quality:")} {extracted.quality_requirements}</div>
                  )}
                </div>
              )}
              {extracted.follow_up_prompts && extracted.follow_up_prompts.length > 0 && (
                <div className="p-2.5 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-xs text-[#9A3412] flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-semibold">{tUi("Missing details noticed")}</div>
                    <div>{extracted.follow_up_prompts[0]}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditingDetails(true)}
                    className="shrink-0 font-semibold text-[#0F5C52] underline"
                  >
                    {tUi("Fill details")}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Product")}</span>
                  <input
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1 border border-[#E2E6E2] rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Buyer")}</span>
                  <input
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1 border border-[#E2E6E2] rounded-lg text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Quantity")}</span>
                  <input
                    type="number"
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full min-h-[38px] px-2.5 py-1 border border-[#E2E6E2] rounded-lg text-sm font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Unit")}</span>
                  <input
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1 border border-[#E2E6E2] rounded-lg text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Deadline")}</span>
                  <input
                    type="date"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="w-full min-h-[38px] px-2 py-1 border border-[#E2E6E2] rounded-lg text-xs font-mono-num"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Material ₹")}</span>
                  <input
                    type="number"
                    value={materialCost}
                    onChange={(e) => setMaterialCost(Number(e.target.value))}
                    className="w-full min-h-[36px] px-2 border border-[#E2E6E2] rounded-lg font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Labour ₹")}</span>
                  <input
                    type="number"
                    value={labourCost}
                    onChange={(e) => setLabourCost(Number(e.target.value))}
                    className="w-full min-h-[36px] px-2 border border-[#E2E6E2] rounded-lg font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#526058]">{tUi("Member Rate ₹")}</span>
                  <input
                    type="number"
                    value={payoutRate}
                    onChange={(e) => setPayoutRate(Number(e.target.value))}
                    className="w-full min-h-[36px] px-2 border border-[#E2E6E2] rounded-lg font-mono-num"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsEditingDetails(false)}
                  className="text-xs font-semibold text-[#0F5C52]"
                >
                  {tUi("Done Editing")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Language Selector Pills matching Screen 1 */}
      <div className="grid grid-cols-4 gap-2">
        {VOICE_LANG_OPTIONS.map((opt) => (
          <button
            key={opt.code}
            type="button"
            onClick={() => setSpeechLang(opt.code)}
            className={`min-h-[38px] px-2 py-1.5 text-xs font-semibold rounded-full transition-colors ${
              speechLang === opt.code
                ? 'bg-[#0F5C52] text-white'
                : 'bg-[#EFECE4] text-[#18221D] hover:bg-[#E5E1D6]'
            }`}
          >
            {tUi(opt.label)}
          </button>
        ))}
      </div>

      {/* Bottom Confirm Order Button */}
      <button
        type="button"
        disabled={saving || !extracted || !productName || !deadline}
        onClick={handleConfirmOrder}
        className="w-full min-h-[50px] px-5 py-3 text-base font-bold text-white bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-45 rounded-xl shadow-sm"
      >
        {saving ? tUi("Confirming Order...") : tUi("Confirm Order")}
      </button>
    </div>
  );
}
