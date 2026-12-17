import { registerLocaleLoader } from './engine';

let loadersRegistered = false;

export function registerBuiltinLocaleLoaders(): void {
  if (loadersRegistered) return;
  loadersRegistered = true;
  registerLocaleLoader('zh-TW', () => import('./locales/zh-TW').then((m) => m.default));
  registerLocaleLoader('en', () => import('./locales/en').then((m) => m.default));
  registerLocaleLoader('ja', () => import('./locales/ja').then((m) => m.default));
  registerLocaleLoader('ko', () => import('./locales/ko').then((m) => m.default));
}

registerBuiltinLocaleLoaders();
