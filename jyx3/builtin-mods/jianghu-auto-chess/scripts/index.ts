import { defineMod } from 'jyx3';
import { registerAutoChessUi } from './ui/autoChessUi';

export default defineMod((sdk) => {
  sdk.log('江湖棋局·联机自走棋 MOD 已加载');
  registerAutoChessUi(sdk);
});
