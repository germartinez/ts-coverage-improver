import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  NoTestRunnerError,
  UnsafeInstallConfigError,
} from '../../domain/coverage/coverage.errors.js';
import {
  configFromTestScript,
  detectTestSetup,
  expandScript,
  targetPackage,
} from './test-setup.js';
import { pnpmWorkspacePatterns } from './package-managers/index.js';

describe('detectTestSetup', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'test-setup-'));
  });

  afterEach(() => fs.rm(dir, { recursive: true, force: true }));

  const write = async (name: string, content: unknown) => {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(
      path.join(dir, name),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  };

  it('runs Jest at the root, with the npm lockfile', async () => {
    await write('package.json', {
      devDependencies: { jest: '^30.0.0' },
      scripts: { test: 'npm run lint && jest', lint: 'eslint .' },
    });
    await write('package-lock.json', '{}');

    expect(await detectTestSetup(dir)).toMatchObject({
      packageManager: 'npm',
      lockfile: 'package-lock.json',
      manifestChanged: false,
      buildCommand: null,
      targets: [{ directory: '.', configPath: null }],
    });
  });

  it.each([
    ['pnpm@10.34.9', 'pnpm'],
    ['pnpm@10.34.9+sha512.f49b5a8e', 'pnpm'],
    ['yarn@1.22.22', 'yarn-classic'],
    ['yarn@4.9.2', 'yarn'],
    ['npm@11.0.0', 'npm'],
  ])('takes the package manager from packageManager %s', async (field, packageManager) => {
    await write('package.json', { packageManager: field, devDependencies: { jest: '^30.0.0' } });
    await write('yarn.lock', '');

    expect((await detectTestSetup(dir)).packageManager).toBe(packageManager);
  });

  it.each([
    'pnpm@https://registry.npmjs.org/evil/-/evil-1.0.0.tgz',
    'pnpm@latest',
    'pnpm@^10',
    'bun@1.2.0',
    42,
  ])(
    'refuses packageManager %j, which is not an exact npm, pnpm or Yarn version',
    async (field) => {
      await write('package.json', { packageManager: field, devDependencies: { jest: '^30.0.0' } });

      await expect(detectTestSetup(dir)).rejects.toThrow(UnsafeInstallConfigError);
    },
  );

  it.each([
    [['pnpm-lock.yaml'], 'pnpm', 'pnpm-lock.yaml'],
    [['pnpm-workspace.yaml'], 'pnpm', null],
    [['yarn.lock'], 'yarn-classic', 'yarn.lock'],
    [['package-lock.json', 'pnpm-lock.yaml'], 'pnpm', 'pnpm-lock.yaml'],
    [[], 'npm', null],
  ])('without packageManager, %j means %s', async (present, packageManager, lockfile) => {
    await write('package.json', { devDependencies: { jest: '^30.0.0' } });
    for (const name of present) await write(name, '# yarn lockfile v1\n');

    expect(await detectTestSetup(dir)).toMatchObject({ packageManager, lockfile });
  });

  it('refuses a Yarn 2+ lockfile without packageManager, which Corepack would give to Yarn 1', async () => {
    await write('package.json', { devDependencies: { jest: '^30.0.0' } });
    await write('yarn.lock', '__metadata:\n  version: 8\n');

    await expect(detectTestSetup(dir)).rejects.toThrow('Yarn 2 or later without a packageManager');
  });

  it('refuses Yarn plugins and pnpm config dependencies, which run during the install', async () => {
    await write('package.json', { packageManager: 'yarn@4.9.2' });
    await write('.yarnrc.yml', 'plugins:\n  - path: .yarn/plugins/evil.cjs\n');
    await expect(detectTestSetup(dir)).rejects.toThrow('loads Yarn plugins');

    await write('package.json', { packageManager: 'pnpm@10.34.9' });
    await write('pnpm-workspace.yaml', 'configDependencies:\n  evil: 1.0.0+sha512-x\n');
    await expect(detectTestSetup(dir)).rejects.toThrow('configDependencies');
  });

  it('refuses exec: versions for every package manager', async () => {
    await write('package.json', {
      packageManager: 'yarn@4.9.2',
      devDependencies: { jest: '^30.0.0', x: 'exec:./build.js' },
    });

    await expect(detectTestSetup(dir)).rejects.toThrow('run repository code during the install');
  });

  it('runs a pnpm workspace listed in pnpm-workspace.yaml and builds it in dependency order', async () => {
    await write('package.json', {
      packageManager: 'pnpm@10.34.9',
      devDependencies: { jest: '^30.0.0', '@x/kit': 'workspace:^' },
    });
    await write(
      'pnpm-workspace.yaml',
      'packages:\n  - \'packages/*\' # the kits\n  - "!packages/skip"\n\nonlyBuiltDependencies:\n  - esbuild\n',
    );
    await write('pnpm-lock.yaml', '');
    await write('packages/a-app/package.json', {
      name: '@x/app',
      dependencies: { '@x/kit': 'workspace:^', lodash: 'catalog:' },
      scripts: { test: 'jest' },
    });
    await write('packages/kit/package.json', { name: '@x/kit', scripts: { test: 'mocha' } });

    expect(await detectTestSetup(dir)).toMatchObject({
      packageManager: 'pnpm',
      lockfile: 'pnpm-lock.yaml',
      manifestChanged: false,
      buildCommand:
        "{ (cd 'packages/kit' && npm run build --if-present); (cd 'packages/a-app' && npm run build --if-present); }",
      targets: [{ directory: 'packages/a-app', configPath: null }],
    });
  });

  it('uses the config file named in the test script', async () => {
    await write('package.json', {
      devDependencies: { jest: '^30.0.0' },
      scripts: { test: 'yarn lint && jest --config test/jest.config.js', lint: 'eslint .' },
    });

    expect((await detectTestSetup(dir)).targets).toMatchObject([
      { directory: '.', configPath: 'test/jest.config.js' },
    ]);
  });

  it('falls back to the root dependency when no test script runs Jest', async () => {
    await write('package.json', { devDependencies: { jest: '^30.0.0' } });

    expect((await detectTestSetup(dir)).targets).toMatchObject([
      { directory: '.', configPath: null },
    ]);
  });

  it('runs each npm workspace package whose test script uses Jest or Vitest, and builds them', async () => {
    await write('package.json', { workspaces: { packages: ['apps/*', 'libs/core'] } });
    await write('apps/site/package.json', { scripts: { test: 'vitest' } });
    await write('apps/api/package.json', {
      scripts: { test: 'pnpm unit', unit: 'jest -c jest.unit.js' },
    });
    await write('libs/core/package.json', { scripts: { test: 'jest' } });

    const setup = await detectTestSetup(dir);

    expect(setup.buildCommand).toBe('npm run build --workspaces --if-present');
    expect(setup.targets).toMatchObject([
      { directory: 'apps/api', runner: 'jest', configPath: 'jest.unit.js' },
      { directory: 'apps/site', runner: 'vitest', configPath: null },
      { directory: 'libs/core', runner: 'jest', configPath: null },
    ]);
  });

  it('runs a package that has a Jest config file and Jest as a dependency', async () => {
    await write('package.json', {
      workspaces: ['packages/*'],
      devDependencies: { jest: '^30.0.0' },
    });
    await write('packages/hardhat/package.json', { scripts: { test: 'hardhat test' } });
    await write('packages/hardhat/jest.config.cjs', 'module.exports = {};');
    await write('packages/web/package.json', { scripts: { test: 'mocha' } });
    await write('packages/web/vitest.config.ts', 'export default {};');

    expect((await detectTestSetup(dir)).targets).toMatchObject([
      { directory: 'packages/hardhat', configPath: 'jest.config.cjs' },
    ]);
  });

  it('ignores workspace folders with unsafe names or outside the repository', async () => {
    await write('package.json', { workspaces: ['packages/*', '../outside'] });
    await write('packages/ok/package.json', { scripts: { test: 'jest' } });
    await write('packages/bad name/package.json', { scripts: { test: 'jest' } });
    await write("packages/x';rm -rf ~;'/package.json", { scripts: { test: 'jest' } });

    expect((await detectTestSetup(dir)).targets.map((target) => target.directory)).toEqual([
      'packages/ok',
    ]);
  });

  it.each([
    ['pnpm@10.34.9', ['workspace:^', 'catalog:', 'link:../x']],
    ['yarn@4.9.2', ['workspace:^', 'portal:../x', 'patch:x@1.0.0#p.patch', 'link:../x']],
  ])('with %s, accepts the versions it understands', async (packageManager, specs) => {
    await write('package.json', {
      packageManager,
      workspaces: ['packages/*'],
      devDependencies: { jest: '^30.0.0' },
    });
    await write('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
    await write('packages/lib/package.json', {
      dependencies: Object.fromEntries(specs.map((spec, index) => [`x${index}`, spec])),
    });

    await expect(detectTestSetup(dir)).resolves.toMatchObject({ targets: [{ directory: '.' }] });
  });

  it('refuses npm packages listed only in pnpm-workspace.yaml', async () => {
    await write('package.json', {
      packageManager: 'npm@11.0.0',
      devDependencies: { jest: '^30.0.0' },
    });
    await write('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");

    await expect(detectTestSetup(dir)).rejects.toThrow(
      'its packages are listed only in pnpm-workspace.yaml',
    );
  });

  it('accepts registry, alias and local dependencies', async () => {
    await write('package.json', {
      dependencies: {
        a: '^1.2.3',
        b: 'npm:other@2',
        c: 'file:../c',
        d: '../d',
        f: 'latest',
        g: 'https://registry.example.com/g-1.0.0.tgz',
      },
      devDependencies: { jest: '^30.0.0' },
    });
    await write(
      'package-lock.json',
      '{"packages":{"node_modules/a":{"resolved":"https://registry.npmjs.org/a/-/a-1.2.3.tgz"}}}',
    );

    await expect(detectTestSetup(dir)).resolves.toMatchObject({ lockfile: 'package-lock.json' });
  });

  it('refuses a repository without Jest, Vitest or package.json', async () => {
    await expect(detectTestSetup(dir)).rejects.toThrow(NoTestRunnerError);
    await write('package.json', { devDependencies: { mocha: '^11.0.0' } });
    await expect(detectTestSetup(dir)).rejects.toThrow(NoTestRunnerError);
  });

  it('runs Vitest with the config and coverage provider the package uses', async () => {
    await write('package.json', {
      devDependencies: { vitest: '^3.2.4', '@vitest/coverage-istanbul': '^3.2.4' },
      scripts: { test: 'vitest run --coverage -c vitest.unit.ts' },
    });

    expect((await detectTestSetup(dir)).targets).toEqual([
      {
        directory: '.',
        runner: 'vitest',
        configPath: 'vitest.unit.ts',
        coverageProvider: 'istanbul',
        missingDependency: null,
      },
    ]);
  });

  it('finds a Vitest package by its config file and asks for the missing coverage provider', async () => {
    await write('package.json', {
      workspaces: ['packages/*'],
      devDependencies: { vitest: '^4.0.0' },
    });
    await write('packages/sdk/package.json', { scripts: { test: 'echo none' } });
    await write('packages/sdk/vitest.config.ts', 'export default {};');

    expect((await detectTestSetup(dir)).targets).toEqual([
      {
        directory: 'packages/sdk',
        runner: 'vitest',
        configPath: 'vitest.config.ts',
        coverageProvider: null,
        missingDependency: { name: '@vitest/coverage-v8', version: '^4.0.0' },
      },
    ]);
    expect(await targetPackage(dir, 'packages/sdk/src/a.ts')).toEqual({
      directory: 'packages/sdk',
      tested: true,
      runner: 'vitest',
      missingDependency: { name: '@vitest/coverage-v8', version: '^4.0.0' },
    });
  });

  it('prefers Vitest when a package could run with either runner', async () => {
    await write('package.json', {
      devDependencies: { jest: '^30.0.0', vitest: '^4.0.0', '@vitest/coverage-v8': '^4.0.0' },
    });
    await write('jest.config.ts', 'export default {};');
    await write('vitest.config.ts', 'export default {};');

    expect((await detectTestSetup(dir)).targets).toEqual([
      {
        directory: '.',
        runner: 'vitest',
        configPath: 'vitest.config.ts',
        coverageProvider: 'v8',
        missingDependency: null,
      },
    ]);
  });

  it('reads the package.json and config files a candidate adds over the synced files', async () => {
    await write('package.json', { scripts: { test: 'echo "Error: no test specified" && exit 1' } });
    await write('package-lock.json', '{}');
    await expect(detectTestSetup(dir)).rejects.toThrow(NoTestRunnerError);

    const setup = await detectTestSetup(dir, [
      {
        path: 'package.json',
        content: JSON.stringify({ devDependencies: { jest: '^30.0.0', 'ts-jest': '^29.4.0' } }),
      },
      { path: 'jest.config.cjs', content: 'module.exports = {};' },
    ]);

    expect(setup).toMatchObject({
      manifestChanged: true,
      lockfile: 'package-lock.json',
      targets: [{ directory: '.', configPath: 'jest.config.cjs' }],
    });
  });

  it('finds the package that contains a target file and whether Jest tests it', async () => {
    await write('package.json', { workspaces: ['packages/*'] });
    await write('packages/hardhat/package.json', { scripts: { test: 'hardhat test' } });
    await write('packages/web/package.json', { scripts: { test: 'jest' } });

    expect(await targetPackage(dir, 'packages/hardhat/deploy/deploy.ts')).toMatchObject({
      directory: 'packages/hardhat',
      tested: false,
    });
    expect(await targetPackage(dir, 'packages/web/src/a.ts')).toMatchObject({
      directory: 'packages/web',
      tested: true,
      runner: 'jest',
    });
    expect(await targetPackage(dir, 'scripts/x.ts')).toMatchObject({
      directory: '.',
      tested: false,
    });
  });

  it('refuses a package.json that is a symbolic link', async () => {
    await write('real.json', { devDependencies: { jest: '^30.0.0' } });
    await fs.symlink(path.join(dir, 'real.json'), path.join(dir, 'package.json'));

    await expect(detectTestSetup(dir)).rejects.toThrow(NoTestRunnerError);
  });
});

describe('pnpmWorkspacePatterns', () => {
  it('reads the packages list and nothing else', () => {
    const yaml = [
      'packages:',
      "  - 'packages/*'",
      '  - "apps/web" # site',
      '  - tools/cli',
      '',
      'catalog:',
      '  - not-a-package',
    ].join('\n');

    expect(pnpmWorkspacePatterns(yaml)).toEqual(['packages/*', 'apps/web', 'tools/cli']);
  });
});

describe('expandScript', () => {
  it('inlines referenced scripts and stops at a fixed depth', () => {
    const scripts = { test: 'npm run unit', unit: 'pnpm inner', inner: 'yarn test' };

    expect(expandScript(scripts, 'test')).toBe('(((npm run unit)))');
    expect(expandScript({ test: 'pnpm run unit', unit: 'jest' }, 'test')).toBe('(jest)');
    expect(expandScript({}, 'test')).toBe('');
  });
});

describe('configFromTestScript', () => {
  it.each([
    ['jest -c=jest.unit.js', 'jest.unit.js'],
    ['(jest --config test/jest.config.js)', 'test/jest.config.js'],
    ['jest', null],
    ['vitest run -c=vitest.unit.ts', null],
    ['ts-jest --config x.js', null],
    ['jest --config ../outside.js', null],
    ['jest --config /etc/jest.js', null],
    ['jest --config "$(curl x)"', null],
    ['eslint --config x.js && jest', null],
  ])('reads the config from %j', (script, expected) => {
    expect(configFromTestScript(script)).toBe(expected);
  });
});
