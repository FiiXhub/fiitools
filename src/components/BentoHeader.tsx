import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ChevronDown,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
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
  { href: "#preview", label: "Pratinjau" },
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
  const desktopDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDesktopAccountOpen(false);
    setMobileMenuOpen(false);
  }, [activeView, currentUser?.id]);

  // Close desktop account dropdown on outside click or Escape
  useEffect(() => {
    if (!desktopAccountOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        desktopDropdownRef.current &&
        !desktopDropdownRef.current.contains(e.target as Node)
      ) {
        setDesktopAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDesktopAccountOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [desktopAccountOpen]);

  // Lock body scroll & support Escape when floating mobile drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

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
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <>
      {/* 1. DEDICATED DESKTOP NAVBAR (md and up) — Locked fixed 3-zone contract */}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-40 hidden px-6 md:block lg:px-8">
        <header className="pointer-events-auto mx-auto flex max-w-[1360px] items-center justify-between gap-8 bento-card bg-white/95 px-6 py-3 shadow-[0_10px_30px_rgba(17,18,22,0.08)] backdrop-blur-md">
          {/* Zone 1: Single-line Brand Wordmark */}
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
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-xl transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c]"
          >
            <img
              src="/assets/aistudio/20261024_132559_326aee7b.png"
              alt="Logo FiiTools"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-xl object-contain bg-white"
            />
            <span className="font-display text-lg font-bold tracking-tight text-[#111216] whitespace-nowrap shrink-0">
              FiiTools
            </span>
          </a>

          {/* Zone 2: Single-line Desktop Navigation */}
          {!currentUser ? (
            <nav aria-label="Navigasi landing desktop" className="flex items-center gap-6 lg:gap-7">
              {LANDING_ANCHORS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToLandingSection(item.href);
                  }}
                  className="py-1 text-sm font-medium text-[#5a606e] whitespace-nowrap shrink-0 transition-colors hover:text-[#111216] hover:underline hover:decoration-[#b91c1c]/60 hover:underline-offset-8 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c]"
                >
                  {item.label}
                </a>
              ))}
            </nav>
        ) : (
          <nav
            aria-label="Navigasi workspace desktop"
            className="flex min-w-0 items-center gap-4 overflow-x-auto lg:gap-6"
          >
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
                  className={`relative cursor-pointer py-1 text-[13px] lg:text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b91c1c] ${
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
        <div ref={desktopDropdownRef} className="relative flex items-center gap-2.5 shrink-0">
          {!currentUser ? (
            <>
              <button
                type="button"
                onClick={() => onOpenAuthModal("login")}
                className="bento-btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuthModal("register")}
                className="bento-btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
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
                aria-expanded={desktopAccountOpen}
                className="bento-btn-secondary inline-flex min-h-[40px] items-center gap-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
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
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#5a606e] transition-transform duration-150 ${
                    desktopAccountOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {desktopAccountOpen && (
                <div className="bento-enter absolute right-0 top-12 z-50 w-64 rounded-2xl border border-[#e2e4ea] bg-white p-3 shadow-xl">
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
                      className="block w-full cursor-pointer rounded-xl px-2.5 py-2 text-left font-medium text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                    >
                      Profil &amp; Pengaturan Akun
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDesktopAccountOpen(false);
                        onChangeView("saas");
                      }}
                      className="block w-full cursor-pointer rounded-xl px-2.5 py-2 text-left font-medium text-[#111216] transition-colors hover:bg-[#f4f5f7]"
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
                          className="block w-full cursor-pointer rounded-xl px-2.5 py-2 text-left font-medium text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                        >
                          Blueprints &amp; Skema SQL
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopAccountOpen(false);
                            onChangeView("setup");
                          }}
                          className="block w-full cursor-pointer rounded-xl px-2.5 py-2 text-left font-medium text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                        >
                          Domain &amp; Konfigurasi OAuth
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDesktopAccountOpen(false);
                            onChangeView("admin");
                          }}
                          className="flex w-full cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-2 text-left font-semibold text-[#b91c1c] transition-colors hover:bg-red-50"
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
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-2 text-left font-medium text-[#dc2626] transition-colors hover:bg-red-50"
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
      </div>

      {/* 2. DEDICATED MOBILE TOP APP BAR (< md) — Locked fixed compact single-row height; NEVER expands inline */}
      <div className="pointer-events-none fixed inset-x-0 top-2 z-40 px-3.5 md:hidden">
        <header className="pointer-events-auto mx-auto max-w-[1360px] bento-card bg-white/95 px-3.5 py-2 shadow-[0_8px_24px_rgba(17,18,22,0.08)] backdrop-blur-md">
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
              className="flex items-center gap-2 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-[#b91c1c]"
            >
              <img
                src="/assets/aistudio/20261024_132559_326aee7b.png"
                alt="Logo FiiTools"
                referrerPolicy="no-referrer"
                className="h-7 w-7 shrink-0 rounded-lg object-contain bg-white"
              />
              <div className="min-w-0 leading-tight">
                <span className="font-display block truncate text-sm font-bold text-[#111216]">
                  FiiTools
                </span>
                {currentUser && (
                  <span className="font-mono-tabular block truncate text-[10px] text-[#5a606e]">
                    {currentUser.isOwner
                      ? "Owner · Unlimited"
                      : `${currentUser.monthlyBuildUsed}/${currentUser.monthlyBuildLimit} build`}
                  </span>
                )}
              </div>
            </a>

            <div className="flex items-center gap-2 shrink-0">
              {!currentUser && !mobileMenuOpen && (
                <button
                  type="button"
                  onClick={() => onOpenAuthModal("login")}
                  className="bento-btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Masuk</span>
                </button>
              )}

              {currentUser && (
                <button
                  type="button"
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="bento-btn-secondary inline-flex min-h-[40px] max-w-[144px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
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
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-[#5a606e] transition-transform duration-150 ${
                      mobileMenuOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
              )}

              {!currentUser && (
                <button
                  type="button"
                  aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="bento-btn-secondary inline-flex h-[40px] w-[40px] items-center justify-center p-0 text-[#111216]"
                >
                  {mobileMenuOpen ? (
                    <X className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
                  ) : (
                    <Menu className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>
        </header>
      </div>

      {/* 3. FLOATING PORTAL MOBILE DRAWER (< md) — Overlay sheet that NEVER pushes page cards down */}
      {mobileMenuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu navigasi mobile"
          >
            {/* Dimmed backdrop */}
            <div
              className="fixed inset-0 bg-[#111216]/35 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />

            {/* Floating Drawer Sheet anchored right under header */}
            <div className="bento-enter fixed inset-x-3 top-2 max-h-[calc(100vh-16px)] overflow-y-auto rounded-3xl border border-[#e2e4ea] bg-white p-3.5 shadow-2xl">
              <div className="flex items-center justify-between gap-2 border-b border-[#e2e4ea] pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/assets/aistudio/20261024_132559_326aee7b.png"
                    alt="Logo FiiTools"
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 shrink-0 rounded-xl object-contain bg-white"
                  />
                  <div className="min-w-0 leading-tight">
                    <p className="font-display truncate text-sm font-bold text-[#111216]">
                      FiiTools
                    </p>
                    <p className="font-mono-tabular truncate text-[10px] text-[#5a606e]">
                      fiitools.web.id
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup menu"
                  className="bento-btn-secondary inline-flex h-[40px] w-[40px] items-center justify-center p-0"
                >
                  <X className="h-4 w-4 text-[#111216]" aria-hidden="true" />
                </button>
              </div>

              {!currentUser ? (
                <div className="mt-2.5 space-y-1">
                  {LANDING_ANCHORS.map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToLandingSection(item.href);
                      }}
                      className="flex min-h-[44px] items-center justify-between rounded-xl px-3 text-xs font-semibold text-[#111216] transition-colors hover:bg-[#f4f5f7] active:bg-[#eceef3]"
                    >
                      <span>{item.label}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                    </a>
                  ))}
                  <div className="grid grid-cols-2 gap-2 border-t border-[#e2e4ea] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuthModal("login");
                      }}
                      className="bento-btn-secondary min-h-[44px] px-3 text-xs font-semibold whitespace-nowrap"
                    >
                      Masuk Akun
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuthModal("register");
                      }}
                      className="bento-btn-primary min-h-[44px] px-3 text-xs font-semibold whitespace-nowrap"
                    >
                      Daftar Gratis
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2.5 space-y-1">
                  <div className="mb-2 rounded-2xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5">
                    <p className="truncate text-xs font-bold text-[#111216]">{currentUser.name}</p>
                    <p className="truncate text-[11px] text-[#5a606e]">{currentUser.email}</p>
                    <p className="font-mono-tabular mt-1 text-[11px] font-semibold text-[#b91c1c]">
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
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-semibold text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                  >
                    <span>Profil &amp; Pengaturan Akun</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onChangeView("saas");
                    }}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-semibold text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                  >
                    <span>Paket, Kuota &amp; Invoice</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                  </button>
                  {currentUser.isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onChangeView("blueprints");
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-semibold text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                      >
                        <span>Blueprints &amp; Skema SQL</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onChangeView("setup");
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-semibold text-[#111216] transition-colors hover:bg-[#f4f5f7]"
                      >
                        <span>Domain &amp; Konfigurasi OAuth</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#5a606e]" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onChangeView("admin");
                        }}
                        className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-[#b91c1c] transition-colors hover:bg-red-50"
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
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold text-[#dc2626] transition-colors hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>Keluar Akun</span>
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
