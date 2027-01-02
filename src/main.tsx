import {Component, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initPwaAutoUpdater} from './utils/pwaAutoUpdater';

class RootErrorBoundary extends Component<
  {children: ReactNode},
  {hasError: boolean; message: string}
> {
  state = {hasError: false, message: ''};

  static getDerivedStateFromError(error: unknown) {
    const msg = error instanceof Error ? error.message : String(error || '');
    return {hasError: true, message: msg.slice(0, 140)};
  }

  private handleResetAndReload = async () => {
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(
          keys
            .filter((k) => k !== 'cksb-fonts-v1' && !k.startsWith('google-fonts-'))
            .map((k) => caches.delete(k).catch(() => false)),
        );
      }
    } catch {
      // ignore cache cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-white text-slate-900 px-6 text-center gap-4">
          <img
            src="/pwa-192x192.png"
            alt="চিরকুমার সংঘ বাংলাদেশ"
            className="w-16 h-16 rounded-2xl object-contain"
          />
          <h1 className="text-lg font-bold text-slate-900">অ্যাপটি খুলতে সমস্যা হয়েছে</h1>
          <p className="text-sm text-slate-600 max-w-xs">
            ধীর নেটওয়ার্ক বা পুরোনো ক্যাশের কারণে এই সমস্যা হতে পারে। নিচের বাটনে চাপ দিয়ে আবার লোড করুন।
          </p>
          <button
            type="button"
            onClick={() => void this.handleResetAndReload()}
            className="px-6 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer"
          >
            আবার লোড করুন
          </button>
          {this.state.message ? (
            <p className="text-[11px] text-slate-400 max-w-xs break-words" dir="ltr">
              {this.state.message}
            </p>
          ) : null}
        </div>
      );
    }
    return this.props.children;
  }
}

initPwaAutoUpdater();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__pwaInstallPrompt = e as unknown as NonNullable<Window['__pwaInstallPrompt']>;
    try {
      localStorage.removeItem('ckb_pwa_installed');
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event('cksb:pwa-prompt-ready'));
  });
  window.addEventListener('appinstalled', () => {
    window.__pwaInstallPrompt = null;
    try {
      localStorage.removeItem('ckb_pwa_installed');
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event('cksb:pwa-installed'));
  });
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);
