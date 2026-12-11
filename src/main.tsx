import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { initPWAInstallTracking } from './hooks/usePWAInstall';
import './index.css';

initPWAInstallTracking();

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        window.dispatchEvent(
          new CustomEvent('novachat-sw-update', {
            detail: {
              applyUpdate: () => updateSW(true),
            },
          }),
        );
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkUpdate = () => {
          void registration.update().catch(() => {});
        };
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
        window.setInterval(checkUpdate, 5 * 60 * 1000);
      },
      onRegisterError(error) {
        console.warn('Service worker registration skipped:', error);
      },
    });
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) =>
        Promise.all(
          registrations
            .filter((reg) => !reg.active?.scriptURL.includes('push-sw.js'))
            .map((reg) => reg.unregister()),
        ),
      )
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
