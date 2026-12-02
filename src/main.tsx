import '@xdev-asia/ui/fonts.css';
import '@xdev-asia/ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './ErrorBoundary';
import { installFonts } from './fonts';
import './styles.css';

installFonts();
// Dev only: lets end-to-end tests read the same store instance the app uses.
if (import.meta.env.DEV) import('./store').then((m) => Object.assign(window, { __xdraw: { useStore: m.useStore } }));
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
