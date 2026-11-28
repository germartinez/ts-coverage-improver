import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  NoTestRunnerError,
  UnsafeInstallConfigError,
  UnsupportedPackageManagerError,
} from '../../domain/coverage/coverage.errors.js';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_LOCKFILE_BYTES = 64 * 1024 * 1024;
const NPM_LOCKFILES = ['npm-shrinkwrap.json', 'package-lock.json'];
const PNPM_LOCKFILE = 'pnpm-lock.yaml';
const YARN_LOCKFILE = 'yarn.lock';
const ALL_LOCKFILES = [...NPM_LOCKFILES, PNPM_LOCKFILE, YARN_LOCKFILE];
const PACKAGE_MANAGER_FIELD =
  /^(npm|pnpm|yarn)@(\d+)\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+sha(?:1|224|256|384|512)\.[0-9a-f]+)?$/;
const UNSUPPORTED_PROTOCOLS: Record<PackageManager, RegExp> = {
  npm: /^(?:workspace|catalog|link|portal|patch|jsr):/,
  pnpm: /^(?:portal|patch|jsr):/,
  'yarn-classic': /^(?:workspace|catalog|portal|patch|jsr):/,
  yarn: /^(?:jsr):/,
};
const PACKAGE_MANAGER_NAMES: Record<PackageManager, string> = {
  npm: 'npm',
  pnpm: 'pnpm',
  'yarn-classic': 'Yarn 1',
  yarn: 'Yarn',
};
const EXEC_PROTOCOL = /^exec:/;
const YARN_PLUGINS = /^plugins\s*:/m;
const PNPM_CONFIG_DEPENDENCIES = /^configDependencies\s*:/m;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
const GIT_SOURCE =
  /\bgit\+[a-z]+:|\bgit:\/\/|\b(?:github|gitlab|bitbucket|gist):|\btype:\s*git\b|#commit=|codeload\.github\.com/;
