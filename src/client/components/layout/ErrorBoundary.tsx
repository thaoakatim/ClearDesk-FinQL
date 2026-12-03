import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, ServerCrash } from 'lucide-react';
import { Button } from '@client/components/ui';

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
        <div role="alert" className="m-4 space-y-2 rounded-card border border-danger-border bg-danger-bg p-4 text-danger-text shadow-card">
          <div className="type-card-label flex items-center gap-1.5">
            <ServerCrash aria-hidden="true" className="size-4 shrink-0 text-danger-solid" />
            {this.props.label ?? 'Khu vực này'} gặp lỗi hiển thị
          </div>
          <p className="type-caption break-words font-mono text-ink-secondary">{error.message}</p>
          <Button variant="outline" size="sm" onClick={this.reset} leftIcon={<RotateCcw aria-hidden="true" className="size-3.5" />}>
            Thử hiển thị lại
          </Button>
        </div>
      );
    }

    return (
      <div role="alert" className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink">
        <div className="w-full max-w-md space-y-3 rounded-modal border border-line bg-surface p-6 shadow-modal">
          <div className="type-h2 flex items-center gap-2 text-danger-text">
            <ServerCrash aria-hidden="true" className="size-5 shrink-0 text-danger-solid" />
            Đã xảy ra lỗi giao diện
          </div>
          <p className="type-body text-ink-secondary">
            Ứng dụng gặp lỗi không mong muốn khi hiển thị. Dữ liệu trên máy chủ không bị ảnh hưởng.
          </p>
          <p className="type-caption break-words rounded-xl border border-danger-border bg-danger-bg p-2 font-mono text-danger-text">
            {error.message}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={this.reset}>
              Thử lại
            </Button>
            <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
              Tải lại trang
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
