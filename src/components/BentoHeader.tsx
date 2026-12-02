import React, { useEffect, useState } from "react";
import { ChevronDown, LogIn, LogOut, Menu, ShieldCheck, UserPlus, X } from "lucide-react";
import type { SaasUser } from "../types/saas";

export type ActiveView =
  | "console"
  | "web2apk"
  | "exe"
  | "web2exe"
  | "saas"
  | "account"
  | "support"
  | "templates"
  | "blueprints"
  | "setup"
  | "admin"
  | "privacy"
  | "terms";

interface BentoHeaderProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  currentUser: SaasUser | null;
  onOpenAuthModal: (mode?: "login" | "register") => void;
  onLogout: () => void;
}

const LANDING_ANCHORS = [
  { href: "#fitur", label: "Fitur" },
  { href: "#alur", label: "Alur Kerja" },
  { href: "#paket", label: "Paket SaaS" },
  { href: "#kontak", label: "Kontak" },
];

export const BentoHeader: React.FC<BentoHeaderProps> = ({
  activeView,
  onChangeView,
  currentUser,
  onOpenAuthModal,
  onLogout,
}) => {
  const [desktopAccountOpen, setDesktopAccountOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setDesktopAccountOpen(false);
    setMobileMenuOpen(false);
  }, [activeView, currentUser?.id]);

  const workspaceNavItems: Array<{ id: ActiveView; label: string }> = [
    { id: "console", label: "Build Studio" },
    { id: "templates", label: "Template & Starter Kit" },
    { id: "support", label: "Bantuan & Tiket" },
    { id: "saas", label: "Paket & Kuota" },
    ...(currentUser?.isOwner
      ? [
          { id: "blueprints" as ActiveView, label: "Blueprints" },
          { id: "setup" as ActiveView, label: "Domain & Setup" },
          { id: "admin" as ActiveView, label: "Owner Admin" },
        ]
      : []),
  ];

  const scrollToLandingSection = (href: string) => {
    setMobileMenuOpen(false);
    const id = href.replace(/^#/, "");
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <>
      {/* 1. DEDICATED DESKTOP NAVBAR (md and up) — Locked sticky at top */}
      <header className="hidden md:flex bento-card sticky top-3 z-40 items-center justify-between gap-6 bg-white/95 px-6 py-3.5 shadow-[0_6px_24px_rgba(17,18,22,0.06)] backdrop-blur-md">
        {/* Zone 1: Brand Wordmark */}
        <a
          href={currentUser ? "#console" : "#top"}
          onClick={(e) => {
            e.preventDefault();
            if (currentUser) {
              onChangeView("console");
            } else {
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
          className="flex items-center gap-3 whitespace-nowrap shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c]"
        >
          <img
            src="/assets/aistudio/20261024_132559_326aee7b.png"
            alt="Logo FiiTools"
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-xl object-contain bg-white"
          />
          <div className="flex flex-col leading-none">
            <span className="font-display text-lg font-bold tracking-tight text-[#111216]">
              FiiTools
            </span>
            <span className="font-mono-tabular text-[10px] font-medium text-[#5a606e]">
              fiitools.web.id
            </span>
          </div>
        </a>

        {/* Zone 2: Single-line Desktop Navigation */}
        {!currentUser ? (
          <nav aria-label="Navigasi landing desktop" className="flex items-center gap-7">
            {LANDING_ANCHORS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToLandingSection(item.href);
                }}
                className="py-1 text-sm font-medium text-[#5a606e] whitespace-nowrap shrink-0 transition-colors hover:text-[#111216] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c]"
              >
                {item.label}
              </a>
            ))}
          </nav>
        ) : (
          <nav aria-label="Navigasi workspace desktop" className="flex items-center gap-6 lg:gap-7">
            {workspaceNavItems.map((item) => {
              const active =
                item.id === "console"
                  ? activeView === "console" ||
                    activeView === "web2apk" ||
                    activeView === "exe" ||
                    activeView === "web2exe"
                  : activeView === item.id;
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
        )}

        {/* Zone 3: Desktop Auth / Account Control */}
        <div className="relative flex items-center gap-2.5 shrink-0">
          {!currentUser ? (
            <>
              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className="bento-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuthModal("register")}
                className="bento-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Daftar Gratis</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setDesktopAccountOpen((prev) => !prev)}
                className="bento-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.name}
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#111216] text-[10px] font-bold text-white">
                    {currentUser.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[130px] truncate">{currentUser.name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
              </button>

              {desktopAccountOpen && (
                <div className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-[#e2e4ea] bg-white p-3 shadow-lg">
                  <div className="border-b border-[#e2e4ea] pb-2.5">
                    <p className="truncate text-xs font-bold text-[#111216]">{currentUser.name}</p>
                    <p className="truncate text-[11px] text-[#5a606e]">{currentUser.email}</p>
                    <p className="font-mono-tabular mt-1 text-[11px] font-semibold text-[#b91c1c]">
                      {currentUser.isOwner
                        ? "Owner SaaS · Unlimited"
                        : `${currentUser.planName} · ${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit}`}
                    </p>
                  </div>
                  <div className="mt-2 space-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopAccountOpen(false);
                        onChangeView("account");
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                    >
                      Profil &amp; Pengaturan Akun
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopAccountOpen(false);
                        onChangeView("saas");
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                    >
                      Paket, Kuota &amp; Invoice
                    </button>
                    {currentUser.isOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopAccountOpen(false);
                            onChangeView("blueprints");
                          }}
                          className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                        >
                          Blueprints &amp; Skema SQL
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopAccountOpen(false);
                            onChangeView("setup");
                          }}
                          className="block w-full rounded-lg px-2.5 py-1.5 text-left font-medium text-[#111216] hover:bg-[#f4f5f7]"
                        >
                          Domain &amp; Konfigurasi OAuth
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopAccountOpen(false);
                            onChangeView("admin");
                          }}
                          className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left font-semibold text-[#b91c1c] hover:bg-red-50"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Owner Command Center</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopAccountOpen(false);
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

      {/* 2. DEDICATED MOBILE TOP APP BAR (< md) — Always visible & overflow-free */}
      <header className="md:hidden sticky top-2 z-40 bento-card bg-white/95 px-3.5 py-2.5 shadow-[0_4px_16px_rgba(17,18,22,0.06)] backdrop-blur-md">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <a
            href={currentUser ? "#console" : "#top"}
            onClick={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
              if (currentUser) {
                onChangeView("console");
              } else {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-[#b91c1c]"
          >
            <img
              src="/assets/aistudio/20261024_132559_326aee7b.png"
              alt="Logo FiiTools"
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-xl object-contain bg-white"
            />
            <div className="min-w-0 leading-tight">
              <span className="font-display block truncate text-sm font-bold text-[#111216]">
                FiiTools
              </span>
              <span className="font-mono-tabular block truncate text-[10px] text-[#5a606e]">
                {currentUser
                  ? currentUser.isOwner
                    ? "Owner · Unlimited"
                    : `${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build`
                  : "APK & EXE SaaS"}
              </span>
            </div>
          </a>

          <div className="flex items-center gap-1.5 shrink-0">
            {!currentUser ? (
              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className="bento-btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="bento-btn-secondary inline-flex min-h-[40px] max-w-[140px] items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={currentUser.name}
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#111216] text-[10px] font-bold text-white">
                    {currentUser.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="truncate">{currentUser.name.split(" ")[0]}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5a606e]" aria-hidden="true" />
              </button>
            )}

            {!currentUser && (
              <button
                type="button"
                aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e2e4ea] bg-white text-[#111216] hover:bg-[#f4f5f7]"
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Drawer / Dropdown Sheet */}
        {mobileMenuOpen && (
          <div className="mt-2.5 border-t border-[#e2e4ea] pt-2.5">
            {!currentUser ? (
              <div className="space-y-1">
                {LANDING_ANCHORS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToLandingSection(item.href);
                    }}
                    className="flex min-h-[44px] items-center rounded-xl px-3 text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
                  >
                    {item.label}
                  </a>
                ))}
                <div className="grid grid-cols-2 gap-2 pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAuthModal("login");
                    }}
                    className="bento-btn-secondary min-h-[44px] px-3 text-xs font-semibold"
                  >
                    Masuk Akun
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAuthModal("register");
                    }}
                    className="bento-btn-primary min-h-[44px] px-3 text-xs font-semibold"
                  >
                    Daftar Gratis
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="rounded-xl bg-[#f8f9fb] px-3 py-2">
                  <p className="truncate text-xs font-bold text-[#111216]">{currentUser.name}</p>
                  <p className="truncate text-[11px] text-[#5a606e]">{currentUser.email}</p>
                  <p className="font-mono-tabular mt-0.5 text-[11px] font-semibold text-[#b91c1c]">
                    {currentUser.isOwner
                      ? "Owner SaaS · Unlimited"
                      : `${currentUser.planName} · ${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onChangeView("account");
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
                >
                  Profil &amp; Pengaturan Akun
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onChangeView("saas");
                  }}
                  className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
                >
                  Paket, Kuota &amp; Invoice
                </button>
                {currentUser.isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onChangeView("blueprints");
                      }}
                      className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
                    >
                      Blueprints &amp; Skema SQL
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onChangeView("setup");
                      }}
                      className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-xs font-semibold text-[#111216] hover:bg-[#f4f5f7]"
                    >
                      Domain &amp; Konfigurasi OAuth
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onChangeView("admin");
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-[#b91c1c] hover:bg-red-50"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Owner Command Center</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-[#dc2626] hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Keluar Akun</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>
    </>
  );
};
