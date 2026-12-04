import React, { useState } from "react";
import { HelpCircle, X, ShieldAlert, Sparkles, ArrowRight } from "lucide-react";

interface DeepLinkInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DeepLinkInfoModal: React.FC<DeepLinkInfoModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-[#e2e4ea] animate-in fade-in zoom-in-95 duration-200">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-xl bg-gray-100 text-gray-500 hover:bg-gray-200 transition-colors"
          aria-label="Tutup"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-red-100 text-[#b91c1c]">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-lg font-bold text-[#111216]">
              Panduan Skema Deep Link / OAuth Native
            </h2>
            <p className="text-xs text-[#5a606e]">Kenapa tidak bisa mengetik `://` dan bagaimana cara kerjanya?</p>
          </div>
        </div>

        <div className="mt-5 space-y-4 text-xs text-[#5a606e] leading-relaxed max-h-[65vh] overflow-y-auto pr-1">
          <div className="rounded-2xl border border-red-200 bg-red-50/60 p-4 text-red-950 space-y-1.5">
            <p className="font-bold flex items-center gap-1.5 text-red-900">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Mengapa karakter `://` otomatis disaring atau tidak bisa diketik?</span>
            </p>
            <p className="text-[11px] leading-relaxed">
              Sistem input dikunci hanya menerima huruf kecil, angka, titik, dan tanda hubung (<span className="font-mono-tabular">a-z, 0-9, ., -</span>) untuk mencegah error pada skema AndroidManifest. FiiTools sudah otomatis menambahkan akhiran <span className="font-mono-tabular font-bold">://auth</span> di belakang teks yang Anda ketik! Jadi Anda <strong>cukup mengetik nama awalan rumahnya saja</strong> (contoh: <span className="font-mono-tabular font-bold">fiicloud</span>, maka sistem otomatis menjadi <span className="font-mono-tabular font-bold">fiicloud://auth</span>).
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-[#111216] text-sm">Analogi Sederhana (Kenapa Ini Diperlukan?)</h3>
            <p>
              Bayangkan APK (aplikasi HP) Anda adalah sebuah rumah. Saat pengguna menekan tombol <em>"Login dengan Google"</em> di dalam aplikasi, HP akan menyuruh pengguna keluar rumah sebentar (membuka browser Chrome) untuk memilih akun Google-nya.
            </p>
            <p>
              Setelah selesai memilih akun, Chrome bingung: <em>"Orang ini sudah selesai login, harus saya suruh pulang ke mana?"</em>
            </p>
            <p>
              Kolom <strong>Skema Deep Link</strong> ini adalah alamat rumah khusus supaya Chrome tahu cara memulangkan pengguna masuk kembali ke dalam aplikasi Anda.
            </p>
          </div>

          <div className="space-y-2 border-t border-[#e2e4ea] pt-3">
            <h3 className="font-semibold text-[#111216] text-sm">Bagaimana Cara Mengisinya?</h3>
            <ol className="list-decimal pl-4 space-y-1.5 text-xs">
              <li>Cukup ketik nama unik bebas (huruf kecil semua tanpa spasi), misal: <span className="font-mono-tabular font-bold">fiicloud</span> atau <span className="font-mono-tabular font-bold">myapp</span>.</li>
              <li>Sistem otomatis membentuk skema lengkap <span className="font-mono-tabular font-bold">fiicloud://auth</span>.</li>
              <li>Pastikan website login Anda (atau konfigurasi Firebase/Google Console OAuth) mendaftarkan Redirect URI dengan skema yang sama jika memakai alur kembali lewat browser.</li>
            </ol>
          </div>

          <div className="space-y-2 border-t border-[#e2e4ea] pt-3">
            <h3 className="font-semibold text-[#111216] text-sm">Ingin Muncul Pop-Up Daftar Akun Google HP?</h3>
            <p className="text-[11px] leading-relaxed">
              Secara bawaan, pengguna cukup login Google <strong>1x di dalam APK</strong> dan sesi login akan tersimpan otomatis agar tidak perlu login ulang. Namun, jika Anda ingin menampilkan daftar akun Google bawaan HP (<em>Google Play Services</em>), pemilik website wajib:
            </p>
            <ol className="list-decimal pl-4 space-y-1 text-[11px]">
              <li>Mendaftarkan <strong>Android OAuth Client ID</strong> di <strong>Google Cloud Console → Credentials → Android</strong> berisi <strong>Package Name</strong> APK dan <strong>SHA-1 Keystore APK</strong>.</li>
              <li>Memproses token login native (<code className="font-mono-tabular">idToken</code>) di backend website tujuan (misal lewat <code className="font-mono-tabular">signInWithIdToken</code> pada Supabase/Firebase).</li>
            </ol>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 space-y-1">
            <p className="font-semibold">Tips Praktis untuk Anda:</p>
            <p className="text-[11px]">
              FiiTools sudah menampung login Google langsung di dalam APK agar tidak terlempar ke browser. Anda tetap dapat mengosongkan kolom Deep Link ini jika website Anda sudah berjalan normal, atau mengisinya jika website memanggil callback <span className="font-mono-tabular font-semibold">skema://auth</span>.
            </p>
          </div>
        </div>

        <div className="mt-6 border-t border-[#e2e4ea] pt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="bento-btn-primary px-5 py-2.5 text-xs font-semibold"
          >
            Saya Mengerti
          </button>
        </div>
      </div>
    </div>
  );
};
