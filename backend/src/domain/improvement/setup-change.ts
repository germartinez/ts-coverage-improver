export const JEST_CONFIG_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'] as const;
export const JEST_CONFIG_FILES: readonly string[] = JEST_CONFIG_EXTENSIONS.map(
  (extension) => `jest.config.${extension}`,
);
export const SETUP_CONFIG_FILE = new RegExp(
  `^jest\\.config\\.(?:${JEST_CONFIG_EXTENSIONS.join('|')})$`,
);
export const MANIFEST_FILE = 'package.json';

export const TEST_DEPENDENCIES: ReadonlySet<string> = new Set([
  'jest',
  'ts-jest',
  '@types/jest',
  '@jest/globals',
  '@swc/jest',
  'babel-jest',
  'jest-environment-jsdom',
  'jsdom',
  '@testing-library/dom',
  '@testing-library/react',
  '@testing-library/jest-dom',
  '@testing-library/user-event',
  '@types/node',
  'typescript',
  'ts-node',
]);

const VERSION_RANGE = /^[\^~]?\d{1,6}(?:\.\d{1,6}){0,2}(?:-[0-9A-Za-z.-]{1,40})?$/;
const NPM_PLACEHOLDER = /^echo "Error: no test specified" && exit 1$/;
const EDITABLE = new Set(['devDependencies', 'scripts']);

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export function manifestChangeProblem(original: string, modified: string): string | null {
  const before = parseObject(original);
  const after = parseObject(modified);
  if (!before || !after) return 'package.json must stay a JSON object';
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (EDITABLE.has(key)) continue;
    if (!sameJson(before[key], after[key])) {
      return `only devDependencies and the test script of package.json may change, not "${key}"`;
    }
  }
  return (
    dependenciesProblem(before.devDependencies, after.devDependencies) ??
    scriptsProblem(before.scripts, after.scripts)
  );
}

function dependenciesProblem(before: Json | undefined, after: Json | undefined): string | null {
  const was = objectOrEmpty(before);
  const now = objectOrEmpty(after);
  if (was === null || now === null) return 'devDependencies must stay an object';
  for (const [name, version] of Object.entries(was)) {
    if (!sameJson(now[name], version)) {
      return `existing devDependencies cannot be changed or removed ("${name}")`;
    }
  }
  for (const [name, version] of Object.entries(now)) {
    if (name in was) continue;
    if (!TEST_DEPENDENCIES.has(name)) {
      return `"${name}" is not a test tool that can be added to devDependencies`;
    }
    if (typeof version !== 'string' || !VERSION_RANGE.test(version)) {
      return `"${name}" must use a plain version range such as ^4.0.0`;
    }
  }
  return null;
}

function scriptsProblem(before: Json | undefined, after: Json | undefined): string | null {
  const was = objectOrEmpty(before);
  const now = objectOrEmpty(after);
  if (was === null || now === null) return 'scripts must stay an object';
  for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (sameJson(was[name], now[name])) continue;
    const replaceable =
      was[name] === undefined || (typeof was[name] === 'string' && NPM_PLACEHOLDER.test(was[name]));
    if (name !== 'test' || !replaceable || typeof now[name] !== 'string') {
      return "only a missing test script, or npm's placeholder, may be set";
    }
    if (!/^jest(?:\s+[\w=./-]+)*$/.test(now[name])) {
      return 'the test script may only run jest';
    }
  }
  return null;
}

function parseObject(text: string): JsonObject | null {
  try {
    const parsed = JSON.parse(text) as Json;
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function objectOrEmpty(value: Json | undefined): JsonObject | null {
  if (value === undefined) return {};
  return isObject(value) ? value : null;
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => key in b && sameJson(a[key], b[key]))
    );
  }
  return false;
}
