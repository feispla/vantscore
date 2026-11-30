import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { firebaseConfig } from '../firebase';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
  isDailyReadQuotaError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
      isDailyReadQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'Error inesperado en la aplicación.';
    let readable = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'} en ${parsed.path})` : ''}`;
      }
    } catch {
      // Non-JSON error message
    }

    const isQuotaError = readable.toLowerCase().includes('quota exceeded');
    const isDailyReadQuotaError = readable.includes(
      "Quota exceeded for quota metric 'Free daily read units per project (free tier database)'"
    );

    return {
      hasError: true,
      errorMessage: readable,
      isQuotaError,
      isDailyReadQuotaError,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
      isDailyReadQuotaError: false,
    });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center p-6">
        <div
          role="alert"
          className="max-w-lg w-full bg-[#111114] border border-zinc-800 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-base font-semibold text-zinc-100">
                Ocurrió un error al operar con Firebase
              </h1>
              <p className="text-xs font-mono text-zinc-200 break-words bg-[#09090B] border border-zinc-800 rounded-md p-3">
                {this.state.errorMessage}
              </p>
              {this.state.isQuotaError && (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Se alcanzó la cuota diaria gratuita de Firestore. La cuota se restablece al día siguiente.
                  {this.state.isDailyReadQuotaError && (
                    <>
                      {' '}
                      Puedes revisar o ampliar tu base de datos en{' '}
                      <a
                        href={upgradeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-red-400 underline font-medium"
                      >
                        Firebase Console
                      </a>
                      .
                    </>
                  )}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      </div>
    );
  }
}
