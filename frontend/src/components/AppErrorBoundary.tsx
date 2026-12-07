import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';

type AppErrorBoundaryProps = {
  children: ReactNode;
};

type AppErrorBoundaryState = {
  hasError: boolean;
  errorMessage: string;
};

function isPageModuleLoadError(message: string) {
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading (?:css )?chunk [^\s]+ failed|unable to preload css/i.test(message);
}

function clearZeroKeyClientStorage() {
  if (typeof window === 'undefined') return;

  const clearByPrefix = (storage: Storage, prefix: string) => {
    const keysToRemove: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key) continue;
      if (key.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => {
      storage.removeItem(key);
    });
  };

  clearByPrefix(window.localStorage, 'zerokey_');
  clearByPrefix(window.sessionStorage, 'zerokey_');
}

export default class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unknown application error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void error;
    void info;
  }

  private handleReload = () => {
    if (typeof window === 'undefined') return;
    window.location.reload();
  };

  private handleResetAndReload = () => {
    clearZeroKeyClientStorage();
    this.handleReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const pageModuleLoadError = isPageModuleLoadError(this.state.errorMessage);

    return (
      <div className="min-h-screen bg-card text-foreground antialiased flex items-center justify-center p-4">
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute left-12 top-16 h-72 w-72 rounded-full bg-rose-500/15 blur-3xl" />
          <div className="absolute bottom-14 right-16 h-80 w-80 rounded-full bg-cyan-500/10 blur-3xl" />
        </div>
        <div className="relative z-10 w-full min-w-0 max-w-[560px] rounded-3xl border border-rose-400/25 bg-card p-5 shadow-[0_30px_70px_-30px_rgba(244,63,94,0.35)] sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-400/30 bg-rose-500/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-rose-700">
            <ShieldAlert className="h-3.5 w-3.5" />
            {pageModuleLoadError ? 'Page load interrupted' : 'Runtime Error Detected'}
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">
            {pageModuleLoadError ? 'Couldn’t load this page' : 'Application crash recoverable'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {pageModuleLoadError
              ? 'Reload ZeroKey to load the latest version of this page. Your browser data will stay saved.'
              : 'UI render crash mila hai. Data safe hai, lekin current session state reset karna padega.'}
          </p>
          {!pageModuleLoadError && (
            <div className="mt-5 rounded-xl border border-rose-400/25 bg-rose-500/10 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
                <p className="min-w-0 text-sm text-rose-700 [overflow-wrap:anywhere]">{this.state.errorMessage}</p>
              </div>
            </div>
          )}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 font-semibold text-cyan-700 transition-colors hover:bg-cyan-500/20"
            >
              <RefreshCw className="h-4 w-4" />
              Reload App
            </button>
            {!pageModuleLoadError && (
              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-red-500 px-4 font-semibold text-foreground transition-colors hover:from-rose-400 hover:to-red-400"
              >
                Reset ZeroKey Cache + Reload
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
