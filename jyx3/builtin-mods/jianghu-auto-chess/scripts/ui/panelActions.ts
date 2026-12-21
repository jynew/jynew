// @mod-owned
import type { CustomPanelSpec } from 'jyx3';

export type Action = NonNullable<CustomPanelSpec['footerActions']>[number];
export type Widgets = NonNullable<CustomPanelSpec['widgets']>;
export const action = (label: string, api: string, tone: Action['tone'] = 'secondary',
  args: unknown[] = [], disabled = false): Action => ({
  id: api + '_' + args.join('_'), label, actionApi: 'Jh' + api, actionArgs: args, tone, disabled,
});
export const back = () => action('暂离', 'Pause');
