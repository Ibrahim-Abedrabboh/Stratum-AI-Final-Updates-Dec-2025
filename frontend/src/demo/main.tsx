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
import { isArabic, loadArabic } from '@/i18n/tx';
import DemoApp from './DemoApp';
import { installDemoApi } from './demoApi';
import { startDemoSession } from './demoSession';

installDemoApi();
startDemoSession();

const renderDemo = () => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <DemoApp />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);

if (isArabic(i18n.language)) {
  loadArabic().then(renderDemo, renderDemo);
} else {
  renderDemo();
}
