import type { RepositoryName } from './repository-name.js';

export interface RepositoryState {
  readonly id: string;
  readonly name: RepositoryName;
  readonly createdAt: Date;
}

export class Repository {
  private constructor(private readonly state: RepositoryState) {}

  static register(name: RepositoryName, now: Date): Repository {
    return new Repository({ id: crypto.randomUUID(), name, createdAt: now });
  }

  static restore(state: RepositoryState): Repository {
    return new Repository(state);
  }

  get id(): string {
    return this.state.id;
  }

  get name(): RepositoryName {
    return this.state.name;
  }

  get createdAt(): Date {
    return this.state.createdAt;
  }
}
