import { InvalidRepositoryNameError } from './repository.errors.js';

const GITHUB_URL = /^https:\/\/github\.com\//i;
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const REPO = /^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;

export class RepositoryName {
  private constructor(
    readonly owner: string,
    readonly repo: string,
  ) {}

  static parse(input: string): RepositoryName {
    const path = input
      .trim()
      .replace(GITHUB_URL, '')
      .replace(/\/$/, '')
      .replace(/\.git$/i, '');
    const [owner = '', repo = '', ...rest] = path.split('/');
    if (rest.length > 0 || !OWNER.test(owner) || !REPO.test(repo)) {
      throw new InvalidRepositoryNameError();
    }
    return new RepositoryName(owner, repo);
  }

  get fullName(): string {
    return `${this.owner}/${this.repo}`;
  }

  get url(): string {
    return `https://github.com/${this.fullName}`;
  }

  equals(other: RepositoryName): boolean {
    return this.fullName.toLowerCase() === other.fullName.toLowerCase();
  }
}
