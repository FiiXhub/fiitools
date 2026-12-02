import React from "react";
import {
  CreditCard,
  Layers,
  ShieldCheck,
  User,
  Wrench,
} from "lucide-react";
import type { ActiveView } from "./BentoHeader";
import type { SaasUser } from "../types/saas";

interface MobileBottomNavProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  currentUser: SaasUser;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  onChangeView,
  currentUser,
}) => {
  const items: Array<{
    id: ActiveView;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: "console", label: "Studio", icon: Layers },
    { id: "saas", label: "Paket", icon: CreditCard },
    ...(currentUser.isOwner
      ? [
          { id: "setup" as ActiveView, label: "Setup", icon: Wrench },
          { id: "admin" as ActiveView, label: "Owner", icon: ShieldCheck },
        ]
      : [{ id: "account" as ActiveView, label: "Akun", icon: User }]),
  ];

  const gridColsClass = currentUser.isOwner ? "grid-cols-4" : "grid-cols-3";

  return (
    <nav
      aria-label="Navigasi bawah mobile"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#e2e4ea] bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(17,18,22,0.06)]"
    >
      <div className={`mx-auto grid max-w-md ${gridColsClass}`}>
        {items.map((item) => {
          const Icon = item.icon;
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
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#b91c1c] ${
                active ? "text-[#b91c1c]" : "text-[#5a606e] hover:text-[#111216]"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-8 rounded-full bg-[#b91c1c]"
                />
              )}
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
