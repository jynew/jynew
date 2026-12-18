import type { TranslationCatalog } from '../../types';
import common from './common';
import store from './store';
import game from './game';
import data from './data';
import editor from './editor';
import enginePermission from './enginePermission';
import modDownload from './modDownload';
import modShare from './modShare';
import workshop from './workshop';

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
};

export default catalog;
