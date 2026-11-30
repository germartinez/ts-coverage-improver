import { UnsafeInstallConfigError } from '../../../domain/coverage/coverage.errors.js';
import { manifestWorkspaces, lockMode, type PackageManagerProfile } from './package-manager.js';

const NPM_REGISTRY = 'https://registry.npmjs.org';
const PLUGINS = /^plugins\s*:/m;

export const YARN_LOCKFILE = 'yarn.lock';
export const YARN_CONFIG = '.yarnrc.yml';

export const YARN_INSTALL_ENV = {
  YARN_IGNORE_PATH: '1',
  YARN_ENABLE_SCRIPTS: 'false',
  YARN_NODE_LINKER: 'node-modules',
  YARN_NPM_REGISTRY_SERVER: NPM_REGISTRY,
  YARN_REGISTRY: NPM_REGISTRY,
  YARN_ENABLE_GLOBAL_CACHE: 'false',
  YARN_CACHE_FOLDER: '/tmp/.yarn-cache',
  YARN_INSTALL_STATE_PATH: '/work/node_modules/.yarn-install-state.gz',
  YARN_ENABLE_TELEMETRY: '0',
};

export const yarn: PackageManagerProfile = {
  id: 'yarn',
  command: 'yarn',
  binaries: ['yarn', 'yarnpkg'],
  corepack: true,
  lockfiles: [YARN_LOCKFILE],
  workspaceBuild: null,
  installEnv: YARN_INSTALL_ENV,
  usesVersion: (major) => major !== 1,
  detect: () => Promise.resolve(false),
  workspacePatterns: (_files, root) => Promise.resolve(manifestWorkspaces(root)),
  async checkConfig(files) {
    if (PLUGINS.test((await files.read(YARN_CONFIG)) ?? '')) {
      throw new UnsafeInstallConfigError('its .yarnrc.yml loads Yarn plugins, which are code');
    }
  },
  installCommand(state) {
    const immutable = lockMode(state) === 'frozen' ? '--immutable' : '--no-immutable';
    return `corepack yarn install --mode=skip-build ${immutable}`;
  },
};