const HOSTED_SHORTHAND = /^[\w-][\w.-]*\/[\w.-]+(?:#.*)?$/;
const HOSTED_URL =
  /^[a-z+]+:\/\/(?:[^/]*@)?(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)[/:]/i;
const MAX_TARGETS = 50;
const SCRIPT_DEPTH = 3;
const SAFE_PATH = /^[\w@.-]+(\/[\w@.-]+)*$/;
const JEST_COMMAND = /(?:^|[\s;&|(])jest(?=$|[\s;&|)])/;
const CONFIG_FLAG = /(?:^|[\s;&|(])jest\b[^&|;]*?\s(?:--config|-c)(?:=|\s+)([\w./-]+)/;
const SCRIPT_REFERENCE = /(^|[\s;&|(])(?:npm|pnpm|yarn)\s+(?:run\s+)?([\w:.-]+)/g;
const JEST_CONFIG_FILES = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map(
  (extension) => `jest.config.${extension}`,
);

export interface SetupFile {
  readonly path: string;
  readonly content: string;
}

export interface TargetPackage {
  readonly directory: string;
  readonly tested: boolean;
}

class RepoFiles {
  private readonly overlay: ReadonlyMap<string, string>;

  constructor(
    readonly root: string,
    overlay: readonly SetupFile[],
  ) {
    this.overlay = new Map(overlay.map((file) => [file.path, file.content]));
  }

  get manifestChanged(): boolean {
    return [...this.overlay.keys()].some((file) => path.posix.basename(file) === 'package.json');
  }

  async read(relative: string): Promise<string | null> {
    const added = this.overlay.get(relative);
    if (added !== undefined) return added.length <= MAX_MANIFEST_BYTES ? added : null;
    return readSmallFile(path.join(this.root, relative));
  }

  async exists(relative: string): Promise<boolean> {
    return this.overlay.has(relative) || isFile(path.join(this.root, relative));
  }
}

function inDirectory(directory: string, name: string): string {
  return path.posix.join(directory, name);
}

export interface TestTarget {
  readonly directory: string;
  readonly configPath: string | null;
}

export type PackageManager = 'npm' | 'pnpm' | 'yarn-classic' | 'yarn';

export interface TestSetup {
  readonly packageManager: PackageManager;
  readonly lockfile: string | null;
  readonly manifestChanged: boolean;
  readonly buildCommand: string | null;
  readonly targets: readonly TestTarget[];
}

interface PackageJson {
  readonly name?: unknown;
  readonly packageManager?: unknown;
  readonly dependencies?: Record<string, unknown>;
  readonly devDependencies?: Record<string, unknown>;
  readonly optionalDependencies?: Record<string, unknown>;
  readonly scripts?: Record<string, unknown>;
  readonly workspaces?: unknown;
}

export async function detectTestSetup(
  repoDir: string,
  overlay: readonly SetupFile[] = [],
): Promise<TestSetup> {
  const files = new RepoFiles(repoDir, overlay);
  const root = await readPackageJson(files, '.');
  if (!root) throw new NoTestRunnerError();
  const packageManager = await detectPackageManager(files, root);
  const workspaces = await findWorkspaces(files, root, packageManager);
  if (
    packageManager === 'npm' &&
    workspaces.length === 0 &&
    (await files.exists('pnpm-workspace.yaml'))
  ) {
    throw new UnsupportedPackageManagerError(
      'its packages are listed only in pnpm-workspace.yaml, which npm does not read',
    );
  }
  const manifests: [string, PackageJson][] = [['.', root]];
  for (const directory of workspaces) {
    const manifest = await readPackageJson(files, directory);
    if (manifest) manifests.push([directory, manifest]);
  }
  const dependencies = manifests.map(([, manifest]) => manifest);
  refuseUnsupportedProtocols(dependencies, packageManager);
  await refuseGitDependencies(repoDir, dependencies);
  await refuseInstallCode(files, packageManager);
  const lockfile = await lockfileOf(repoDir, packageManager);

  const targets: TestTarget[] = [];
  for (const [directory, manifest] of manifests) {
    if (targets.length === MAX_TARGETS) break;
    const target = await jestTarget(files, directory, manifest, root);
    if (target) targets.push(target);
  }
  if (targets.length === 0) {
    const fallback = rootByDependency(root);
    if (!fallback) throw new NoTestRunnerError();
    targets.push(fallback);
  }

  return {
    packageManager,
    lockfile,
    manifestChanged: files.manifestChanged,
    buildCommand: buildCommand(packageManager, manifests.slice(1)),
    targets,
  };
}

async function detectPackageManager(files: RepoFiles, root: PackageJson): Promise<PackageManager> {
  if (root.packageManager !== undefined) {
    const match =
      typeof root.packageManager === 'string'
        ? PACKAGE_MANAGER_FIELD.exec(root.packageManager)
        : null;
    if (!match) {
      throw new UnsafeInstallConfigError(
        'the packageManager field must name npm, pnpm or Yarn with an exact version',
      );
    }
    const [, name, major] = match;
    if (name === 'yarn') return major === '1' ? 'yarn-classic' : 'yarn';
    return name === 'pnpm' ? 'pnpm' : 'npm';
  }
  if (await files.exists(PNPM_LOCKFILE)) return 'pnpm';
  if (await files.exists('pnpm-workspace.yaml')) return 'pnpm';
  if (await files.exists(YARN_LOCKFILE)) {
    if ((await files.exists('.yarnrc.yml')) || !(await isYarnClassicLockfile(files))) {
      throw new UnsupportedPackageManagerError(
        'it uses Yarn 2 or later without a packageManager field naming the Yarn version',
      );
    }
    return 'yarn-classic';
  }
  return 'npm';
}

async function isYarnClassicLockfile(files: RepoFiles): Promise<boolean> {
  return !(await readHead(path.join(files.root, YARN_LOCKFILE), 1024)).includes('__metadata:');
}

function buildCommand(
  packageManager: PackageManager,
  packages: readonly [string, PackageJson][],
): string | null {
  if (packages.length === 0) return null;
  if (packageManager === 'npm') return 'npm run build --workspaces --if-present';
  const builds = buildOrder(packages).map(
    (directory) => `(cd '${directory}' && npm run build --if-present)`,
  );
  return `{ ${builds.join('; ')}; }`;
}

function buildOrder(packages: readonly [string, PackageJson][]): string[] {
  const byName = new Map<string, string>();
  for (const [directory, manifest] of packages) {
    if (typeof manifest.name === 'string') byName.set(manifest.name, directory);
  }
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const manifests = new Map(packages);
  const visit = (directory: string) => {
    if (ordered.includes(directory) || visiting.has(directory)) return;
    visiting.add(directory);
    const manifest = manifests.get(directory);
    for (const name of Object.keys(manifest ? allDependenciesOf(manifest) : {})) {
      const dependency = byName.get(name);
      if (dependency !== undefined) visit(dependency);
    }
    ordered.push(directory);
  };
  for (const [directory] of packages) visit(directory);
  return ordered;
}

export function expandScript(scripts: Record<string, unknown> | undefined, name: string): string {
  const expand = (script: string, depth: number): string =>
    depth === 0
      ? script
      : script.replace(SCRIPT_REFERENCE, (match, prefix: string, reference: string) => {
          const referenced = scripts?.[reference];
          return typeof referenced === 'string'
            ? `${prefix}(${expand(referenced, depth - 1)})`
            : match;
        });
  const script = scripts?.[name];
  return typeof script === 'string' ? expand(script, SCRIPT_DEPTH) : '';
}

export function configFromTestScript(script: string): string | null {
  const configPath = CONFIG_FLAG.exec(script)?.[1];
  if (!configPath || configPath.startsWith('/') || configPath.split('/').includes('..')) {
    return null;
  }
  return configPath;
}

export async function targetPackage(repoDir: string, targetPath: string): Promise<TargetPackage> {
  const files = new RepoFiles(repoDir, []);
  const root = await readPackageJson(files, '.');
  const packageManager = root
    ? await detectPackageManager(files, root).catch(() => 'npm' as const)
    : 'npm';
  const directories = root ? ['.', ...(await findWorkspaces(files, root, packageManager))] : ['.'];
  const directory =
    directories
      .filter((candidate) => candidate === '.' || targetPath.startsWith(`${candidate}/`))
      .sort((a, b) => b.length - a.length)[0] ?? '.';
  try {
    const setup = await detectTestSetup(repoDir);
    return { directory, tested: setup.targets.some((target) => target.directory === directory) };
  } catch {
    return { directory, tested: false };
  }
}

async function jestTarget(
  files: RepoFiles,
  directory: string,
  manifest: PackageJson,
  root: PackageJson,
): Promise<TestTarget | null> {
  const script = expandScript(manifest.scripts, 'test');
  if (JEST_COMMAND.test(script)) return { directory, configPath: configFromTestScript(script) };
  if (!('jest' in dependenciesOf(manifest)) && !('jest' in dependenciesOf(root))) return null;
  for (const name of JEST_CONFIG_FILES) {
    if (await files.exists(inDirectory(directory, name))) return { directory, configPath: name };
  }
  return null;
}

function refuseUnsupportedProtocols(
  manifests: readonly PackageJson[],
  packageManager: PackageManager,
): void {
  const unsupported = UNSUPPORTED_PROTOCOLS[packageManager];
  for (const manifest of manifests) {
    for (const spec of Object.values(allDependenciesOf(manifest))) {
      if (typeof spec !== 'string') continue;
      if (EXEC_PROTOCOL.test(spec)) {
        throw new UnsafeInstallConfigError(
          'a package.json uses "exec:" versions, which run repository code during the install',
        );
      }
      if (unsupported.test(spec)) {
        throw new UnsupportedPackageManagerError(
          `a package.json uses "${spec.split(':')[0]}:" versions, which ${PACKAGE_MANAGER_NAMES[packageManager]} does not understand`,
        );
      }
    }
  }
}

async function refuseInstallCode(files: RepoFiles, packageManager: PackageManager): Promise<void> {
  if (packageManager === 'yarn' && YARN_PLUGINS.test((await files.read('.yarnrc.yml')) ?? '')) {
    throw new UnsafeInstallConfigError('its .yarnrc.yml loads Yarn plugins, which are code');
  }
  if (
    packageManager === 'pnpm' &&
    PNPM_CONFIG_DEPENDENCIES.test((await files.read('pnpm-workspace.yaml')) ?? '')
  ) {
    throw new UnsafeInstallConfigError(
      'its pnpm-workspace.yaml installs configDependencies, which can load code',
    );
  }
}

async function lockfileOf(repoDir: string, packageManager: PackageManager): Promise<string | null> {
  const names =
    packageManager === 'npm'
      ? NPM_LOCKFILES
      : packageManager === 'pnpm'
        ? [PNPM_LOCKFILE]
        : [YARN_LOCKFILE];
  for (const name of names) {
    if (await isFile(path.join(repoDir, name))) return name;
  }
  return null;
}

async function refuseGitDependencies(
  repoDir: string,
  manifests: readonly PackageJson[],
): Promise<void> {
  for (const name of ALL_LOCKFILES) {
    const file = path.join(repoDir, name);
    let stat;
    try {
      stat = await fs.lstat(file);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > MAX_LOCKFILE_BYTES) {
      throw new UnsafeInstallConfigError(`${name} is not a regular file of at most 64 MB`);
    }
    if (GIT_SOURCE.test(await fs.readFile(file, 'utf8'))) {
      throw new UnsafeInstallConfigError(`${name} installs a dependency from a git repository`);
    }
  }
  for (const manifest of manifests) {
    if (Object.values(allDependenciesOf(manifest)).some(isGitSpec)) {
      throw new UnsafeInstallConfigError('a package.json depends on a git repository');
    }
  }
}

function isGitSpec(spec: unknown): boolean {
  if (typeof spec !== 'string' || spec.startsWith('.')) return false;
  return GIT_SOURCE.test(spec) || HOSTED_SHORTHAND.test(spec) || HOSTED_URL.test(spec);
}

function rootByDependency(root: PackageJson): TestTarget | null {
  return 'jest' in dependenciesOf(root) ? { directory: '.', configPath: null } : null;
}

function dependenciesOf(manifest: PackageJson): Record<string, unknown> {
  return { ...manifest.dependencies, ...manifest.devDependencies };
}

function allDependenciesOf(manifest: PackageJson): Record<string, unknown> {
  const all: Record<string, unknown> = {};
  for (const field of DEPENDENCY_FIELDS) {
    const specs = manifest[field];
    if (typeof specs === 'object' && specs !== null) Object.assign(all, specs);
  }
  return all;
}

async function findWorkspaces(
  files: RepoFiles,
  root: PackageJson,
  packageManager: PackageManager,
): Promise<string[]> {
  const patterns =
    packageManager === 'pnpm'
      ? pnpmWorkspacePatterns((await files.read('pnpm-workspace.yaml')) ?? '')
      : workspacePatterns(root.workspaces);
  const directories = new Set<string>();
  for (const pattern of patterns) {
    for (const directory of await expandPattern(files.root, pattern)) directories.add(directory);
  }
  return [...directories].sort();
}

function workspacePatterns(workspaces: unknown): string[] {
  const list =
    typeof workspaces === 'object' && workspaces !== null && 'packages' in workspaces
      ? workspaces.packages
      : workspaces;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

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

async function expandPattern(repoDir: string, pattern: string): Promise<string[]> {
  const clean = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  if (clean.startsWith('!')) return [];
  const wildcard = /^(.*)\/\*{1,2}$/.exec(clean);
  const parent = wildcard?.[1];
  const candidates =
    parent === undefined
      ? [clean]
      : await fs
          .readdir(path.join(repoDir, parent), { withFileTypes: true })
          .then((entries) =>
            entries
              .filter((entry) => entry.isDirectory())
              .map((entry) => `${parent}/${entry.name}`),
          )
          .catch(() => []);
  const found: string[] = [];
  for (const candidate of candidates) {
    if (!SAFE_PATH.test(candidate) || candidate.split('/').includes('..')) continue;
    if (await isDirectory(path.join(repoDir, candidate))) found.push(candidate);
  }
  return found;
}

async function readPackageJson(files: RepoFiles, directory: string): Promise<PackageJson | null> {
  const text = await files.read(inDirectory(directory, 'package.json'));
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

async function readHead(file: string, bytes: number): Promise<string> {
  if (!(await isFile(file))) return '';
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function readSmallFile(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return null;
    return await fs.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function isDirectory(directory: string): Promise<boolean> {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await fs.lstat(file)).isFile();
  } catch {
    return false;
  }
}
