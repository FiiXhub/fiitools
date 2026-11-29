import React, { useState } from "react";
import { ChevronDown, LogIn, LogOut, ShieldCheck } from "lucide-react";
import type { SaasUser } from "../types/saas";

export type ActiveView = "console" | "web2apk" | "saas" | "blueprints" | "setup" | "admin";

interface BentoHeaderProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  currentUser: SaasUser | null;
  onOpenAuthModal: () => void;
  onLogout: () => void;
}

export const BentoHeader: React.FC<BentoHeaderProps> = ({
  activeView,
  onChangeView,
  currentUser,
  onOpenAuthModal,
  onLogout,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: "console", label: "Build Console" },
    { id: "web2apk", label: "Web ke APK" },
    { id: "saas", label: "Paket & Kuota" },
    { id: "blueprints", label: "Blueprints" },
    ...(currentUser?.isOwner
      ? [{ id: "admin" as ActiveView, label: "Owner Admin" }]
      : [{ id: "setup" as ActiveView, label: "Domain & Setup" }]),
  ];

  return (
    <header className="bento-card relative flex items-center justify-between gap-8 px-5 py-3.5 sm:px-6">
      {/* Zone 1: Single-line Brand Wordmark */}
      <a
        href="#console"
        onClick={(e) => {
          e.preventDefault();
          onChangeView("console");
        }}
        className="flex items-center gap-3 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c] rounded-lg"
      >
        <img
          src="/assets/aistudio/20261024_132559_326aee7b.png"
          alt="Logo FiiTools"
          referrerPolicy="no-referrer"
          className="h-9 w-9 rounded-xl object-contain bg-white"
        />
        <span className="font-display text-lg font-bold tracking-tight text-[#111216]">
          FiiTools
        </span>
      </a>

      {/* Zone 2: Clean 4-5 single-line nav links */}
      <nav aria-label="Navigasi utama" className="hidden md:flex items-center gap-7">
        {navItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView(item.id)}
              className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c] ${
                active
                  ? "text-[#111216] underline decoration-[#b91c1c] decoration-2 underline-offset-8"
                  : "text-[#5a606e] hover:text-[#111216]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single Primary Action (Login Modal or Account Control) */}
      <div className="relative flex items-center shrink-0">
        {!currentUser ? (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="bento-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Masuk Google / GitHub</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="bento-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              {currentUser.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.name}
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : null}
              <span className="max-w-[130px] truncate">{currentUser.name}</span>
              <ChevronDown className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-[#e2e4ea] bg-white p-3 shadow-lg">
                <div className="border-b border-[#e2e4ea] pb-2.5">
                  <p className="truncate text-xs font-bold text-[#111216]">{currentUser.name}</p>
                  <p className="truncate text-[11px] text-[#5a606e]">{currentUser.email}</p>
                  <p className="font-mono-tabular mt-1 text-[11px] font-semibold text-[#b91c1c]">
                    {currentUser.isOwner ? "Owner SaaS · Unlimited" : `${currentUser.planName} · ${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit}`}
                  </p>
                </div>
                <div className="mt-2 space-y-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onChangeView("saas");
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                  >
                    Paket, Kuota &amp; Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onChangeView("setup");
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                  >
                    Domain &amp; Konfigurasi OAuth
                  </button>
                  {currentUser.isOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onChangeView("admin");
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left font-semibold text-[#b91c1c] hover:bg-red-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Owner Command Center</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left font-medium text-[#dc2626] hover:bg-red-50"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Keluar Akun</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </header>
  );
};
