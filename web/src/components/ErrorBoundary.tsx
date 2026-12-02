// Catches render errors so one broken view shows a message instead of blanking the whole app.

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { translator, type Lang } from '../i18n';

interface Props {
  lang: Lang;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const t = translator(this.props.lang).crash;
    return (
      <div className="crash" role="alert">
        <strong>{t.title}</strong>
        <p>{t.body}</p>
        <code className="crash-detail">{error.message}</code>
        <div className="crash-actions">
          <button type="button" className="button" onClick={() => this.setState({ error: null })}>
            {t.retry}
          </button>
          <button type="button" className="button" onClick={() => window.location.reload()}>
            {t.reload}
          </button>
        </div>
      </div>
    );
  }
}
