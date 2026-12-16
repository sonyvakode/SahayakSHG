import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import heroWorkshopImg from '../assets/images/shg_workshop_hero_1795859544615.jpg';
import { LanguageSelector } from '../components/LanguageSelector';
import { SwitchAccountModal } from '../components/SwitchAccountModal';
import { useAuth } from '../contexts/AuthContext';
import { useUiText } from '../i18n/useUiText';

const CORE_FEATURES = [
  {
    num: '01',
    title: 'Customer Order Intake',
    body: 'Record bulk buyer orders by voice or form with clear quantities, quality standards, per-unit rates, and delivery dates.',
  },
  {
    num: '02',
    title: 'Fair Work Assignment',
    body: 'Assign targets to group members using their craft skills, available capacity, and current workload without overloading anyone.',
  },
  {
    num: '03',
    title: 'Production & Quality Tracking',
    body: 'Monitor completed pieces daily, inspect submitted batches, and record accepted units alongside rework requirements.',
  },
  {
    num: '04',
    title: 'Transparent Member Earnings',
    body: 'Calculate individual earnings directly from accepted pieces, manage payouts, and share spoken summaries in regional languages.',
  },
];

export function HomePage() {
  const tUi = useUiText();
  const { user, launchDemo } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getHomeRoute = (role: string) =>
    role === 'leader' ? '/dashboard' : role === 'customer' ? '/customer' : '/member-portal';

  const handleOpenWorkspace = async () => {
    setWorkspaceError(null);
    if (user) {
      navigate(getHomeRoute(user.role));
      return;
    }
    setOpeningWorkspace(true);
    try {
      const res = await launchDemo();
      navigate(getHomeRoute(res.user.role));
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to connect to workspace. Please try Sign In.',
      );
    } finally {
      setOpeningWorkspace(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-[#18221D]">
      {/* Simplified Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E2E6E2]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <span className="w-8 h-8 rounded-lg bg-[#0F5C52] text-white flex items-center justify-center font-bold text-sm font-display">
              {tUi("S")}
            </span>
            <span className="text-lg font-bold tracking-tight text-[#0F5C52] font-display whitespace-nowrap">
              {tUi("SahayakSHG")}
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#526058]" aria-label={tUi("Primary Navigation")}>
            <button type="button" onClick={() => scrollToSection('home-hero')} className="hover:text-[#0F5C52] whitespace-nowrap">
              {tUi("Home")}
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#0F5C52] whitespace-nowrap">
              {tUi("Features")}
            </button>
          </nav>

          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <LanguageSelector className="min-h-[40px] px-2.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-lg" />
            <button
              type="button"
              onClick={() => setSwitchModalOpen(true)}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] hover:bg-[#D7EAE6] border border-[#CFE6D4] rounded-lg flex items-center whitespace-nowrap"
            >
              {tUi("Switch Account")}
            </button>
            <button
              type="button"
              disabled={openingWorkspace}
              onClick={() => void handleOpenWorkspace()}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>{openingWorkspace ? tUi("Opening...") : tUi("Go to Workspace")}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden p-2 rounded-lg text-[#18221D] hover:bg-[#E8F3F1] min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label={tUi("Toggle navigation menu")}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#E2E6E2] bg-white px-4 py-4 space-y-2">
            <div className="grid grid-cols-2 gap-2 text-sm font-medium">
              <button type="button" onClick={() => scrollToSection('home-hero')} className="text-left px-3 py-2 rounded-lg hover:bg-[#FAF8F4]">
                {tUi("Home")}
              </button>
              <button type="button" onClick={() => scrollToSection('features')} className="text-left px-3 py-2 rounded-lg hover:bg-[#FAF8F4]">
                {tUi("Features")}
              </button>
            </div>
            <div className="pt-2 flex gap-2">
              <LanguageSelector className="min-h-[44px] px-2.5 text-xs font-medium bg-white border border-[#DCE3DC] rounded-lg" />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSwitchModalOpen(true);
                }}
                className="flex-1 min-h-[44px] px-4 py-2 text-xs font-semibold text-[#0F5C52] bg-[#E8F3F1] border border-[#CFE6D4] rounded-lg flex items-center justify-center"
              >
                {tUi("Switch Account")}
              </button>
              <button
                type="button"
                disabled={openingWorkspace}
                onClick={() => void handleOpenWorkspace()}
                className="flex-1 min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#0F5C52] rounded-lg flex items-center justify-center"
              >
                {openingWorkspace ? tUi("Opening...") : tUi("Go to Workspace")}
              </button>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Preserved Hero Section */}
        <section id="home-hero" className="py-10 sm:py-14 border-b border-[#E2E6E2]">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-5">
              <div className="text-xs font-semibold tracking-wide uppercase text-[#0F5C52]">
                {tUi("For Women's Self-Help Groups & Craft Collectives")}
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#18221D] font-display leading-tight">
                {tUi("Run every SHG order cleanly, from voice intake to member payout.")}
              </h1>
              <p className="text-sm sm:text-base text-[#526058] leading-relaxed">
                {tUi("SahayakSHG is a platform where SHG leaders manage customer orders, assign work to group members, monitor production and quality, and track individual earnings.")}
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  disabled={openingWorkspace}
                  onClick={() => void handleOpenWorkspace()}
                  className="min-h-[46px] px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg flex items-center gap-2"
                >
                  <span>{openingWorkspace ? tUi("Opening Workspace...") : tUi("Go to Workspace")}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSwitchModalOpen(true)}
                  className="min-h-[46px] px-5 py-2.5 text-sm font-semibold text-[#0F5C52] bg-white border border-[#DCE3DC] hover:bg-[#E8F3F1] rounded-lg flex items-center gap-2"
                >
                  <span>{tUi("Switch Account")}</span>
                </button>
              </div>
              {workspaceError && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  {workspaceError}{' '}
                  <Link to="/login" className="font-semibold underline">
                    {tUi("Go to Sign In")}
                  </Link>
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              <div className="bg-white border border-[#E2E6E2] rounded-2xl overflow-hidden shadow-sm">
                <img
                  src={heroWorkshopImg}
                  alt={tUi("Women artisans in a Self-Help Group sewing and inspecting handmade cotton bags")}
                  className="w-full aspect-video object-cover"
                />
                <div className="p-4 sm:p-5 bg-white border-t border-[#E2E6E2] grid grid-cols-3 gap-3 text-center">
                  <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#E2E6E2]">
                    <div className="text-[11px] text-[#526058]">{tUi("Voice Languages")}</div>
                    <div className="text-sm font-bold text-[#0F5C52] mt-0.5">{tUi("TE · HI · KN · EN")}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#EEF7F0] border border-[#CFE6D4]">
                    <div className="text-[11px] text-[#526058]">{tUi("Payout Basis")}</div>
                    <div className="text-sm font-bold text-[#15803D] mt-0.5">{tUi("Accepted Units")}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F3F0FF] border border-[#DDD6FE]">
                    <div className="text-[11px] text-[#526058]">{tUi("Member Access")}</div>
                    <div className="text-sm font-bold text-[#3B2F63] mt-0.5">{tUi("Audio Summaries")}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Features */}
        <section id="features" className="py-10 sm:py-12 bg-white border-b border-[#E2E6E2]">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="max-w-2xl">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#0F5C52]">{tUi("Core Features")}</div>
              <h2 className="mt-1 text-2xl font-bold text-[#18221D] font-display">
                {tUi("Everyday operations in one straightforward workspace")}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {CORE_FEATURES.map((item) => (
                <div key={item.num} className="bg-[#FAF8F4] border border-[#E2E6E2] rounded-xl p-5 space-y-2">
                  <div className="text-xs font-bold font-mono-num text-[#0F5C52]">{item.num}</div>
                  <h3 className="text-base font-semibold text-[#18221D]">{tUi(item.title)}</h3>
                  <p className="text-sm text-[#526058] leading-relaxed">{tUi(item.body)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SwitchAccountModal open={switchModalOpen} onClose={() => setSwitchModalOpen(false)} />
    </div>
  );
}
