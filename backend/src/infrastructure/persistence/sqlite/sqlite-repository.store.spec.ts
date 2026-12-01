import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { openSqlite, runMigrations, type SqliteHandle } from './database.js';
import { SqliteRepositoryStore } from './sqlite-repository.store.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

describe('SqliteRepositoryStore.list', () => {
  let sqlite: SqliteHandle;
  let store: SqliteRepositoryStore;

  beforeEach(async () => {
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    store = new SqliteRepositoryStore(sqlite);
    for (const [index, name] of ['owner/c', 'owner/a', 'owner/b'].entries()) {
      await store.add(
        Repository.register(crypto.randomUUID(), RepositoryName.parse(name), at(index)),
      );
    }
  });

  afterEach(() => sqlite.close());

  it('pages in registration order and counts every repository', async () => {
    const first = await store.list({ limit: 2, offset: 0 });
    const second = await store.list({ limit: 2, offset: 2 });

    expect(first.items.map((repository) => repository.name.fullName)).toEqual([
      'owner/c',
      'owner/a',
    ]);
    expect(second.items.map((repository) => repository.name.fullName)).toEqual(['owner/b']);
    expect([first.total, second.total]).toEqual([3, 3]);
  });

  it('returns an empty page past the end', async () => {
    const page = await store.list({ limit: 2, offset: 10 });

    expect(page).toEqual({ items: [], total: 3 });
  });
});
