import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalIsInstalled = false;
const listeners = new Set<() => void>();
let initialized = false;

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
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
    // Sync current standalone state on mount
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

  const promptInstall = async () => {
    if (!globalDeferredPrompt) return false;
    try {
      await globalDeferredPrompt.prompt();
      const result = await globalDeferredPrompt.userChoice;
      if (result.outcome === 'accepted') {
        globalDeferredPrompt = null;
        globalIsInstalled = true;
        notifyListeners();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  return {
    canInstallNative: Boolean(globalDeferredPrompt),
    isInstalled: globalIsInstalled,
    isIOS,
    isAndroid,
    isSafari,
    isInIframe,
    promptInstall,
  };
}
