import { randomBytes } from 'node:crypto';
import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { TestVariable, TestVariableName } from '../../../domain/repository/test-variable.js';
import { SecretCipher } from '../../secrets/secret-cipher.js';
import { openSqlite, runMigrations, type SqliteHandle } from './database.js';
import { SqliteRepositoryStore } from './sqlite-repository.store.js';
import { SqliteTestVariableStore } from './sqlite-test-variable.store.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));
const variable = (name: string, value: string) =>
  TestVariable.of(TestVariableName.parse(name), value);

describe('SqliteTestVariableStore', () => {
  let sqlite: SqliteHandle;
  let store: SqliteTestVariableStore;
  let repositories: SqliteRepositoryStore;
  let repository: Repository;

  beforeEach(async () => {
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    store = new SqliteTestVariableStore(sqlite, new SecretCipher(randomBytes(32)));
    repositories = new SqliteRepositoryStore(sqlite);
    repository = Repository.register(crypto.randomUUID(), RepositoryName.parse('owner/a'), at(0));
    await repositories.add(repository);
  });

  afterEach(() => sqlite.close());

  it('stores values encrypted and lists only names', async () => {
    await store.set(repository.id, variable('B_KEY', 'secret-b'), at(1));
    await store.set(repository.id, variable('A_KEY', 'secret-a'), at(2));

    const raw = JSON.stringify(sqlite.connection.prepare('select * from test_variables').all());
    expect(raw).not.toContain('secret-a');
    expect(raw).not.toContain('secret-b');
    expect(await store.list(repository.id)).toEqual([
      { name: 'A_KEY', updatedAt: at(2) },
      { name: 'B_KEY', updatedAt: at(1) },
    ]);
  });

  it('replaces a value and changes the fingerprint with it', async () => {
    await store.set(repository.id, variable('KEY', 'one'), at(1));
    const before = await store.environment(repository.id);
    await store.set(repository.id, variable('KEY', 'two'), at(2));
    const after = await store.environment(repository.id);

    expect(before.values).toEqual({ KEY: 'one' });
    expect(after.values).toEqual({ KEY: 'two' });
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it('removes a variable, and all of them with the repository', async () => {
    await store.set(repository.id, variable('KEY', 'one'), at(1));

    expect(await store.remove(repository.id, TestVariableName.parse('KEY'))).toBe(true);
    expect(await store.remove(repository.id, TestVariableName.parse('KEY'))).toBe(false);

    await store.set(repository.id, variable('KEY', 'one'), at(2));
    await repositories.remove(repository.id);
    expect(sqlite.connection.prepare('select count(*) as n from test_variables').get()).toEqual({
      n: 0,
    });
  });
});
