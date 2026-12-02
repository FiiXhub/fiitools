import React from "react";
import { ArrowLeft, FileText, ShieldCheck } from "lucide-react";

interface LegalViewProps {
  page: "privacy" | "terms";
  onChangePage: (page: "privacy" | "terms") => void;
  onBack: () => void;
}

export const LegalView: React.FC<LegalViewProps> = ({ page, onChangePage, onBack }) => {
  const isPrivacy = page === "privacy";

  return (
    <div className="space-y-4 bento-enter">
      <section className="bento-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e4ea] pb-5">
          <div>
            <p className="font-mono-tabular text-xs font-semibold text-[#b91c1c]">
              fiitools.web.id · Dokumen Hukum &amp; Kepatuhan SaaS
            </p>
            <h1 className="font-display mt-1.5 text-2xl font-bold tracking-tight text-[#111216] sm:text-3xl">
              {isPrivacy ? "Kebijakan Privasi (Privacy Policy)" : "Syarat & Ketentuan Layanan"}
            </h1>
            <p className="font-mono-tabular mt-1 text-xs text-[#5a606e]">
              Pembaruan Terakhir: 2 Desember 2026 · Berlaku untuk Platform Web &amp; API FiiTools
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-2 rounded-xl bg-[#f4f5f7] p-1">
              <button
                type="button"
                onClick={() => onChangePage("privacy")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  isPrivacy ? "bg-white text-[#111216] shadow-xs" : "text-[#5a606e] hover:text-[#111216]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                <span>Privasi</span>
              </button>
              <button
                type="button"
                onClick={() => onChangePage("terms")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  !isPrivacy ? "bg-white text-[#111216] shadow-xs" : "text-[#5a606e] hover:text-[#111216]"
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-[#b91c1c]" aria-hidden="true" />
                <span>Syarat &amp; Ketentuan</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onBack}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali</span>
            </button>
          </div>
        </div>

        {isPrivacy ? (
          <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#5a606e]">
            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                1. Data yang Kami Kumpulkan
              </h2>
              <p className="mt-2">
                Saat Anda mendaftar atau masuk ke FiiTools SaaS (<strong>fiitools.web.id</strong>),
                kami hanya memproses informasi identitas dasar sesuai metode login yang Anda pilih:
              </p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>Google OAuth 2.0</strong>: alamat email terverifikasi, nama tampilan, dan
                  URL foto profil (<span className="font-mono-tabular">openid email profile</span>).
                </li>
                <li>
                  <strong>GitHub OAuth</strong>: email akun GitHub, username GitHub, serta akses baca
                  daftar repository (<span className="font-mono-tabular">read:user user:email repo</span>)
                  hanya ketika Anda menghubungkan akun GitHub untuk mengambil proyek.
                </li>
                <li>
                  <strong>Email &amp; Kata Sandi</strong>: alamat email, nama tampilan, dan hash kata
                  sandi terenkripsi <span className="font-mono-tabular">scrypt</span> dengan salt unik.
                </li>
                <li>
                  <strong>Keamanan Anti-Penyalahgunaan</strong>: hash alamat IP (SHA-256 non-reversibel)
                  serta cookie perangkat acak untuk mencegah pembuatan akun gratis berganda dan
                  brute-force API.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                2. Isolasi Penyimpanan Proyek &amp; Retensi Artefak
              </h2>
              <p className="mt-2">
                Seluruh file arsip sumber (<span className="font-mono-tabular">.zip</span>) yang
                Anda unggah disimpan ke direktori privat terisolasi per akun (
                <span className="font-mono-tabular">uploads/&lt;user_id&gt;/</span>) via Signed URL.
                Arsip sumber mentah otomatis dibersihkan berkala setelah kompilasi (maksimal 2 jam),
                sedangkan file hasil kompilasi <span className="font-mono-tabular">.apk</span> dapat
                diunduh hingga masa retensi 7 hari atau dapat Anda hapus kapan saja dari Riwayat Build.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                3. Keamanan Sesi, Log Tersanitasi &amp; Pihak Ketiga
              </h2>
              <p className="mt-2">
                Sesi login dienkripsi dengan AES-256-GCM dan disimpan pada cookie{" "}
                <span className="font-mono-tabular">HttpOnly</span>,{" "}
                <span className="font-mono-tabular">SameSite=Lax</span>. Log diagnosa build yang
                ditampilkan di antarmuka otomatis menyensor token akses, Bearer header, dan endpoint
                internal penyimpanan cloud. Kami tidak menjual atau membagikan data pribadi maupun kode
                sumber pengguna ke pihak ketiga untuk keperluan iklan.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                4. Penghapusan Akun &amp; Kontak Privasi
              </h2>
              <p className="mt-2">
                Anda dapat menghapus riwayat build dan artefak APK langsung melalui tombol{" "}
                <strong>Hapus</strong> pada dashboard, atau mengajukan penghapusan akun penuh dengan
                menghubungi pengelola resmi di{" "}
                <a href="mailto:fiihostdev@gmail.com" className="font-semibold text-[#b91c1c] hover:underline">
                  fiihostdev@gmail.com
                </a>{" "}
                atau WhatsApp{" "}
                <a
                  href="https://wa.me/62895386427676"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#b91c1c] hover:underline"
                >
                  0895386427676
                </a>
                .
              </p>
            </section>
          </div>
        ) : (
          <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#5a606e]">
            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                1. Ruang Lingkup Layanan FiiTools SaaS
              </h2>
              <p className="mt-2">
                FiiTools menyediakan layanan cloud untuk mengompilasi proyek Android Gradle menjadi file
                <span className="font-mono-tabular"> .apk</span> serta membungkus website live, kode HTML,
                bundel ZIP Vite/React, atau repository GitHub menjadi aplikasi Android WebView.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                2. Kebijakan Penggunaan yang Wajar &amp; Legalitas Aplikasi
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  Pengguna bertanggung jawab penuh atas seluruh kode sumber, URL website, nama paket,
                  ikon, dan konten yang dikompilasi melalui FiiTools.
                </li>
                <li>
                  Dilarang keras menggunakan layanan untuk membangun aplikasi malware, spyware,
                  phishing, judi online, atau pelanggaran hak cipta. Akun pelanggar akan diblokir
                  permanen tanpa pengembalian dana.
                </li>
                <li>
                  Satu perangkat/jaringan hanya berhak atas 1 akun paket Starter gratis untuk mencegah
                  penyalahgunaan kuota runner CI/CD.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                3. Paket Langganan, Kuota &amp; Penagihan
              </h2>
              <p className="mt-2">
                Kuota build bulanan diperbarui sesuai periode siklus paket aktif (Starter, Pro Developer,
                atau Studio Enterprise). Invoice upgrade yang diterbitkan dapat dibatalkan kapan saja
                selama berstatus menunggu pembayaran. Setelah invoice diverifikasi lunas oleh Owner
                Admin, kuota dan batas ukuran arsip langsung aktif secara real-time.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-bold text-[#111216]">
                4. Penafian Ketersediaan &amp; Dukungan Teknis
              </h2>
              <p className="mt-2">
                Kompilasi berjalan pada infrastruktur runner cloud JDK 21 &amp; Node 22. FiiTools
                berupaya menjaga keandalan penuh, namun kegagalan build akibat konflik dependensi
                atau kesalahan skrip di dalam proyek pengguna menjadi tanggung jawab pemilik proyek.
                Untuk bantuan teknis, hubungi{" "}
                <a href="mailto:fiihostdev@gmail.com" className="font-semibold text-[#b91c1c] hover:underline">
                  fiihostdev@gmail.com
                </a>
                .
              </p>
            </section>
          </div>
        )}
      </section>
    </div>
  );
};
