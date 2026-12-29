import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { RealtimeEventsProvider } from './lib/useRealtimeEvents.js';
import './index.css';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RealtimeEventsProvider>
          <App />
        </RealtimeEventsProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>
);
