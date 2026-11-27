import { InvalidCommitShaError } from './repository.errors.js';

const SHA = /^[0-9a-f]{40}$/;

export class CommitSha {
  private constructor(readonly value: string) {}

  static isValid(value: string): boolean {
    return SHA.test(value);
  }

  static parse(value: string): CommitSha {
    if (!SHA.test(value)) throw new InvalidCommitShaError(value);
    return new CommitSha(value);
  }

  equals(other: CommitSha): boolean {
    return this.value === other.value;
  }
}
