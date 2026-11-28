import { and, asc, eq } from 'drizzle-orm';
import type {
  TestEnvironment,
  TestVariableStore,
  TestVariableSummary,
} from '../../../application/repository/test-variable.store.js';
import type { TestVariable, TestVariableName } from '../../../domain/repository/test-variable.js';
import type { SecretCipher } from '../../secrets/secret-cipher.js';
import type { SqliteHandle } from './database.js';
import { testVariables } from './schema.js';

const run = <T>(work: () => T): Promise<T> => new Promise<T>((resolve) => resolve(work()));

const context = (repositoryId: string, name: string) => `test-variable:${repositoryId}:${name}`;

export class SqliteTestVariableStore implements TestVariableStore {
  constructor(
    private readonly sqlite: SqliteHandle,
    private readonly cipher: SecretCipher,
  ) {}

  set(repositoryId: string, variable: TestVariable, now: Date): Promise<void> {
    return run(() => {
      const name = variable.name.value;
      const encryptedValue = this.cipher.encrypt(variable.value, context(repositoryId, name));
      this.sqlite.db
        .insert(testVariables)
        .values({ repositoryId, name, encryptedValue, updatedAt: now })
        .onConflictDoUpdate({
          target: [testVariables.repositoryId, testVariables.name],
          set: { encryptedValue, updatedAt: now },
        })
        .run();
    });
  }

  remove(repositoryId: string, name: TestVariableName): Promise<boolean> {
    return run(
      () =>
        this.sqlite.db
          .delete(testVariables)
          .where(
            and(eq(testVariables.repositoryId, repositoryId), eq(testVariables.name, name.value)),
          )
          .run().changes > 0,
    );
  }

  list(repositoryId: string): Promise<TestVariableSummary[]> {
    return run(() =>
      this.sqlite.db
        .select({ name: testVariables.name, updatedAt: testVariables.updatedAt })
        .from(testVariables)
        .where(eq(testVariables.repositoryId, repositoryId))
        .orderBy(asc(testVariables.name))
        .all(),
    );
  }

  environment(repositoryId: string): Promise<TestEnvironment> {
    return run(() => {
      const rows = this.sqlite.db
        .select()
        .from(testVariables)
        .where(eq(testVariables.repositoryId, repositoryId))
        .all();
      const values: Record<string, string> = {};
      for (const row of rows) {
        values[row.name] = this.cipher.decrypt(row.encryptedValue, context(repositoryId, row.name));
      }
      return { values, fingerprint: this.cipher.fingerprint(values) };
    });
  }
}
