import { isCoverable } from '../coverage/coverable.js';
import { InvalidImprovementTargetError } from './improvement.errors.js';

const MAX_LENGTH = 1024;
const UNSAFE = /[\\\0\r\n]/;

export class ImprovementTarget {
  private constructor(readonly path: string) {}

  static parse(input: string): ImprovementTarget {
    const segments = input.split('/');
    if (
      input.length === 0 ||
      input.length > MAX_LENGTH ||
      input.startsWith('/') ||
      UNSAFE.test(input) ||
      segments.some((segment) => segment === '' || segment === '.' || segment === '..')
    ) {
      throw new InvalidImprovementTargetError('expected a relative path inside the repository');
    }
    if (!isCoverable(input)) {
      throw new InvalidImprovementTargetError(
        'only TypeScript source files that are not tests or declarations can be improved',
      );
    }
    return new ImprovementTarget(input);
  }
}
