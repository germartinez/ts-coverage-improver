import { InvalidTestVariableError } from './test-variable.errors.js';
import { TestVariable, TestVariableName } from './test-variable.js';

describe('TestVariableName', () => {
  it.each(['PASSKEY_PRIVATE_KEY', 'api_key', '_X1'])('accepts %s', (name) => {
    expect(TestVariableName.parse(name).value).toBe(name);
  });

  it.each(['', '1ABC', 'A-B', 'A B', 'A=B', 'x'.repeat(129)])('rejects %j', (name) => {
    expect(() => TestVariableName.parse(name)).toThrow(InvalidTestVariableError);
  });

  it.each(['PATH', 'home', 'CI', 'npm_config_cache', 'COREPACK_HOME'])(
    'rejects %s, which the sandbox sets itself',
    (name) => {
      expect(() => TestVariableName.parse(name)).toThrow(/set by the sandbox/);
    },
  );
});

describe('TestVariable', () => {
  const name = TestVariableName.parse('API_KEY');

  it('keeps the value as given', () => {
    expect(TestVariable.of(name, ' a=b "c" ').value).toBe(' a=b "c" ');
  });

  it.each(['', 'line\nbreak', 'carriage\rreturn', 'nul\0', 'x'.repeat(8193)])(
    'rejects the value %j',
    (value) => {
      expect(() => TestVariable.of(name, value)).toThrow(InvalidTestVariableError);
    },
  );
});
