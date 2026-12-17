import type { TranslationCatalog } from '../../types';
import common from './common';
import store from './store';
import game from './game';
import data from './data';
import editor from './editor';

const catalog: TranslationCatalog = {
  ...common,
  ...store,
  ...game,
  ...data,
  ...editor,
};

export default catalog;
