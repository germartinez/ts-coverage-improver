export type PackageManagerId = 'npm' | 'pnpm' | 'yarn-classic' | 'yarn';

export interface RepoReader {
  read(relative: string): Promise<string | null>;
  exists(relative: string): Promise<boolean>;
  head(relative: string, bytes: number): Promise<string>;
}

export interface RootManifest {
  readonly workspaces?: unknown;
}

export interface InstallState {
  readonly lockfile: string | null;
  readonly manifestChanged: boolean;
}

export interface PackageManagerProfile {
  readonly id: PackageManagerId;
  readonly command: string;
  readonly binaries: readonly string[];
  readonly corepack: boolean;
  readonly lockfiles: readonly string[];
  readonly workspaceBuild: string | null;
  readonly installEnv: Readonly<Record<string, string>>;
  usesVersion(major: number): boolean;
  detect(files: RepoReader): Promise<boolean>;
  workspacePatterns(files: RepoReader, root: RootManifest): Promise<string[]>;
  checkConfig(files: RepoReader, workspaces: readonly string[]): Promise<void>;
  installCommand(state: InstallState): string;
}

export function manifestWorkspaces(root: RootManifest): string[] {
  const { workspaces } = root;
  const list =
    typeof workspaces === 'object' && workspaces !== null && 'packages' in workspaces
      ? workspaces.packages
      : workspaces;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

export function lockMode(state: InstallState): 'none' | 'frozen' | 'update' {
  if (state.lockfile === null) return 'none';
  return state.manifestChanged ? 'update' : 'frozen';
}
