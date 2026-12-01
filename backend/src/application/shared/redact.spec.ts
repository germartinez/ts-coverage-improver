import { CoverageNotProducedError } from '../../domain/coverage/coverage.errors.js';
import { REDACTED, redact, redactError } from './redact.js';

describe('redact', () => {
  it('masks every occurrence of every value', () => {
    expect(redact('key=0xabcdef, again 0xabcdef, token s3cret', ['0xabcdef', 's3cret'])).toBe(
      `key=${REDACTED}, again ${REDACTED}, token ${REDACTED}`,
    );
  });

  it('masks the longer value first when one contains another', () => {
    expect(redact('abcdefgh', ['abcd', 'abcdefgh'])).toBe(REDACTED);
  });

  it('leaves values shorter than 4 characters, such as flags', () => {
    expect(redact('exit code 1, USE_MOCKS=true', ['1', 'true'])).toBe(
      `exit code 1, USE_MOCKS=${REDACTED}`,
    );
  });
});

describe('redactError', () => {
  it('masks the message and the stack of an error, keeping its class and code', () => {
    const error = new CoverageNotProducedError(
      'no tests ran (Cannot convert 0xsecret to a BigInt)',
    );

    redactError(error, ['0xsecret']);

    expect(error).toBeInstanceOf(CoverageNotProducedError);
    expect(error.code).toBe('COVERAGE_NOT_PRODUCED');
    expect(error.message).not.toContain('0xsecret');
    expect(error.stack).not.toContain('0xsecret');
  });
});
