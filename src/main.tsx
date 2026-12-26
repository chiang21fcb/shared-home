import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from '@/app/App';
import '@/styles/storybook.css';

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'CASA_MANANA_FORCE_RELOAD') {
      window.location.reload();
    }
  });
}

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
