import React from "react";
import { FolderArchive, Download, ExternalLink, Cpu, Smartphone, Monitor, CheckCircle2 } from "lucide-react";

interface TemplateGalleryViewProps {
  onSelectPipeline: (pipeline: "console" | "web2apk" | "exe" | "web2exe") => void;
  onBackToConsole: () => void;
}

export const TemplateGalleryView: React.FC<TemplateGalleryViewProps> = ({
  onSelectPipeline,
  onBackToConsole,
}) => {
  const templates = [
    {
      id: "android-gradle",
      title: "Android Gradle WebView Standard",
      category: "Build .APK Langsung",
      pipeline: "console" as const,
      desc: "Proyek standar Android Studio / Gradle dengan MainActivity.java, layout activity_main.xml, dan konfigurasi minSdk 24 yang siap dikompilasi oleh Server Fii JDK 21.",
      files: ["build.gradle", "app/build.gradle", "AndroidManifest.xml", "gradlew"],
      badge: "Gradle 8.11",
    },
    {
      id: "web-vite-react",
      title: "React + Vite SPA Web Template",
      category: "Web ke .APK / .EXE",
      pipeline: "web2apk" as const,
      desc: "Template web modern berbasis React 18, Tailwind CSS, dan Vite dengan file package.json, index.html, dan script build otomatis yang didukung penuh oleh Node 22.",
      files: ["package.json", "index.html", "src/App.tsx", "vite.config.ts"],
      badge: "Rekomendasi Full-Stack",
    },
    {
      id: "electron-desktop",
      title: "Electron Windows Desktop Boilerplate",
      category: "Build .EXE Langsung",
      pipeline: "exe" as const,
      desc: "Proyek desktop Electron x64 dengan package.json, main.cjs (main process), preload.cjs, dan konfigurasi electron-builder untuk menghasilkan Portable .exe mandiri.",
      files: ["package.json", "electron/main.cjs", "electron/preload.cjs", "build/icon.ico"],
      badge: "Windows x64 Portable",
    },
    {
      id: "html-static",
      title: "HTML5 + Tailwind Single Page Static",
      category: "Web ke .APK & .EXE",
      pipeline: "web2exe" as const,
      desc: "Template HTML statis instan dengan Tailwind CDN, viewport mobile meta, dan tombol aksi interaktif yang langsung berjalan mulus di Android WebView & Windows .EXE.",
      files: ["index.html", "assets/style.css", "assets/app.js"],
      badge: "Zero-Config",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bento-card flex flex-col justify-between p-6 sm:flex-row sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-100 text-[#b91c1c]">
              <FolderArchive className="h-4 w-4" />
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111216]">
              Galeri Template &amp; Starter Kit Siap Build
            </h1>
          </div>
          <p className="mt-1 text-xs text-[#5a606e]">
            Pilih template proyek siap pakai untuk mempercepat proses kompilasi APK atau .EXE pertama Anda.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToConsole}
            className="bento-btn-secondary px-4 py-2 text-xs font-semibold"
          >
            ← Kembali ke Build Studio
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {templates.map((tpl) => (
          <div key={tpl.id} className="bento-card flex flex-col justify-between p-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-md border border-[#e2e4ea] bg-[#f8f9fb] px-2.5 py-1 text-[11px] font-bold text-[#111216]">
                  {tpl.category}
                </span>
                <span className="font-mono-tabular rounded-md bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-[#b91c1c]">
                  {tpl.badge}
                </span>
              </div>

              <div>
                <h3 className="font-display text-lg font-bold text-[#111216]">{tpl.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">{tpl.desc}</p>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-[#111216] mb-1.5">Struktur Berkas Utama:</p>
                <div className="flex flex-wrap gap-1.5">
                  {tpl.files.map((file) => (
                    <span
                      key={file}
                      className="font-mono-tabular rounded-lg border border-[#e2e4ea] bg-[#f8f9fb] px-2.5 py-1 text-[10px] text-[#5a606e]"
                    >
                      {file}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-[#e2e4ea] pt-4 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>100% Lulus Validasi Server Fii</span>
              </span>
              <button
                type="button"
                onClick={() => onSelectPipeline(tpl.pipeline)}
                className="bento-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
              >
                <span>Gunakan Mode Ini</span>
                <span>→</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
