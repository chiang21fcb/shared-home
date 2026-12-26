import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from '@/app/App';
import '@/styles/storybook.css';

const devMode = import.meta.env.DEV
  ? new URLSearchParams(window.location.search).get('dev')
  : null;
const DevClocheMatrix = devMode === 'cloche-matrix'
  ? React.lazy(() => import('@/devtools/DevClocheMatrix'))
  : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {DevClocheMatrix ? (
      <React.Suspense fallback={<div style={{ padding: 24 }}>…</div>}>
        <DevClocheMatrix />
      </React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
