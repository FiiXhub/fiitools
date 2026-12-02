import React from "react";
import { Mail } from "lucide-react";
import type { OwnerContactInfo } from "../types/saas";

interface OwnerSocialIconsProps {
  contact?: Partial<OwnerContactInfo> | null;
  size?: "sm" | "md";
  className?: string;
}

export const OwnerSocialIcons: React.FC<OwnerSocialIconsProps> = ({
  contact,
  size = "md",
  className = "",
}) => {
  const whatsappUrl = contact?.whatsappUrl || "https://wa.me/62895386427676";
  const mailHref = `mailto:${contact?.email || "fiihostdev@gmail.com"}`;
  const tiktokUrl = contact?.tiktokUrl || "https://www.tiktok.com/@fiicruzh";
  const instagramUrl = contact?.instagramUrl || "https://www.instagram.com/fiicruzh";

  const boxClass =
    size === "sm"
      ? "h-9 w-9 rounded-xl"
      : "h-11 w-11 rounded-xl";
  const iconClass = size === "sm" ? "h-4 w-4" : "h-5 w-5";

  return (
    <div className={`flex flex-wrap items-center gap-2.5 ${className}`}>
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Hubungi via WhatsApp"
        title="WhatsApp"
        className={`inline-flex ${boxClass} items-center justify-center border border-[#16a34a]/25 bg-[#16a34a] text-white transition-transform hover:-translate-y-0.5 hover:bg-[#15803d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]`}
      >
        <svg viewBox="0 0 24 24" className={`${iconClass} fill-current`} aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.8 14.12c-.24.68-1.42 1.3-1.97 1.38-.51.08-1.15.11-1.85-.11-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.38.79-.38.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.33.02.53-.1.2-.15.33-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.36 1.46.3.15.47.12.64-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.5.22.57.34.08.12.08.7-.16 1.38z" />
        </svg>
      </a>

      <a
        href={mailHref}
        aria-label="Kirim Email"
        title="Email"
        className={`inline-flex ${boxClass} items-center justify-center border border-[#e2e4ea] bg-white text-[#b91c1c] transition-all hover:-translate-y-0.5 hover:border-[#b91c1c] hover:bg-red-50/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]`}
      >
        <Mail className={iconClass} aria-hidden="true" />
      </a>

      <a
        href={tiktokUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Kunjungi TikTok"
        title="TikTok"
        className={`inline-flex ${boxClass} items-center justify-center border border-[#111216] bg-[#111216] text-white transition-all hover:-translate-y-0.5 hover:bg-[#262933] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]`}
      >
        <svg viewBox="0 0 24 24" className={`${iconClass} fill-current`} aria-hidden="true">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.76a4.85 4.85 0 0 1-1.01-.07z" />
        </svg>
      </a>

      <a
        href={instagramUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Kunjungi Instagram"
        title="Instagram"
        className={`inline-flex ${boxClass} items-center justify-center border border-[#e2e4ea] bg-white text-[#111216] transition-all hover:-translate-y-0.5 hover:border-[#b91c1c] hover:text-[#b91c1c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]`}
      >
        <svg viewBox="0 0 24 24" className={iconClass} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      </a>
    </div>
  );
};
