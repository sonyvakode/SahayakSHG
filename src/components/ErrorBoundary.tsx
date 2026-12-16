import React from 'react';
import { useUiText } from '../i18n/useUiText';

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
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while loading this view.';
    if (error?.message) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string };
        message = parsed.error || error.message;
      } catch {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      return <ErrorFallback message={this.state.message} />;
    }
    return this.props.children;
  }
}

function ErrorFallback({ message }: { message: string }) {
  const tUi = useUiText();
  return (
    <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-[#DCE3DC] rounded-2xl p-6 space-y-4">
        <h1 className="text-lg font-bold text-[#18221D]">{tUi('Unable to display this page')}</h1>
        <p className="text-sm text-[#526058]">{tUi(message)}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-[42px] px-4 py-2 text-sm font-semibold text-white bg-[#0F5C52] hover:bg-[#0B463E] rounded-lg"
        >
          {tUi('Reload Application')}
        </button>
      </div>
    </div>
  );
}
