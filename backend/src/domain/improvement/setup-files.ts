export const JEST_CONFIG_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'] as const;
export const JEST_CONFIG_FILES: readonly string[] = JEST_CONFIG_EXTENSIONS.map(
  (extension) => `jest.config.${extension}`,
);
export const SETUP_CONFIG_FILE = new RegExp(
  `^jest\\.config\\.(?:${JEST_CONFIG_EXTENSIONS.join('|')})$`,
);
export const MANIFEST_FILE = 'package.json';
