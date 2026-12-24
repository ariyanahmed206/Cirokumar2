import { useEffect, useState } from 'react';

const VAPID_WAIT_TIMEOUT_MS = 6000;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getClientMode(): 'pwa' | 'browser' {
  if (typeof window === 'undefined') return 'browser';
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone ? 'pwa' : 'browser';
}

async function ensurePushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) {
      const activeScript = existing.active?.scriptURL || '';
      if (import.meta.env.PROD && activeScript.endsWith('/sw-push.js')) {
        // Reclaim scope '/' with the unified Workbox /sw.js (which imports /sw-push.js)
        await existing.unregister().catch(() => undefined);
      } else if (existing.active) {
        return existing;
      } else {
        const ready = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((r) => setTimeout(() => r(null), VAPID_WAIT_TIMEOUT_MS)),
        ]);
        if (ready) return ready;
      }
    }
    let reg: ServiceWorkerRegistration | null = null;
    if (import.meta.env.PROD) {
      reg = await navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => null);
    } else {
      reg = await navigator.serviceWorker
        .register('/sw-push.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => null);
    }
    if (!reg) return null;
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) => setTimeout(() => resolve(reg!), 2500)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

export type PushPermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export function usePushNotifications() {
  const supported =
    typeof window !== 'undefined' &&
    'Notification' in window;

  const pushApiSupported =
    supported &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const [permission, setPermission] = useState<PushPermissionState>(() => {
    if (!supported) return 'unsupported';
    return window.Notification.permission as PushPermissionState;
  });
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  // Check if already subscribed in current browser or PWA
  useEffect(() => {
    if (!supported) return;
    setPermission(window.Notification.permission as PushPermissionState);

    if (!pushApiSupported) {
      setIsSubscribed(window.Notification.permission === 'granted');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg || cancelled) return;
        const sub = await reg.pushManager.getSubscription();
        if (!cancelled) {
          setIsSubscribed(Boolean(sub) || window.Notification.permission === 'granted');
          // Silently re-sync existing subscription to backend at most once per session
          if (sub && window.Notification.permission === 'granted') {
            const syncKey = 'cksb_push_synced_v1';
            const alreadySynced = sessionStorage.getItem(syncKey) === sub.endpoint;
            if (!alreadySynced) {
              const json = sub.toJSON();
              if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
                void fetch('/api/push/subscribe', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    endpoint: json.endpoint,
                    keys: json.keys,
                    clientMode: getClientMode(),
                  }),
                })
                  .then((r) => {
                    if (r.ok) {
                      try {
                        sessionStorage.setItem(syncKey, json.endpoint!);
                      } catch {
                        // ignore
                      }
                    }
                  })
                  .catch(() => undefined);
              }
            }
          }
        }
      } catch {
        // ignore
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supported, pushApiSupported]);

  const enableNotifications = async (): Promise<{
    ok: boolean;
    message: string;
    mode?: 'push' | 'browser';
  }> => {
    if (!supported) {
      return {
        ok: false,
        message: 'আপনার ব্রাউজার বা ডিভাইস নোটিফিকেশন সমর্থন করে না',
      };
    }

    setBusy(true);
    try {
      const result = await window.Notification.requestPermission();
      setPermission(result as PushPermissionState);

      if (result === 'denied') {
        return {
          ok: false,
          message: 'ব্রাউজার সেটিংস থেকে নোটিফিকেশন ব্লক করা আছে — অনুগ্রহ করে Allow করে দিন',
        };
      }
      if (result !== 'granted') {
        return {
          ok: false,
          message: 'নোটিফিকেশন অনুমতি দেওয়া হয়নি',
        };
      }

      if (pushApiSupported) {
        try {
          const [reg, keyRes] = await Promise.all([
            ensurePushServiceWorker(),
            fetch('/api/push/public-key'),
          ]);
          const keyBody = keyRes.ok ? await keyRes.json().catch(() => ({})) : {};
          const publicKey = typeof keyBody.publicKey === 'string' ? keyBody.publicKey : '';

          if (reg && publicKey) {
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
              const convertedKey = urlBase64ToUint8Array(publicKey);
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: convertedKey.buffer as ArrayBuffer,
              });
            }
            const json = sub.toJSON();
            if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
              await fetch('/api/push/subscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  endpoint: json.endpoint,
                  keys: json.keys,
                  clientMode: getClientMode(),
                }),
              });
              setIsSubscribed(true);
              return {
                ok: true,
                mode: 'push',
                message: 'ওয়েবসাইট ও অ্যাপ নোটিফিকেশন সফলভাবে চালু হয়েছে!',
              };
            }
          }
        } catch {
          // Fall through to browser notification mode cleanly
        }
      }

      setIsSubscribed(true);
      return {
        ok: true,
        mode: 'browser',
        message: 'ওয়েবসাইট ব্রাউজার নোটিফিকেশন চালু হয়েছে!',
      };
    } finally {
      setBusy(false);
    }
  };

  const disableNotifications = async (): Promise<void> => {
    setBusy(true);
    try {
      if (pushApiSupported) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) {
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        }
      }
      setIsSubscribed(false);
    } finally {
      setBusy(false);
    }
  };

  return {
    supported,
    pushApiSupported,
    permission,
    isSubscribed,
    busy,
    enableNotifications,
    disableNotifications,
  };
}
