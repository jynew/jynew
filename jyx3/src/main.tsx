import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initPlatformI18n } from './platform/i18nPlatform';
import { installVitePreloadErrorRecovery } from './platform/resilientFetch';
import App from './App';
import './index.css';

interface Jyx3BootHandle {
  start?: () => void;
  markScriptStarted?: () => void;
  setStage?: (stageKey: string, pct?: number) => void;
  markReady?: () => void;
}

declare global {
  interface Window {
    __JYX3_BOOT__?: Jyx3BootHandle;
    __JYX3_MAIN_BOOTED__?: boolean;
  }
}

window.__JYX3_BOOT__?.markScriptStarted?.();

if (!window.__JYX3_MAIN_BOOTED__) {
  window.__JYX3_MAIN_BOOTED__ = true;
  installVitePreloadErrorRecovery();

  // Clean up any cache-bypass reload stamp once the fresh document has booted.
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('__jyx3_reload')) {
      url.searchParams.delete('__jyx3_reload');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore restricted History environments
  }

  const bootstrap = async () => {
    window.__JYX3_BOOT__?.setStage?.('i18n', 88);
    try {
      await initPlatformI18n();
    } catch (err) {
      console.warn('[i18n] Failed to initialize platform locale, falling back to default:', err);
    }
    window.__JYX3_BOOT__?.setStage?.('mounting', 95);
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>
    );
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.__JYX3_BOOT__?.markReady?.();
        // Clear the bright boot-screen inline background so src/index.css (#000) applies once mounted.
        document.documentElement.style.backgroundColor = '';
        document.body.style.backgroundColor = '';
      });
    });
  };

  void bootstrap();
}
