// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const layer = (name) => ({
  group: [`**/${name}`, `**/${name}/**`],
  message: `Layer rule: must not import from ${name}/.`,
});

const FRAMEWORKS_AND_IO = [
  {
    group: ['@nestjs/*'],
    message: 'Layer rule: keep this layer framework-independent (no NestJS).',
  },
  {
    group: ['drizzle-orm', 'drizzle-orm/*', 'better-sqlite3'],
    message: 'Layer rule: persistence belongs in infrastructure/.',
  },
  {
    group: ['@octokit/*', 'express'],
    message: 'Layer rule: external SDKs belong in infrastructure/.',
  },
];

const HTTP_API_TYPES = {
  group: ['@ts-coverage-improver/api-types'],
  message: 'Layer rule: HTTP response types belong in presentation/.',
};

const NODE_IO_MODULES = [
  'fs',
  'fs/promises',
  'child_process',
  'net',
  'http',
  'https',
  'os',
  'worker_threads',
  'crypto',
  'dns',
  'dgram',
  'tls',
  'stream',
  'stream/promises',
  'zlib',
  'path',
  'readline',
  'timers',
  'timers/promises',
  'process',
].flatMap((m) =>
  [m, `node:${m}`].map((name) => ({
    name,
    message: 'Layer rule: I/O belongs in infrastructure/.',
  })),
);

const IO_GLOBALS = ['crypto', 'process', 'fetch'].map((name) => ({
  name,
  message: 'Layer rule: randomness, environment and network belong in infrastructure/.',
}));

const restrict = (patterns, paths = [], globals = []) => ({
  'no-restricted-imports': ['error', { patterns, paths }],
  ...(globals.length > 0 && { 'no-restricted-globals': ['error', ...globals] }),
});

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'drizzle/**', 'data/**', 'eslint.config.mjs'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: restrict(
      [
        layer('application'),
        layer('infrastructure'),
        layer('presentation'),
        layer('bootstrap'),
        ...FRAMEWORKS_AND_IO,
        HTTP_API_TYPES,
      ],
      NODE_IO_MODULES,
      IO_GLOBALS,
    ),
  },
  {
    files: ['src/application/**/*.ts'],
    rules: restrict(
      [
        layer('infrastructure'),
        layer('presentation'),
        layer('bootstrap'),
        ...FRAMEWORKS_AND_IO,
        HTTP_API_TYPES,
      ],
      NODE_IO_MODULES,
      IO_GLOBALS,
    ),
  },
  {
    files: ['src/presentation/**/*.ts'],
    rules: restrict([
      layer('infrastructure'),
      layer('bootstrap'),
      ...FRAMEWORKS_AND_IO.filter((p) => !p.group.includes('@nestjs/*')),
    ]),
  },
  {
    files: ['src/infrastructure/**/*.ts'],
    rules: restrict([layer('presentation'), layer('bootstrap'), HTTP_API_TYPES]),
  },
  {
    files: ['**/*.spec.ts', 'test/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-globals': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    files: ['**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: { process: 'readonly' },
    },
  },
  prettier,
);
