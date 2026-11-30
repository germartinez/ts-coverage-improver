import type { IdGenerator } from '../shared/id-generator.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import {
  TestVariableIsCredentialError,
  TooManyTestVariablesError,
} from '../../domain/repository/test-variable.errors.js';
import {
  MAX_TEST_VARIABLES,
  TestVariable,
  TestVariableName,
} from '../../domain/repository/test-variable.js';
import type { JobStore } from '../job/job.store.js';
import { queueScan } from '../job/queue-scan.js';
import type { RepositoryStore } from './repository.store.js';
import type { TestVariableStore, TestVariableSummary } from './test-variable.store.js';

export class SetTestVariableUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly variables: TestVariableStore,
    private readonly jobs: JobStore,
    private readonly forbiddenValues: readonly string[],
    private readonly ids: IdGenerator,
  ) {}

  async execute(repositoryId: string, name: string, value: string): Promise<TestVariableSummary> {
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    const variable = TestVariable.of(TestVariableName.parse(name), value);
    if (this.forbiddenValues.includes(value)) throw new TestVariableIsCredentialError();
    const existing = await this.variables.list(repositoryId);
    const isNew = !existing.some((summary) => summary.name === variable.name.value);
    if (isNew && existing.length >= MAX_TEST_VARIABLES) {
      throw new TooManyTestVariablesError(MAX_TEST_VARIABLES);
    }

    const now = new Date();
    await this.variables.set(repositoryId, variable, now);
    if (await this.jobs.findLatest(repositoryId, 'sync', 'completed')) {
      await queueScan(this.jobs, this.ids, repositoryId);
    }
    return { name: variable.name.value, updatedAt: now };
  }
}
