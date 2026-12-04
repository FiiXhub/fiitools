import React, { useState } from "react";
import { MessageSquare, Plus, Send, LifeBuoy, CheckCircle2, Clock } from "lucide-react";
import type { SaasUser } from "../types/saas";
import { ModernSelect } from "./ModernSelect";

export interface SupportTicket {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category: "build_failed" | "keystore" | "billing" | "custom_domain" | "other";
  message: string;
  status: "open" | "in_progress" | "resolved";
  createdAt: string;
  adminReply?: string;
}

interface SupportTicketsViewProps {
  currentUser: SaasUser | null;
  tickets: SupportTicket[];
  onCreateTicket: (subject: string, category: SupportTicket["category"], message: string) => void;
  onAdminReply?: (ticketId: string, reply: string, status: SupportTicket["status"]) => void;
  onBackToConsole: () => void;
}

export const SupportTicketsView: React.FC<SupportTicketsViewProps> = ({
  currentUser,
  tickets,
  onCreateTicket,
  onAdminReply,
  onBackToConsole,
}) => {
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<SupportTicket["category"]>("build_failed");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyStatus, setReplyStatus] = useState<Record<string, SupportTicket["status"]>>({});
  const [activeTab, setActiveTab] = useState<"my" | "new" | "all">("my");

  const myTickets = currentUser?.isOwner
    ? tickets
    : tickets.filter((t) => t.userId === currentUser?.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      onCreateTicket(subject.trim(), category, message.trim());
      setSubject("");
      setMessage("");
      setActiveTab("my");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bento-card flex flex-col justify-between p-6 sm:flex-row sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-100 text-[#b91c1c]">
              <LifeBuoy className="h-4 w-4" />
            </span>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#111216]">
              Pusat Dukungan &amp; Tiket Kendala
            </h1>
          </div>
          <p className="mt-1 text-xs text-[#5a606e]">
            Butuh bantuan terkait kompilasi APK, keystore rilis, atau kuota SaaS? Kirim tiket ke tim Server Fii kami.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToConsole}
            className="bento-btn-secondary min-h-[40px] px-4 py-2 text-xs font-semibold whitespace-nowrap"
          >
            ← Kembali ke Build Studio
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-4">
          <div className="bento-card p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-[#111216]">Menu Tiket</h2>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setActiveTab("my")}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  activeTab === "my" ? "bg-[#b91c1c] text-white" : "bg-[#f8f9fb] text-[#111216] hover:bg-[#e2e4ea]"
                }`}
              >
                <span>{currentUser?.isOwner ? "Semua Tiket Pengguna" : "Tiket Saya"}</span>
                <span className="font-mono-tabular rounded-md bg-white/20 px-2 py-0.5 text-[10px]">
                  {myTickets.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("new")}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                  activeTab === "new" ? "bg-[#b91c1c] text-white" : "bg-[#f8f9fb] text-[#111216] hover:bg-[#e2e4ea]"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  <span>Buat Tiket Baru</span>
                </span>
              </button>
            </div>
          </div>

          <div className="bento-card p-5 space-y-2.5 text-xs text-[#5a606e]">
            <p className="font-semibold text-[#111216]">Jam Operasional Dukungan Server Fii</p>
            <p>Senin – Minggu: 24/7 Real-Time Response untuk akun Pro &amp; Enterprise.</p>
            <p className="font-mono-tabular text-[11px] text-[#b91c1c]">Respon rata-rata: &lt; 15 menit</p>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-8">
          {activeTab === "new" ? (
            <div className="bento-card p-6">
              <h2 className="font-display text-lg font-bold text-[#111216]">Kirim Tiket Kendala Baru</h2>
              <p className="mt-0.5 text-xs text-[#5a606e]">
                Sertakan Run ID build jika mengalami kegagalan kompilasi APK atau .EXE agar tim dapat langsung memeriksa log Server Fii.
              </p>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="ticket-subject" className="block text-xs font-semibold text-[#111216]">
                    Judul Kendala
                  </label>
                  <input
                    id="ticket-subject"
                    type="text"
                    required
                    maxLength={100}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Contoh: Error Gradle build #AB12CD - Unresolved reference"
                    className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] px-3.5 py-2.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="ticket-category" className="block text-xs font-semibold text-[#111216]">
                    Kategori Masalah
                  </label>
                  <ModernSelect<SupportTicket["category"]>
                    id="ticket-category"
                    ariaLabel="Kategori Masalah"
                    className="mt-1.5"
                    value={category}
                    onChange={(val) => setCategory(val)}
                    options={[
                      { value: "build_failed", label: "Kompilasi Build Gagal (.APK / .EXE)" },
                      { value: "keystore", label: "Key Rilis & Keystore GitHub Secrets" },
                      { value: "billing", label: "Paket SaaS, Upgrade & Kuota Bulanan" },
                      { value: "custom_domain", label: "Domain Custom & OAuth Setup" },
                      { value: "other", label: "Pertanyaan Umum Lainnya" },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="ticket-message" className="block text-xs font-semibold text-[#111216]">
                    Deskripsi Detail &amp; Run ID (Jika ada)
                  </label>
                  <textarea
                    id="ticket-message"
                    required
                    rows={6}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Jelaskan kendala Anda secara rinci, cantumkan Run ID build atau URL repo GitHub Anda..."
                    className="mt-1.5 w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="bento-btn-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-xs font-semibold"
                >
                  <Send className="h-4 w-4" />
                  <span>Kirim Tiket Dukungan</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              {myTickets.length === 0 ? (
                <div className="bento-card p-12 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100 text-[#5a606e]">
                    <MessageSquare className="h-6 w-6" />
                  </div>
                  <h3 className="font-display text-base font-bold text-[#111216]">Belum ada tiket dukungan</h3>
                  <p className="text-xs text-[#5a606e]">
                    Anda belum pernah mengirimkan tiket kendala. Klik tombol di bawah untuk membuat tiket baru.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("new")}
                    className="bento-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Buat Tiket Baru</span>
                  </button>
                </div>
              ) : (
                myTickets.map((ticket) => (
                  <div key={ticket.id} className="bento-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e4ea] pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-[11px] font-semibold text-[#5a606e]">
                            #{ticket.id.slice(0, 8)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                              ticket.status === "resolved"
                                ? "bg-green-100 text-green-800"
                                : ticket.status === "in_progress"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-800"
                            }`}
                          >
                            {ticket.status === "resolved" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            <span>{ticket.status.replace("_", " ")}</span>
                          </span>
                          <span className="rounded-md border border-[#e2e4ea] bg-[#f8f9fb] px-2 py-0.5 text-[10px] font-semibold text-[#111216]">
                            {ticket.category.replace("_", " ")}
                          </span>
                        </div>
                        <h3 className="font-display mt-1 text-sm font-bold text-[#111216]">{ticket.subject}</h3>
                      </div>
                      <span className="font-mono-tabular text-[10px] text-[#5a606e]">
                        {new Date(ticket.createdAt).toLocaleString("id-ID")}
                      </span>
                    </div>

                    <div className="text-xs text-[#5a606e] leading-relaxed bg-[#f8f9fb] rounded-xl p-3.5 border border-[#e2e4ea]">
                      <p className="font-semibold text-[#111216] mb-1">Pesan dari {ticket.userName} ({ticket.userEmail}):</p>
                      <p className="whitespace-pre-wrap">{ticket.message}</p>
                    </div>

                    {ticket.adminReply && (
                      <div className="text-xs text-emerald-900 leading-relaxed bg-emerald-50 rounded-xl p-3.5 border border-emerald-200">
                        <p className="font-semibold text-emerald-950 mb-1">Balasan Resmi Server Fii Owner:</p>
                        <p className="whitespace-pre-wrap">{ticket.adminReply}</p>
                      </div>
                    )}

                    {currentUser?.isOwner && onAdminReply && (
                      <div className="space-y-2.5 pt-2 border-t border-[#e2e4ea]">
                        <p className="text-xs font-bold text-[#111216]">Balas Sebagai Owner Server Fii:</p>
                        <textarea
                          rows={3}
                          value={replyText[ticket.id] ?? ""}
                          onChange={(e) => setReplyText({ ...replyText, [ticket.id]: e.target.value })}
                          placeholder="Tulis balasan atau solusi teknis..."
                          className="w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] p-3 text-xs text-[#111216] focus:border-[#b91c1c] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="w-48">
                            <ModernSelect<SupportTicket["status"]>
                              ariaLabel="Status balasan tiket"
                              value={replyStatus[ticket.id] ?? ticket.status}
                              onChange={(val) =>
                                setReplyStatus({
                                  ...replyStatus,
                                  [ticket.id]: val,
                                })
                              }
                              options={[
                                { value: "open", label: "Status: Open" },
                                { value: "in_progress", label: "Status: In Progress" },
                                { value: "resolved", label: "Status: Resolved (Selesai)" },
                              ]}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const reply = replyText[ticket.id];
                              if (!reply?.trim()) return;
                              onAdminReply(
                                ticket.id,
                                reply.trim(),
                                replyStatus[ticket.id] ?? ticket.status
                              );
                              setReplyText({ ...replyText, [ticket.id]: "" });
                            }}
                            className="bento-btn-primary min-h-[40px] px-4 py-2 text-xs font-semibold whitespace-nowrap"
                          >
                            Kirim Balasan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
