import { UnsupportedPackageManagerError } from '../../../domain/coverage/coverage.errors.js';
import { lockMode, manifestWorkspaces, type PackageManagerProfile } from './package-manager.js';

const FLAGS = '--ignore-scripts --no-audit --no-fund';

export const npm: PackageManagerProfile = {
  id: 'npm',
  command: 'npm',
  binaries: [],
  corepack: false,
  lockfiles: ['npm-shrinkwrap.json', 'package-lock.json'],
  workspaceBuild: 'npm run build --workspaces --if-present',
  installEnv: {},
  usesVersion: () => true,
  detect: () => Promise.resolve(true),
  workspacePatterns: (_files, root) => Promise.resolve(manifestWorkspaces(root)),
  async checkConfig(files, workspaces) {
    if (workspaces.length === 0 && (await files.exists('pnpm-workspace.yaml'))) {
      throw new UnsupportedPackageManagerError(
        'its packages are listed only in pnpm-workspace.yaml, which npm does not read',
      );
    }
  },
  installCommand(state) {
    switch (lockMode(state)) {
      case 'none':
        return `npm install ${FLAGS} --no-package-lock`;
      case 'frozen':
        return `npm ci ${FLAGS}`;
      case 'update':
        return `npm install ${FLAGS}`;
    }
  },
};
