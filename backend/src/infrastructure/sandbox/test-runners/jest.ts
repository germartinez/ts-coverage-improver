import { JEST_CONFIG_FILES } from '../../../domain/improvement/setup-files.js';
import { COVERAGE_PATTERNS, type TestRunnerProfile } from './test-runner.js';

export const jest: TestRunnerProfile = {
  id: 'jest',
  command: 'jest',
  label: 'Jest',
  configFiles: JEST_CONFIG_FILES,
  coverageProvider: () => null,
  missingDependency: () => null,
  testCommand(target, output) {
    const config = target.configPath ? [`--config ${target.configPath}`] : [];
    return [
      'jest --ci --watchAll=false --coverage',
      ...config,
      '--json',
      `--outputFile=${output}/results.json`,
      `'--collectCoverageFrom=${COVERAGE_PATTERNS}'`,
      "'--collectCoverageFrom=!**/node_modules/**'",
      "'--collectCoverageFrom=!**/*.d.{ts,mts,cts}'",
      '--coverageReporters=json-summary',
      '--coverageReporters=json',
      `--coverageDirectory=${output}/coverage`,
    ].join(' ');
  },
};
