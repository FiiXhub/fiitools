import React from "react";
import { ArrowUpRight } from "lucide-react";

export type ActiveView = "console" | "web2apk" | "blueprints" | "setup";

interface BentoHeaderProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  onStartBuild: () => void;
}

export const BentoHeader: React.FC<BentoHeaderProps> = ({
  activeView,
  onChangeView,
  onStartBuild,
}) => {
  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: "console", label: "Build Console" },
    { id: "web2apk", label: "Web ke APK" },
    { id: "blueprints", label: "Pipeline Blueprints" },
    { id: "setup", label: "Domain & Setup" },
  ];

  return (
    <header className="bento-card flex items-center justify-between gap-8 px-5 py-3.5 sm:px-6">
      {/* Zone 1: Single-line Brand Lockup with attached logo */}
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

      {/* Zone 2: Clean single-line text navigation */}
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

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onStartBuild}
          className="bento-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
        >
          <span>New APK Build</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
};
