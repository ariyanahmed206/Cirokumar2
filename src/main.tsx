import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initPwaAutoUpdater} from './utils/pwaAutoUpdater';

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

createRoot(document.getElementById('root')!).render(<App />);
