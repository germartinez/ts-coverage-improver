import { UnsafeInstallConfigError } from '../../../domain/coverage/coverage.errors.js';
import { npm } from './npm.js';
import type { PackageManagerId, PackageManagerProfile, RepoReader } from './package-manager.js';
import { pnpm } from './pnpm.js';
import { yarnClassic } from './yarn-classic.js';
import { yarn } from './yarn.js';

export type {
  PackageManagerId,
  PackageManagerProfile,
  RepoReader,
  RootManifest,
} from './package-manager.js';
export { pnpmWorkspacePatterns } from './pnpm.js';

export const PACKAGE_MANAGERS: Readonly<Record<PackageManagerId, PackageManagerProfile>> = {
  npm,
  pnpm,
  'yarn-classic': yarnClassic,
  yarn,
};

const DETECTION_ORDER: readonly PackageManagerProfile[] = [pnpm, yarnClassic, npm];
const FIELD =
  /^([a-z]+)@(\d+)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+sha(?:1|224|256|384|512)\.[0-9a-f]+)?$/;

export const PACKAGE_MANAGER_COMMANDS: readonly string[] = [
  ...new Set(Object.values(PACKAGE_MANAGERS).map((profile) => profile.command)),
];

export async function detectPackageManager(
  files: RepoReader,
  field: unknown,
): Promise<PackageManagerProfile> {
  if (field !== undefined) {
    const match = typeof field === 'string' ? FIELD.exec(field) : null;
    const major = Number(match?.[2]);
    const profile = Object.values(PACKAGE_MANAGERS).find(
      (candidate) => candidate.command === match?.[1] && candidate.usesVersion(major),
    );
    if (!profile) {
      throw new UnsafeInstallConfigError(
        `the packageManager field must name ${PACKAGE_MANAGER_COMMANDS.join(', ')} with an exact version`,
      );
    }
    return profile;
  }
  for (const profile of DETECTION_ORDER) {
    if (await profile.detect(files)) return profile;
  }
  return npm;
}
