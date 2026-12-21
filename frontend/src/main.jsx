import React from 'react';
import ReactDOM from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import App from './App';
import './index.css';

// Purge legacy caches immediately and update Service Worker to V4 Patna Network-First
if ('caches' in window) {
  caches.keys().then((keys) => {
    keys.forEach((k) => {
      if (k !== 'weeo-ride-v4-patna') {
        caches.delete(k);
      }
    });
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update())
      .catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
