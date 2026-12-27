import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kendala tampilan yang tidak terduga.',
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[POS ErrorBoundary]', error, info.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#120C09] text-[#F5EFE6] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-3xl border border-[#D9A66C]/25 bg-[#1D140F] p-7 text-center space-y-4 shadow-2xl">
            <div className="mx-auto inline-flex rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
              Pemulihan Layar Kasir
            </div>
            <h1 className="font-display text-2xl font-semibold text-[#F5EFE6]">
              Tampilan mengalami gangguan sementara
            </h1>
            <p className="text-xs leading-relaxed text-[#C8B8A6]">
              Seluruh transaksi dan antrean data yang sudah tersimpan di perangkat ini tetap aman.
              Muat ulang halaman untuk melanjutkan operasional kasir.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-xs font-bold cursor-pointer transition-colors"
            >
              Muat Ulang Halaman Kasir
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
