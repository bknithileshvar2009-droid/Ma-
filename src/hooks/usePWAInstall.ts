import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const NOVA_APP_VERSION = '4.0.0';
export const MA2_APP_VERSION = NOVA_APP_VERSION;

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalIsInstalled = false;
let globalJustInstalled = false;
let globalPromptDismissedInSession = false;
const listeners = new Set<() => void>();
let initialized = false;

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function initPWAInstallTracking() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  globalIsInstalled = checkStandalone();

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  const handleDisplayModeChange = (e: MediaQueryListEvent) => {
    globalIsInstalled = e.matches || checkStandalone();
    notifyListeners();
  };
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handleDisplayModeChange);
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalIsInstalled = true;
    globalJustInstalled = true;
    globalDeferredPrompt = null;
    notifyListeners();
  });
}

if (typeof window !== 'undefined') {
  initPWAInstallTracking();
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPWAInstallTracking();
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    const currentStandalone = checkStandalone();
    if (currentStandalone !== globalIsInstalled) {
      globalIsInstalled = currentStandalone;
      listener();
    }
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
    !(window as unknown as { MSStream?: unknown }).MSStream;

  const isAndroid = /Android/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox|FxiOS|CriOS/i.test(ua);
  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const supportsServiceWorker =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  const supportsInstall =
    !isInIframe &&
    supportsServiceWorker &&
    (Boolean(globalDeferredPrompt) || isIOS || isAndroid || !isSafari);

  const promptInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!globalDeferredPrompt) return 'unavailable';
    try {
      await globalDeferredPrompt.prompt();
      const result = await globalDeferredPrompt.userChoice;
      globalDeferredPrompt = null;
      if (result.outcome === 'accepted') {
        globalIsInstalled = true;
        globalJustInstalled = true;
        notifyListeners();
        return 'accepted';
      }
      globalPromptDismissedInSession = true;
      notifyListeners();
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  };

  const checkForUpdates = async (): Promise<boolean> => {
    if (!supportsServiceWorker) return false;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return false;
      await reg.update();
      return Boolean(reg.waiting);
    } catch {
      return false;
    }
  };

  const dismissSuccessScreen = () => {
    globalJustInstalled = false;
    notifyListeners();
  };

  return {
    appVersion: NOVA_APP_VERSION,
    canInstallNative: Boolean(globalDeferredPrompt),
    supportsInstall,
    supportsServiceWorker,
    isInstalled: globalIsInstalled,
    justInstalled: globalJustInstalled,
    promptDismissedInSession: globalPromptDismissedInSession,
    isIOS,
    isAndroid,
    isSafari,
    isInIframe,
    promptInstall,
    checkForUpdates,
    dismissSuccessScreen,
  };
}
