import type { CustomLuaApiMeta } from '../../core/extensions/coreHookTypes';

/**
 * Lightweight zero-Monaco registry holding dynamic custom Lua APIs declared by the
 * currently open MOD (`jyx3.api.register(...)`). Kept in a standalone module so
 * `LuaScriptEditor.tsx` can update completions without statically importing `monaco-editor`.
 */
const dynamicModLuaApis = new Map<string, CustomLuaApiMeta>();

export function setDynamicModLuaApis(apis: CustomLuaApiMeta[]): void {
  dynamicModLuaApis.clear();
  for (const api of apis) {
    if (api.name) {
      dynamicModLuaApis.set(api.name, api);
    }
  }
}

export function getDynamicModLuaApis(): CustomLuaApiMeta[] {
  return Array.from(dynamicModLuaApis.values());
}

export function getDynamicModLuaApi(name: string): CustomLuaApiMeta | undefined {
  return dynamicModLuaApis.get(name);
}

export function hasDynamicModLuaApi(name: string): boolean {
  return dynamicModLuaApis.has(name);
}
