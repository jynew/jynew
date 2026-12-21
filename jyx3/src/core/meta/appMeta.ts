import pkg from '../../../package.json';
import { t } from '../i18n';
import { JYX3_GITHUB_REPO_URL, JYX3_GITHUB_TREE_URL } from '../mod/modAgentsDocs';

/**
 * Single source of truth for JYX3 / 侠启STUDIO release, copyright, and contact metadata.
 * Rendered consistently across the web homepage footer, Studio Help -> About modal,
 * and in-game TitleScreen About sheet.
 */
export const APP_META = {
  productName: '《群侠传，启动！》',
  studioName: '侠启STUDIO',
  version: pkg.version || '2.0.0',
  copyrightOwner: 'jynew 开源项目（jynew开源）',
  copyrightNotice: 'Copyright © jynew开源 · 金庸群侠传 3D 重制版开源社区',
  communitySlogan: '自由社区，一切均免费',
  contactEmail: 'zhidaxia@xiastart.com',
  contactMailto: 'mailto:zhidaxia@xiastart.com',
  repoUrl: JYX3_GITHUB_REPO_URL,
  treeUrl: JYX3_GITHUB_TREE_URL,
  issuesUrl: `${JYX3_GITHUB_REPO_URL}/issues`,
  sponsorsUrl: 'https://github.com/sponsors/chenggongchina',
  afdianUrl: 'https://ifdian.net/a/jynew',
  donorsUrl: `${JYX3_GITHUB_REPO_URL}/blob/main/DONORS.md`,
  licenseUrl: `${JYX3_GITHUB_REPO_URL}/blob/main/LICENSE`,
  communityLicenseUrl: `${JYX3_GITHUB_REPO_URL}/blob/main/COMMUNITY_LICENSE_FOR_JYX2/README.md`,
} as const;

export function getLocalizedAppMeta() {
  return {
    ...APP_META,
    productName: t(APP_META.productName),
    studioName: t(APP_META.studioName),
    copyrightOwner: t(APP_META.copyrightOwner),
    copyrightNotice: t(APP_META.copyrightNotice),
    communitySlogan: t(APP_META.communitySlogan),
  };
}

export interface AppReleaseInfo {
  version: string;
  gitCommit?: string;
  builtAt?: string;
  mode: 'build' | 'serve';
  /** Formatted release tag, e.g. `v2.0.0 (f7bf480)` or `v2.0.0`. */
  displayVersion: string;
}

export function getAppReleaseInfo(): AppReleaseInfo {
  const cfg =
    typeof __JYX3_BUILD_CONFIG__ !== 'undefined' ? __JYX3_BUILD_CONFIG__ : undefined;
  const gitCommit = cfg?.gitCommit?.trim() || undefined;
  const builtAt = cfg?.builtAt?.trim() || undefined;
  const mode = cfg?.mode === 'build' ? 'build' : 'serve';
  const displayVersion = gitCommit
    ? `v${APP_META.version} (${gitCommit})`
    : `v${APP_META.version}`;
  return {
    version: APP_META.version,
    gitCommit,
    builtAt,
    mode,
    displayVersion,
  };
}
