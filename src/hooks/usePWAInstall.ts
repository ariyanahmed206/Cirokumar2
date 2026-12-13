import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __pwaInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const INSTALLED_FLAG_KEY = 'ckb_pwa_installed';

function detectIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectIOSBrowser(): 'safari' | 'chrome' | 'edge' | 'inapp' | 'other' {
  if (typeof window === 'undefined') return 'safari';
  const ua = window.navigator.userAgent || '';
  if (/FBAN|FBAV|Messenger|Instagram|WhatsApp|Line\/|MicroMessenger/i.test(ua)) {
    return 'inapp';
  }
  if (/CriOS/i.test(ua)) return 'chrome';
  if (/EdgiOS/i.test(ua)) return 'edge';
  if (/FxiOS/i.test(ua)) return 'other';
  if (/Safari/i.test(ua)) return 'safari';
  return 'inapp';
}

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function readPersistedInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function writePersistedInstalled(installed: boolean) {
  try {
    if (installed) {
      localStorage.setItem(INSTALLED_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(INSTALLED_FLAG_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__pwaInstallPrompt ?? null : null,
  );
  const [isIOS, setIsIOS] = useState<boolean>(() => detectIsIOS());
  const [iosBrowser, setIosBrowser] = useState<'safari' | 'chrome' | 'edge' | 'inapp' | 'other'>(
    () => detectIOSBrowser(),
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    // On iOS, never suppress the install prompt using cached localStorage state —
    // only hide when actually running inside the installed Home Screen app (standalone).
    if (detectIsIOS()) return isRunningStandalone();
    if (window.__pwaInstallPrompt) return false;
    return isRunningStandalone() || readPersistedInstalled();
  });

  useEffect(() => {
    const iosDevice = detectIsIOS();
    setIsIOS(iosDevice);
    setIosBrowser(detectIOSBrowser());

    if (isRunningStandalone()) {
      setIsInstalled(true);
      return;
    }

    if (iosDevice) {
      // Clear stale persisted installed flag when opened in mobile iOS browser
      writePersistedInstalled(false);
      setIsInstalled(false);
    } else {
      // Check installed related apps on supporting browsers (e.g. Android Chrome)
      const navWithApps = navigator as Navigator & {
        getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string; id?: string }>>;
      };
      if (typeof navWithApps.getInstalledRelatedApps === 'function') {
        navWithApps
          .getInstalledRelatedApps()
          .then((apps) => {
            if (Array.isArray(apps) && apps.length > 0) {
              writePersistedInstalled(true);
              setIsInstalled(true);
            }
          })
          .catch(() => {
            // ignore unsupported errors
          });
      }
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__pwaInstallPrompt = promptEvent;
      writePersistedInstalled(false);
      setIsInstalled(false);
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__pwaInstallPrompt = null;
      writePersistedInstalled(true);
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = deferredPrompt ?? window.__pwaInstallPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      window.__pwaInstallPrompt = null;
      writePersistedInstalled(true);
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    iosBrowser,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return isOnline;
}
