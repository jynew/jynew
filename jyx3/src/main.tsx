import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initPlatformI18n } from './platform/i18nPlatform';
import App from './App';
import './index.css';

async function bootstrap() {
  try {
    await initPlatformI18n();
  } catch (err) {
    console.warn('[i18n] Failed to initialize platform locale, falling back to default:', err);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

void bootstrap();
