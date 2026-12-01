import { CommitSha } from './commit-sha.js';
import { InvalidCommitShaError } from './repository.errors.js';

const SHA = 'a'.repeat(40);

describe('CommitSha', () => {
  it('accepts a 40-character lowercase hex SHA', () => {
    expect(CommitSha.isValid(SHA)).toBe(true);
    expect(CommitSha.parse(SHA).value).toBe(SHA);
  });

  it.each(['', 'a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), 'g'.repeat(40)])(
    'rejects %j',
    (value) => {
      expect(CommitSha.isValid(value)).toBe(false);
      expect(() => CommitSha.parse(value)).toThrow(InvalidCommitShaError);
    },
  );
});
