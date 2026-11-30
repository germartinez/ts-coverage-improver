import { UnsupportedPackageManagerError } from '../../../domain/coverage/coverage.errors.js';
import { lockMode, manifestWorkspaces, type PackageManagerProfile } from './package-manager.js';
import { YARN_CONFIG, YARN_INSTALL_ENV, YARN_LOCKFILE } from './yarn.js';

const LOCK_FLAGS = { none: ' --no-lockfile', frozen: ' --frozen-lockfile', update: '' };

export const yarnClassic: PackageManagerProfile = {
  id: 'yarn-classic',
  command: 'yarn',
  binaries: ['yarn', 'yarnpkg'],
  corepack: true,
  lockfiles: [YARN_LOCKFILE],
  workspaceBuild: null,
  installEnv: YARN_INSTALL_ENV,
  usesVersion: (major) => major === 1,
  async detect(files) {
    if (!(await files.exists(YARN_LOCKFILE))) return false;
    const berry =
      (await files.exists(YARN_CONFIG)) ||
      (await files.head(YARN_LOCKFILE, 1024)).includes('__metadata:');
    if (berry) {
      throw new UnsupportedPackageManagerError(
        'it uses Yarn 2 or later without a packageManager field naming the Yarn version',
      );
    }
    return true;
  },
  workspacePatterns: (_files, root) => Promise.resolve(manifestWorkspaces(root)),
  checkConfig: () => Promise.resolve(),
  installCommand(state) {
    const flags = '--ignore-scripts --non-interactive --no-progress';
    return `corepack yarn install ${flags}${LOCK_FLAGS[lockMode(state)]}`;
  },
};
