import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FiiTools — Android APK CI/CD Build Console | fiitools.web.id",
  description:
    "Platform CI/CD Android APK bergaya Full Bento Grid untuk fiitools.web.id dengan Vercel, Supabase Storage & Realtime, serta GitHub Actions.",
  icons: {
    icon: "/fiitools-logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased selection:bg-red-700 selection:text-white">
        {children}
      </body>
    </html>
  );
}
