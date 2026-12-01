import { PACKAGE_MANAGERS } from './index.js';

describe('package manager profiles', () => {
  it('turns off install scripts in each Yarn through its own environment only', () => {
    expect(PACKAGE_MANAGERS.yarn.installEnv).toMatchObject({ YARN_ENABLE_SCRIPTS: 'false' });
    expect(PACKAGE_MANAGERS['yarn-classic'].installEnv).toMatchObject({
      YARN_IGNORE_PATH: '1',
    });
    expect(PACKAGE_MANAGERS.npm.installEnv).toEqual({});
    expect(PACKAGE_MANAGERS.pnpm.installEnv).toEqual({});
  });
});
