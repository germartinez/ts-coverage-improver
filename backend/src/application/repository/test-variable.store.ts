import type { TestVariable, TestVariableName } from '../../domain/repository/test-variable.js';

export const TEST_VARIABLE_STORE = Symbol('TestVariableStore');

export interface TestVariableSummary {
  readonly name: string;
  readonly updatedAt: Date;
}

export interface TestEnvironment {
  readonly values: Readonly<Record<string, string>>;
  readonly fingerprint: string;
}

export interface TestVariableStore {
  set(repositoryId: string, variable: TestVariable, now: Date): Promise<void>;

  remove(repositoryId: string, name: TestVariableName): Promise<boolean>;

  list(repositoryId: string): Promise<TestVariableSummary[]>;

  environment(repositoryId: string): Promise<TestEnvironment>;
}
