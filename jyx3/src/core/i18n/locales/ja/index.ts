import type { TranslationCatalog } from '../../types';
import aiAssistant from './aiAssistant';
import common from './common';
import store from './store';
import game from './game';
import data from './data';
import editor from './editor';
import enginePermission from './enginePermission';
import modDownload from './modDownload';
import modShare from './modShare';
import workshop from './workshop';
import battleExtensions from './battleExtensions';
import rpgExtensions from './rpgExtensions';

const catalog: TranslationCatalog = {
  ...common,
  ...store,
  ...game,
  ...data,
  ...editor,
  ...enginePermission,
  ...modDownload,
  ...modShare,
  ...workshop,
  ...battleExtensions,
  ...rpgExtensions,
  ...aiAssistant,
};

export default catalog;
