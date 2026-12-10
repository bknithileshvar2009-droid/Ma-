import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {initPWAInstallTracking} from './hooks/usePWAInstall';
import './index.css';

initPWAInstallTracking();

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onRegisterError(error) {
        console.warn('Service worker registration skipped:', error);
      },
    });
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
