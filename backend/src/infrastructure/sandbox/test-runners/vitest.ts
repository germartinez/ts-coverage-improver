import { COVERAGE_PATTERNS, type TestRunnerProfile } from './test-runner.js';

const CONFIG_NAMES = ['vitest.config', 'vite.config'];
const CONFIG_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];
const PROVIDERS = { '@vitest/coverage-v8': 'v8', '@vitest/coverage-istanbul': 'istanbul' };
const DEFAULT_PROVIDER = '@vitest/coverage-v8';

function providerOf(dependencies: Readonly<Record<string, unknown>>): string | null {
  const found = Object.entries(PROVIDERS).find(([name]) => name in dependencies);
  return found ? found[1] : null;
}

export const vitest: TestRunnerProfile = {
  id: 'vitest',
  command: 'vitest',
  label: 'Vitest',
  configFiles: CONFIG_NAMES.flatMap((name) =>
    CONFIG_EXTENSIONS.map((extension) => `${name}.${extension}`),
  ),
  coverageProvider: providerOf,
  missingDependency(dependencies) {
    if (providerOf(dependencies)) return null;
    const version = dependencies.vitest;
    return { name: DEFAULT_PROVIDER, version: typeof version === 'string' ? version : 'latest' };
  },
  testCommand(target, output) {
    const config = target.configPath ? [`--config ${target.configPath}`] : [];
    return [
      'vitest run',
      ...config,
      '--coverage.enabled=true',
      `--coverage.provider=${target.coverageProvider ?? 'v8'}`,
      '--coverage.reportOnFailure=true',
      `'--coverage.include=${COVERAGE_PATTERNS}'`,
      '--coverage.reporter=json-summary',
      '--coverage.reporter=json',
      `--coverage.reportsDirectory=${output}/coverage`,
      '--reporter=json',
      `--outputFile=${output}/results.json`,
    ].join(' ');
  },
};
