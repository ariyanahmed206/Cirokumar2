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

export type IOSBrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox' | 'inapp' | 'other';

function detectIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectIsAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return /Android/i.test(window.navigator.userAgent || '');
}

function detectIsInAppBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|WhatsApp|Line\/|MicroMessenger|BytedanceWebview|musical_ly|TikTok|Snapchat|wv\)/i.test(
    ua,
  );
}

function detectIOSBrowser(): IOSBrowserKind {
  if (typeof window === 'undefined') return 'safari';
  const ua = window.navigator.userAgent || '';
  if (detectIsInAppBrowser()) return 'inapp';
  if (/CriOS/i.test(ua)) return 'chrome';
  if (/EdgiOS/i.test(ua)) return 'edge';
  if (/FxiOS/i.test(ua)) return 'firefox';
  if (/OPiOS|DuckDuckGo|Brave/i.test(ua)) return 'other';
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

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__pwaInstallPrompt ?? null : null,
  );
  const [isIOS, setIsIOS] = useState<boolean>(() => detectIsIOS());
  const [isAndroid, setIsAndroid] = useState<boolean>(() => detectIsAndroid());
  const [isInAppBrowser, setIsInAppBrowser] = useState<boolean>(() => detectIsInAppBrowser());
  const [iosBrowser, setIosBrowser] = useState<IOSBrowserKind>(() => detectIOSBrowser());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return isRunningStandalone();
  });

  useEffect(() => {
    const iosDevice = detectIsIOS();
    setIsIOS(iosDevice);
    setIsAndroid(detectIsAndroid());
    setIsInAppBrowser(detectIsInAppBrowser());
    setIosBrowser(detectIOSBrowser());

    try {
      localStorage.removeItem('ckb_pwa_installed');
    } catch {
      // ignore storage errors
    }

    if (isRunningStandalone()) {
      setIsInstalled(true);
      return;
    }

    if (!iosDevice) {
      const navWithApps = navigator as Navigator & {
        getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string; id?: string }>>;
      };
      if (typeof navWithApps.getInstalledRelatedApps === 'function') {
        navWithApps
          .getInstalledRelatedApps()
          .then((apps) => {
            if (Array.isArray(apps) && apps.length > 0 && !window.__pwaInstallPrompt) {
              setIsInstalled(true);
            }
          })
          .catch(() => {
            // ignore unsupported errors
          });
      }
    }

    const syncFromGlobalPrompt = () => {
      if (window.__pwaInstallPrompt) {
        setIsInstalled(false);
        setDeferredPrompt(window.__pwaInstallPrompt);
      }
    };

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__pwaInstallPrompt = promptEvent;
      setIsInstalled(false);
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__pwaInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
      }
    };

    syncFromGlobalPrompt();
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('cksb:pwa-prompt-ready', syncFromGlobalPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('cksb:pwa-installed', handleAppInstalled);
    mediaQuery.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('cksb:pwa-prompt-ready', syncFromGlobalPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('cksb:pwa-installed', handleAppInstalled);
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
      setDeferredPrompt(null);
      setIsInstalled(true);
      window.dispatchEvent(new Event('cksb:pwa-installed'));
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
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
