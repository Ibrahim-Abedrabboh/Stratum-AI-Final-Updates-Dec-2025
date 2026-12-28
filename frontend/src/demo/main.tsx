/**
 * Entry point for `npm run build:demo`. vite.config.ts swaps it in for
 * src/main.tsx in demo mode; no other build includes it.
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { queryClient } from '@/lib/queryClient';
import '@/index.css';
import i18n from '@/i18n';
import DemoApp from './DemoApp';
import { installDemoApi } from './demoApi';
import { startDemoSession } from './demoSession';

// Labels the Rules page asks for that the English translation file lacks.
i18n.addResourceBundle(
  'en',
  'translation',
  { rules: { allStatuses: 'All statuses', searchPlaceholder: 'Search rules...' } },
  true,
  false
);
installDemoApi();
startDemoSession();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <DemoApp />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);
