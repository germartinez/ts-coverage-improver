import { InvalidTestVariableError } from './test-variable.errors.js';

export const MAX_TEST_VARIABLES = 50;
const MAX_NAME_LENGTH = 128;
const MAX_VALUE_LENGTH = 8192;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_NAMES = new Set([
  'PATH',
  'HOME',
  'CI',
  'NPM_CONFIG_CACHE',
  'COREPACK_HOME',
  'COREPACK_ENABLE_DOWNLOAD_PROMPT',
]);
const LINE_BREAK_OR_NUL = /[\r\n\0]/;

export class TestVariableName {
  private constructor(readonly value: string) {}

  static parse(input: string): TestVariableName {
    if (input.length > MAX_NAME_LENGTH || !NAME.test(input)) {
      throw new InvalidTestVariableError(
        'the name must be letters, digits and underscores, not starting with a digit',
      );
    }
    if (RESERVED_NAMES.has(input.toUpperCase())) {
      throw new InvalidTestVariableError(`${input} is set by the sandbox itself`);
    }
    return new TestVariableName(input);
  }
}

export class TestVariable {
  private constructor(
    readonly name: TestVariableName,
    readonly value: string,
  ) {}

  static of(name: TestVariableName, value: string): TestVariable {
    if (value.length === 0 || value.length > MAX_VALUE_LENGTH) {
      throw new InvalidTestVariableError(`the value must be 1 to ${MAX_VALUE_LENGTH} characters`);
    }
    if (LINE_BREAK_OR_NUL.test(value)) {
      throw new InvalidTestVariableError('the value cannot contain line breaks');
    }
    return new TestVariable(name, value);
  }
}
