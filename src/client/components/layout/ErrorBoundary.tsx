import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, ServerCrash } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** `app`: full-screen fallback at the root; `pane`: inline card so the other panes keep working. */
  scope: 'app' | 'pane';
  /** Shown in the fallback and the console, e.g. "Cột chi tiết hồ sơ". */
  label?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Render-error boundary (F10). React has no hook equivalent, hence the class component. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[UI] Lỗi hiển thị (${this.props.label ?? this.props.scope}):`, error, info.componentStack);
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.scope === 'pane') {
      return (
        <div role="alert" className="m-4 rounded-lg border border-rose-700/60 bg-rose-950/40 p-3 text-xs text-rose-100 space-y-2">
          <div className="flex items-center gap-1.5 font-semibold">
            <ServerCrash className="h-4 w-4 text-rose-300" />
            {this.props.label ?? 'Khu vực này'} gặp lỗi hiển thị
          </div>
          <p className="font-mono text-[11px] text-rose-200/80 break-words">{error.message}</p>
          <button
            type="button"
            onClick={this.reset}
            className="inline-flex items-center gap-1 rounded border border-rose-500/50 px-2 py-1 hover:bg-rose-900/40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Thử hiển thị lại
          </button>
        </div>
      );
    }

    return (
      <div role="alert" className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-rose-700/60 bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <ServerCrash className="h-5 w-5 text-rose-400" />
            Đã xảy ra lỗi giao diện
          </div>
          <p className="text-xs text-slate-300">
            Ứng dụng gặp lỗi không mong muốn khi hiển thị. Dữ liệu trên máy chủ không bị ảnh hưởng.
          </p>
          <p className="rounded bg-slate-950 p-2 font-mono text-[11px] text-rose-200/80 break-words">{error.message}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={this.reset}
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs hover:bg-slate-800"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-pink-500"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      </div>
    );
  }
}
