import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const ban = (group, message) => ({ group: [group].flat(), message });
const restrict = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

const viaIndex = ban('@/modules/*/*', 'Import a module through its index.ts.');
const leaves = [
  ban('@/pages/*', 'Pages are leaves: share a section through a module.'),
  ban('@/app/*', 'Only main.tsx imports app/.'),
];
const sharedFolders = {
  lib: [],
  api: ['lib'],
  ui: ['lib'],
  'ui-kit': ['ui', 'lib', 'api'],
  layout: ['ui-kit', 'ui', 'lib'],
};

export default [
  { ignores: ['dist', 'src/shared/ui'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['warn', { fixStyle: 'inline-type-imports' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      ...restrict(viaIndex, ...leaves),
    },
  },
  { files: ['*.config.{js,mjs,ts}'], languageOptions: { globals: globals.node } },
  { files: ['src/app/**'], rules: restrict(viaIndex) },
  {
    files: ['src/modules/*/model/**'],
    rules: restrict(
      viaIndex,
      ...leaves,
      ban(
        ['react', 'react-dom', '@/shared/ui/*', '@/shared/ui-kit/*'],
        'model/ holds no React or UI.',
      ),
    ),
  },
  ...Object.entries(sharedFolders).map(([folder, allowed]) => ({
    files: [`src/shared/${folder}/**`],
    rules: restrict(
      ban(['@/modules/*', '@/pages/*', '@/app/*'], 'shared/ imports no app code.'),
      ...Object.keys(sharedFolders)
        .filter((other) => other !== folder && !allowed.includes(other))
        .map((other) => ban(`@/shared/${other}/*`, `shared/${folder} may not import ${other}/.`)),
    ),
  })),
  prettier,
];
