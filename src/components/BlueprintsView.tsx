import React, { useEffect, useState } from "react";
import { Check, Copy, Download, FileCode2 } from "lucide-react";
import type { BlueprintItem } from "../types/build";

interface BlueprintsViewProps {
  authHeaders?: () => Record<string, string>;
}

export const BlueprintsView: React.FC<BlueprintsViewProps> = ({ authHeaders }) => {
  const [items, setItems] = useState<BlueprintItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setErrorMsg(null);
    fetch("/api/blueprints", { headers: authHeaders ? authHeaders() : {} })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const list = Array.isArray(data.blueprints) ? (data.blueprints as BlueprintItem[]) : [];
        setItems(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : "Gagal memuat blueprint.");
      })
      .finally(() => setLoading(false));
  }, [authHeaders]);

  const activeItem = items.find((item) => item.id === selectedId) || items[0] || null;

  const handleCopy = (item: BlueprintItem) => {
    navigator.clipboard.writeText(item.content);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDownloadFile = (item: BlueprintItem) => {
    const blob = new Blob([item.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = item.filePath.split("/").pop() || "blueprint.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <section className="bento-card p-6 lg:col-span-4">
        <h1 className="font-display text-xl font-bold text-[#111216] text-balance">
          Kode Sumber & Skema Produksi FiiTools
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">
          Seluruh skema SQL Supabase, workflow GitHub Actions, dan kode Next.js App Router untuk
          deployment <span className="font-mono-tabular">fiitools.web.id</span> di Vercel.
        </p>

        <div className="mt-5 divide-y divide-[#e2e4ea]">
          {loading ? (
            <p className="py-6 text-xs text-[#5a606e]">Memuat berkas blueprint...</p>
          ) : errorMsg ? (
            <p className="py-6 text-xs font-medium text-[#dc2626]">{errorMsg}</p>
          ) : (
            items.map((item) => {
              const active = activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
                    active ? "bg-[#f4f5f7] text-[#111216]" : "text-[#5a606e] hover:bg-[#f8f9fb]"
                  }`}
                >
                  <FileCode2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      active ? "text-[#b91c1c]" : "text-[#5a606e]"
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#111216]">{item.title}</p>
                    <p className="font-mono-tabular mt-0.5 truncate text-[11px] text-[#5a606e]">
                      {item.category} · {item.filePath}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      <section className="bento-card flex flex-col p-6 lg:col-span-8">
        {activeItem ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e4ea] pb-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#111216]">
                  {activeItem.title}
                </h2>
                <p className="font-mono-tabular mt-0.5 text-xs text-[#5a606e]">
                  {activeItem.filePath}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(activeItem)}
                  className="bento-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  {copiedId === activeItem.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#16a34a]" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salin Kode</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFile(activeItem)}
                  className="bento-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh File</span>
                </button>
              </div>
            </div>

            <pre className="font-mono-tabular mt-4 max-h-[580px] flex-1 overflow-auto rounded-2xl border border-[#e2e4ea] bg-[#111216] p-4 text-xs leading-relaxed text-[#e5e7eb]">
              {activeItem.content}
            </pre>
          </>
        ) : (
          <p className="py-12 text-center text-xs text-[#5a606e]">
            Pilih berkas pada panel kiri untuk melihat isi kode.
          </p>
        )}
      </section>
    </div>
  );
};
