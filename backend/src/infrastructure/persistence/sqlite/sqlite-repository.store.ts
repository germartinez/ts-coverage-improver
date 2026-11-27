import { and, asc, count, eq, sql } from 'drizzle-orm';
import type {
  Page,
  PageRequest,
  RepositoryStore,
} from '../../../application/repository/repository.store.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryAlreadyRegisteredError } from '../../../domain/repository/repository.errors.js';
import type { SqliteHandle } from './database.js';
import { repositories } from './schema.js';
import { isUniqueViolation } from './sqlite-errors.js';

const run = <T>(work: () => T): Promise<T> => new Promise<T>((resolve) => resolve(work()));

export class SqliteRepositoryStore implements RepositoryStore {
  constructor(private readonly sqlite: SqliteHandle) {}

  add(repository: Repository): Promise<void> {
    return run(() => {
      try {
        this.sqlite.db
          .insert(repositories)
          .values({
            id: repository.id,
            owner: repository.name.owner,
            name: repository.name.repo,
            createdAt: repository.createdAt,
          })
          .run();
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        const existing = this.findIdByName(repository.name);
        if (existing === undefined) throw error;
        throw new RepositoryAlreadyRegisteredError(repository.name.fullName, existing);
      }
    });
  }

  findById(id: string): Promise<Repository | undefined> {
    return run(() => {
      const row = this.sqlite.db.select().from(repositories).where(eq(repositories.id, id)).get();
      return row && toRepository(row);
    });
  }

  list({ limit, offset }: PageRequest): Promise<Page<Repository>> {
    const read = this.sqlite.connection.transaction((): Page<Repository> => {
      const rows = this.sqlite.db
        .select()
        .from(repositories)
        .orderBy(asc(repositories.createdAt), asc(repositories.id))
        .limit(limit)
        .offset(offset)
        .all();
      const total = this.sqlite.db.select({ n: count() }).from(repositories).get()?.n ?? 0;
      return { items: rows.map(toRepository), total };
    });
    return run(() => read());
  }

  remove(id: string): Promise<boolean> {
    return run(
      () => this.sqlite.db.delete(repositories).where(eq(repositories.id, id)).run().changes > 0,
    );
  }

  private findIdByName(name: RepositoryName): string | undefined {
    return this.sqlite.db
      .select({ id: repositories.id })
      .from(repositories)
      .where(
        and(
          eq(sql`lower(${repositories.owner})`, name.owner.toLowerCase()),
          eq(sql`lower(${repositories.name})`, name.repo.toLowerCase()),
        ),
      )
      .get()?.id;
  }
}

function toRepository(row: typeof repositories.$inferSelect): Repository {
  return Repository.restore({
    id: row.id,
    name: RepositoryName.parse(`${row.owner}/${row.name}`),
    createdAt: row.createdAt,
  });
}
