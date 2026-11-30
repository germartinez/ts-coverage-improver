import { UnsafeInstallConfigError } from '../../../domain/coverage/coverage.errors.js';
import { lockMode, type PackageManagerProfile } from './package-manager.js';

const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const LOCKFILE = 'pnpm-lock.yaml';
const CONFIG_DEPENDENCIES = /^configDependencies\s*:/m;
const LOCK_FLAGS = {
  none: '--no-frozen-lockfile --config.lockfile=false',
  frozen: '--frozen-lockfile',
  update: '--no-frozen-lockfile',
};

export const PNPM_STORE = '/work/node_modules/.pnpm-store';

export function pnpmWorkspacePatterns(yaml: string): string[] {
  const patterns: string[] = [];
  let inPackages = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      inPackages = /^packages\s*:\s*(?:#.*)?$/.test(line);
      continue;
    }
    if (!inPackages) continue;
    const item = /^\s+-\s*(['"]?)([^'"#]+?)\1\s*(?:#.*)?$/.exec(line);
    if (item?.[2]) patterns.push(item[2]);
  }
  return patterns;
}

export const pnpm: PackageManagerProfile = {
  id: 'pnpm',
  command: 'pnpm',
  binaries: ['pnpm', 'pnpx'],
  corepack: true,
  lockfiles: [LOCKFILE],
  workspaceBuild: null,
  installEnv: {},
  usesVersion: () => true,
  async detect(files) {
    return (await files.exists(LOCKFILE)) || files.exists(WORKSPACE_FILE);
  },
  async workspacePatterns(files) {
    return pnpmWorkspacePatterns((await files.read(WORKSPACE_FILE)) ?? '');
  },
  async checkConfig(files) {
    if (CONFIG_DEPENDENCIES.test((await files.read(WORKSPACE_FILE)) ?? '')) {
      throw new UnsafeInstallConfigError(
        'its pnpm-workspace.yaml installs configDependencies, which can load code',
      );
    }
  },
  installCommand(state) {
    const flags = `--ignore-scripts --ignore-pnpmfile --store-dir ${PNPM_STORE}`;
    return `corepack pnpm install ${flags} ${LOCK_FLAGS[lockMode(state)]}`;
  },
};
