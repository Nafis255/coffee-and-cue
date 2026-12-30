import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { RealtimeEventsProvider } from './lib/useRealtimeEvents.js';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <RealtimeEventsProvider>
        <App />
      </RealtimeEventsProvider>
    </ErrorBoundary>
  </StrictMode>
);
