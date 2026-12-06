import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error?.message || 'Beklenmeyen bir uygulama hatası oluştu.';
    if (readable.startsWith('{') && readable.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(readable);
        readable = `Veritabanı erişim hatası (${parsed.operationType || 'işlem'}): ${
          parsed.error || 'Yetki veya bağlantı sorunu'
        }`;
      } catch {
        // Keep original message
      }
    }
    return { hasError: true, errorMessage: readable };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Uygulama Hatası:', error, info);
  }

  private handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#e7ecf3] p-4">
          <div className="neu-card max-w-md w-full rounded-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-600/15 text-rose-700 mx-auto flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" strokeWidth={2.2} />
            </div>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              İşlem Sırasında Bir Hata Oluştu
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="neu-btn-active min-h-[42px] px-5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" strokeWidth={2.2} />
              <span>Uygulamayı Yenile</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
