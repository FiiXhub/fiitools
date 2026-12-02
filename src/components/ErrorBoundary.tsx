import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : "Terjadi kesalahan tampilan sementara.",
    };
  }

  componentDidCatch(error: unknown) {
    console.error("FiiTools UI boundary caught error:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f4f5f7] px-4 py-8">
          <div className="bento-card w-full max-w-md p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-[#b91c1c]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-display mt-4 text-lg font-bold text-[#111216]">
              Tampilan Sedang Dipulihkan
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5a606e]">
              Terjadi pembaruan sesi atau data proses build. Klik tombol di bawah untuk memulihkan
              tampilan workspace Anda tanpa kehilangan riwayat build.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: "" })}
                className="bento-btn-secondary px-4 py-2 text-xs font-semibold"
              >
                Coba Pulihkan
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="bento-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Muat Ulang Halaman</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
