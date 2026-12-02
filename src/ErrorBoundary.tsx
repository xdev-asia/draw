import { Button } from '@xdev-asia/ui';
import { Component, type ReactNode } from 'react';
import { t } from './i18n';

/**
 * A crash while drawing must not leave a blank page, and must not come back on every reload because the
 * broken document was autosaved: offer a reload, and a way out that keeps a copy of the document.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  private reset = () => {
    try {
      const doc = localStorage.getItem('xdev-draw:doc:v1');
      if (doc) localStorage.setItem('xdev-draw:doc:broken', doc);
      localStorage.removeItem('xdev-draw:doc:v1');
    } catch {
      /* storage blocked: the reload is all we can do */
    }
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="boot crash" role="alert">
        <div className="crash-body">
          <h1 className="panel-title">{t('crash.title')}</h1>
          <p className="hint">{t('crash.body')}</p>
          <code className="crash-detail">{String(this.state.error.message).slice(0, 300)}</code>
          <div className="actions">
            <Button onClick={this.reset}>{t('crash.reset')}</Button>
            <Button variant="primary" onClick={() => location.reload()}>{t('crash.reload')}</Button>
          </div>
        </div>
      </div>
    );
  }
}
