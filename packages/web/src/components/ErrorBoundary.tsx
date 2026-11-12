import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../design-system/components.js';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  resetKey?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Catches unexpected rendering or lazy-chunk load errors inside views/roots so
 * a single view crash never leaves the user on a blank white screen.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : 'Unbekannter Darstellungsfehler';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      prevProps.resetKey !== undefined &&
      this.props.resetKey !== prevProps.resetKey
    ) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  override componentDidCatch(_error: unknown, _info: ErrorInfo): void {
    // Error details are captured in state for user recovery; avoid noisy logs.
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: null });
    this.props.onReset?.();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section
        role="alert"
        className="sn-surface mx-auto my-8 max-w-xl space-y-4 p-6"
      >
        <div className="space-y-1">
          <p className="sn-text-danger text-xs font-semibold uppercase tracking-wider">
            Ansichtsfehler
          </p>
          <h2 className="text-lg font-bold">
            {this.props.fallbackTitle ??
              'Diese Ansicht konnte nicht geladen werden'}
          </h2>
          <p className="sn-text-secondary text-xs">
            Bei der Darstellung ist ein unerwarteter Fehler aufgetreten. Du
            kannst die Ansicht zurücksetzen oder die Seite neu laden.
          </p>
        </div>

        {this.state.errorMessage ? (
          <code className="block break-words rounded-lg bg-[var(--sn-bg-canvas)] p-3 text-xs text-[var(--sn-danger)]">
            {this.state.errorMessage}
          </code>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={this.handleReset}>
            Ansicht erneut laden
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.reload();
              }
            }}
          >
            Seite neu laden
          </Button>
        </div>
      </section>
    );
  }
}
