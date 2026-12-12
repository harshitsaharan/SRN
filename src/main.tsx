import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { installCoverFallback } from './services/artwork';

installCoverFallback();

if (!Capacitor.isNativePlatform()) {
  registerSW({ immediate: true });
}

// Dev-only queue checker: run `await srnQueueReport()` in the browser Console (see src/dev/queueReport.ts).
if (import.meta.env.DEV) {
  void import('./dev/queueReport');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
