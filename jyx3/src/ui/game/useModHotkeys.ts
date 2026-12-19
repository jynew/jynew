import { useEffect } from 'react';
import { findModHotkey, readHotkeyOverrides } from '../../core/extensions/modUiInput';
import { useGameStore } from '../../store/gameStore';
import { addKeyInterceptor } from './controls/keyIntercept';

/**
 * Dispatches MOD hotkeys (`sdk.ui.registerHotkey`) while playing: the frontmost surface's
 * `data-game-scope` picks the context, the player's rebindings override default keys.
 */
export function useModHotkeys(): void {
  useEffect(
    () =>
      addKeyInterceptor((event, ctx) => {
        if (ctx.phase !== 'down' || event.repeat) return false;
        const st = useGameStore.getState();
        const rt = st.modExtensionRuntime;
        if (!rt || rt.isDisposed() || st.isEventRunning) return false;
        const hotkeys = rt.getHotkeys();
        if (hotkeys.length === 0) return false;
        const spec = findModHotkey(hotkeys, ctx.key, ctx.scope, readHotkeyOverrides(st.activeMod.meta.id));
        if (!spec) return false;
        void st.invokeCustomLuaApi(spec.actionApi, spec.actionArgs ?? [spec.id]);
        return true;
      }),
    []
  );
}
