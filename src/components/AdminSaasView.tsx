import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { AdminOverviewResponse, PlanId, SaasInvoice, SecurityAuditRow } from "../types/saas";
import { ModernSelect } from "./ModernSelect";

interface AdminSaasViewProps {
  authHeaders: () => Record<string, string>;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export const AdminSaasView: React.FC<AdminSaasViewProps> = ({ authHeaders }) => {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [userSearch, setUserSearch] = useState("");
  const [userPlanFilter, setUserPlanFilter] = useState<"all" | PlanId | "banned">("all");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<
    "all" | SaasInvoice["status"]
  >("all");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<
    "all" | SecurityAuditRow["severity"]
  >("all");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/overview", { headers: authHeaders() });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Gagal memuat panel Owner SaaS.");
      }
      setData(json as AdminOverviewResponse);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat data Admin.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handlePlanChange = async (userId: string, planId: PlanId) => {
    setBusyId(userId);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ planId }),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Gagal mengubah paket pengguna.");
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengubah paket.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleBan = async (userId: string) => {
    setBusyId(userId);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/toggle-ban`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Gagal mengubah status blokir pengguna.");
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengubah status blokir.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResetQuota = async (userId: string) => {
    setBusyId(userId);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/reset-quota`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Gagal mereset kuota pengguna.");
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mereset kuota.");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkInvoicePaid = async (invoiceId: string) => {
    setBusyId(invoiceId);
    try {
      const res = await fetch(`/api/admin/invoices/${encodeURIComponent(invoiceId)}/mark-paid`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Gagal mengaktifkan invoice.");
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengaktifkan invoice.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelInvoice = async (invoiceId: string) => {
    setBusyId(invoiceId);
    try {
      const res = await fetch(`/api/admin/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const j = await res.json();
        throw new Error(j.error || "Gagal membatalkan invoice.");
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal membatalkan invoice.");
    } finally {
      setBusyId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!data?.users) return [];
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      const matchesFilter =
        userPlanFilter === "all"
          ? true
          : userPlanFilter === "banned"
          ? u.is_banned
          : u.plan_id === userPlanFilter;
      const matchesQuery =
        !q ||
        u.email.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        (u.github_login || "").toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [data?.users, userPlanFilter, userSearch]);

  const filteredInvoices = useMemo(() => {
    if (!data?.invoices) return [];
    if (invoiceStatusFilter === "all") return data.invoices;
    return data.invoices.filter((inv) => inv.status === invoiceStatusFilter);
  }, [data?.invoices, invoiceStatusFilter]);

  const filteredAuditLogs = useMemo(() => {
    if (!data?.auditLogs) return [];
    const q = auditSearch.trim().toLowerCase();
    return data.auditLogs.filter((log) => {
      const matchSev = auditSeverityFilter === "all" || log.severity === auditSeverityFilter;
      const matchQuery =
        !q ||
        log.action.toLowerCase().includes(q) ||
        (log.actor_email || "").toLowerCase().includes(q);
      return matchSev && matchQuery;
    });
  }, [auditSearch, auditSeverityFilter, data?.auditLogs]);

  const handleExportAuditJson = () => {
    const blob = new Blob([JSON.stringify(filteredAuditLogs, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fiitools-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <section className="bento-card p-6">
        <p className="text-xs text-[#5a606e]">Memuat Command Center Owner SaaS...</p>
      </section>
    );
  }

  if (errorMsg && !data) {
    return (
      <section className="bento-card p-6">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#dc2626]">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Header & KPIs */}
      <section className="bento-card p-6 lg:col-span-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#5a606e]">
              Owner Command Center · Khusus fiihostdev@gmail.com
            </p>
            <h1 className="font-display mt-1.5 text-2xl font-bold text-[#111216]">
              Kontrol Penuh Pengguna, Tagihan &amp; Keamanan Cyber
            </h1>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="bento-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Segarkan Data</span>
          </button>
        </div>

        {errorMsg && (
          <p className="mt-3 text-xs font-medium text-[#dc2626]">{errorMsg}</p>
        )}

        {data && (
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#e2e4ea] pt-5 sm:grid-cols-5">
            <div>
              <span className="text-xs text-[#5a606e]">Total Pengguna</span>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#111216]">
                {data.summary.totalUsers}
              </p>
            </div>
            <div>
              <span className="text-xs text-[#5a606e]">Pengguna Berbayar</span>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#16a34a]">
                {data.summary.proUsers}
              </p>
            </div>
            <div>
              <span className="text-xs text-[#5a606e]">Omzet Terverifikasi</span>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#111216]">
                {formatRupiah(data.summary.paidRevenueIdr)}
              </p>
            </div>
            <div>
              <span className="text-xs text-[#5a606e]">Invoice Pending</span>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#d97706]">
                {data.summary.pendingInvoices}
              </p>
            </div>
            <div>
              <span className="text-xs text-[#5a606e]">Uptime &amp; Sesi Live</span>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#111216]">
                {data.summary.uptimeSeconds}s · {data.summary.activeRealtimeClients}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Users Management Table */}
      <section className="bento-card p-6 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-[#111216]">
              Daftar Pengguna Terdaftar ({filteredUsers.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Cari email/nama..."
                className="w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-1.5 pl-8 pr-2.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="w-36">
              <ModernSelect<"all" | PlanId | "banned">
                ariaLabel="Filter pengguna berdasarkan paket"
                size="sm"
                align="right"
                value={userPlanFilter}
                onChange={setUserPlanFilter}
                options={[
                  { value: "all", label: "Semua Akun" },
                  { value: "starter", label: "Starter" },
                  { value: "pro", label: "Pro" },
                  { value: "enterprise", label: "Enterprise" },
                  { value: "banned", label: "Diblokir" },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e2e4ea] text-[#5a606e]">
                <th className="py-2 pr-3 font-semibold">Email &amp; Provider</th>
                <th className="py-2 pr-3 font-semibold">Kuota</th>
                <th className="py-2 pr-3 font-semibold">Paket</th>
                <th className="py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e4ea]">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-[#f8f9fb]">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-[#111216]">{u.email}</p>
                    <p className="text-[11px] text-[#5a606e]">
                      {u.primary_provider.toUpperCase()} ·{" "}
                      {u.role === "owner" ? "Owner" : "User"}
                    </p>
                  </td>
                  <td className="font-mono-tabular py-2.5 pr-3">
                    <span>
                      {u.monthly_builds_used}/{u.monthly_build_limit}
                    </span>
                    {u.monthly_builds_used > 0 && u.role !== "owner" && (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => handleResetQuota(u.id)}
                        title="Reset kuota bulanan pengguna ke 0"
                        className="ml-2 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#b91c1c] hover:underline disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="w-32">
                      <ModernSelect<PlanId>
                        ariaLabel={`Ubah paket ${u.email}`}
                        size="sm"
                        value={u.plan_id}
                        disabled={busyId === u.id}
                        onChange={(val) => handlePlanChange(u.id, val)}
                        options={[
                          { value: "starter", label: "Starter" },
                          { value: "pro", label: "Pro" },
                          { value: "enterprise", label: "Enterprise" },
                        ]}
                      />
                    </div>
                  </td>
                  <td className="py-2.5 text-right">
                    {u.role === "owner" ? (
                      <span className="font-semibold text-[#16a34a]">Dilindungi</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => handleToggleBan(u.id)}
                        className={`inline-flex items-center gap-1 font-semibold ${
                          u.is_banned ? "text-[#dc2626]" : "text-[#5a606e] hover:text-[#dc2626]"
                        }`}
                      >
                        <Ban className="h-3 w-3" aria-hidden="true" />
                        <span>{u.is_banned ? "Diblokir (Buka)" : "Blokir"}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending & Paid Invoices Verification */}
      <section className="bento-card p-6 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#16a34a]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-[#111216]">
              Verifikasi Pembayaran
            </h2>
          </div>

          <div className="w-36">
            <ModernSelect<"all" | SaasInvoice["status"]>
              ariaLabel="Filter status invoice"
              size="sm"
              align="right"
              value={invoiceStatusFilter}
              onChange={setInvoiceStatusFilter}
              options={[
                { value: "all", label: "Semua Status" },
                { value: "pending", label: "Pending" },
                { value: "paid", label: "Lunas" },
                { value: "expired", label: "Dibatalkan" },
              ]}
            />
          </div>
        </div>

        <div className="mt-4 divide-y divide-[#e2e4ea]">
          {filteredInvoices.length === 0 ? (
            <p className="py-4 text-xs text-[#5a606e]">Tidak ada invoice pada filter ini.</p>
          ) : (
            filteredInvoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <p className="font-mono-tabular truncate font-semibold text-[#111216]">
                    {inv.external_ref} · {inv.plan_id.toUpperCase()}
                  </p>
                  <p className="truncate text-[11px] text-[#5a606e]">
                    {inv.user_email} · {formatRupiah(inv.amount_idr)}
                  </p>
                </div>
                {inv.status === "pending" ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleMarkInvoicePaid(inv.id)}
                      className="bento-btn-primary px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      Aktifkan Lunas
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleCancelInvoice(inv.id)}
                      className="bento-btn-secondary px-2.5 py-1.5 text-[11px] font-semibold text-[#dc2626] whitespace-nowrap disabled:opacity-50"
                    >
                      Batalkan
                    </button>
                  </div>
                ) : inv.status === "paid" ? (
                  <span className="font-semibold text-[#16a34a] whitespace-nowrap">Lunas</span>
                ) : (
                  <span className="font-semibold text-[#5a606e] whitespace-nowrap">
                    {inv.status === "expired" ? "Dibatalkan" : inv.status}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Security Audit Log */}
      <section className="bento-card p-6 lg:col-span-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#b91c1c]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-[#111216]">
              Log Audit Keamanan &amp; Proteksi Cyber Real-Time ({filteredAuditLogs.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5a606e]" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Cari aksi atau aktor..."
                className="w-full rounded-xl border border-[#e2e4ea] bg-[#f8f9fb] py-1.5 pl-8 pr-2.5 text-xs text-[#111216] focus:border-[#b91c1c] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="w-36">
              <ModernSelect<"all" | SecurityAuditRow["severity"]>
                ariaLabel="Filter tingkat keparahan audit"
                size="sm"
                align="right"
                value={auditSeverityFilter}
                onChange={setAuditSeverityFilter}
                options={[
                  { value: "all", label: "Semua Tingkat" },
                  { value: "info", label: "INFO" },
                  { value: "warn", label: "WARN" },
                  { value: "critical", label: "CRITICAL" },
                ]}
              />
            </div>

            <button
              type="button"
              onClick={handleExportAuditJson}
              className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor JSON</span>
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e2e4ea] text-[#5a606e]">
                <th className="py-2 pr-3 font-semibold">Waktu</th>
                <th className="py-2 pr-3 font-semibold">Aksi</th>
                <th className="py-2 pr-3 font-semibold">Aktor</th>
                <th className="py-2 pr-3 font-semibold">IP Hash</th>
                <th className="py-2 font-semibold">Tingkat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e4ea]">
              {filteredAuditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#f8f9fb]">
                  <td className="font-mono-tabular py-2 pr-3 text-[#5a606e]">
                    {new Date(log.created_at).toLocaleString("id-ID")}
                  </td>
                  <td className="font-mono-tabular py-2 pr-3 font-semibold text-[#111216]">
                    {log.action}
                  </td>
                  <td className="py-2 pr-3 text-[#5a606e]">{log.actor_email || "Anonim"}</td>
                  <td className="font-mono-tabular py-2 pr-3 text-[#5a606e]">
                    {log.ip_hash || "—"}
                  </td>
                  <td className="py-2">
                    <span
                      className={`font-semibold ${
                        log.severity === "critical"
                          ? "text-[#dc2626]"
                          : log.severity === "warn"
                          ? "text-[#d97706]"
                          : "text-[#16a34a]"
                      }`}
                    >
                      {log.severity.toUpperCase()}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
