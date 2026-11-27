// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/**
 * DDD dependency rule, enforced at lint time:
 *
 *   presentation ──► application ──► domain
 *   infrastructure ──► application, domain        (implements application ports)
 *   bootstrap ──► everything                       (composition root)
 *
 * The domain and application layers must not depend on frameworks, I/O or SDKs.
 */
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

const NODE_IO_MODULES = [
  'fs',
  'fs/promises',
  'child_process',
  'net',
  'http',
  'https',
  'os',
  'worker_threads',
].flatMap((m) =>
  [m, `node:${m}`].map((name) => ({
    name,
    message: 'Layer rule: I/O belongs in infrastructure/.',
  })),
);

const restrict = (patterns, paths = []) => ({
  'no-restricted-imports': ['error', { patterns, paths }],
});

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'drizzle/**', 'eslint.config.mjs'] },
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
      ],
      NODE_IO_MODULES,
    ),
  },
  {
    files: ['src/application/**/*.ts'],
    rules: restrict(
      [layer('infrastructure'), layer('presentation'), layer('bootstrap'), ...FRAMEWORKS_AND_IO],
      NODE_IO_MODULES,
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
    rules: restrict([layer('presentation'), layer('bootstrap')]),
  },
  {
    // Tests may use any layer to wire fixtures.
    files: ['**/*.spec.ts', 'test/**/*.ts'],
    rules: {
      'no-restricted-imports': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    // Plain Node ESM helper scripts are not part of the TS project.
    files: ['**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: { process: 'readonly' },
    },
  },
  prettier,
);
