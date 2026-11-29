import { InvalidRepositoryNameError } from '../repository/repository.errors.js';
import { RepositoryName } from '../repository/repository-name.js';
import { InvalidPullRequestError } from './improvement.errors.js';

const PULL_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/;
const BRANCH = /^[\w./-]{1,255}$/;
const MAX_TITLE = 256;

function isRepository(fullName: string): boolean {
  try {
    return RepositoryName.parse(fullName).fullName === fullName;
  } catch (error) {
    if (error instanceof InvalidRepositoryNameError) return false;
    throw error;
  }
}

function isBranch(name: string): boolean {
  return (
    BRANCH.test(name) &&
    !name.startsWith('-') &&
    !name.endsWith('.') &&
    !name.includes('..') &&
    name.split('/').every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'))
  );
}

export class PullRequest {
  private constructor(
    readonly number: number,
    readonly url: string,
    readonly branch: string,
    readonly title: string,
  ) {}

  static of(number: number, url: string, branch: string, title: string): PullRequest {
    if (!Number.isSafeInteger(number) || number < 1) {
      throw new InvalidPullRequestError('its number must be a positive integer');
    }
    const match = PULL_URL.exec(url);
    if (!match?.[1] || !isRepository(match[1]) || Number(match[2]) !== number) {
      throw new InvalidPullRequestError(
        `its URL must be https://github.com/<owner>/<repo>/pull/${number}`,
      );
    }
    if (!isBranch(branch)) throw new InvalidPullRequestError('its branch name is not valid');
    if (title.trim() === '' || title.length > MAX_TITLE) {
      throw new InvalidPullRequestError(`its title must have 1 to ${MAX_TITLE} characters`);
    }
    return new PullRequest(number, url, branch, title);
  }

  equals(other: PullRequest): boolean {
    return this.url === other.url && this.branch === other.branch;
  }
}
