import { Logger } from '@nestjs/common';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadSecretKey, SecretCipher } from './secret-cipher.js';

describe('SecretCipher', () => {
  const masterKey = randomBytes(32);
  const cipher = new SecretCipher(masterKey);

  it('round-trips a value and never stores it in plain text', () => {
    const sealed = cipher.encrypt('0xsecret', 'ctx');

    expect(sealed).not.toContain('0xsecret');
    expect(sealed.startsWith('v2:')).toBe(true);
    expect(cipher.decrypt(sealed, 'ctx')).toBe('0xsecret');
    expect(cipher.encrypt('0xsecret', 'ctx')).not.toBe(sealed);
  });

  it('refuses a value moved to another context or tampered with', () => {
    const sealed = cipher.encrypt('0xsecret', 'repo-a:KEY');
    const tampered = `${sealed.slice(0, -2)}AA`;

    expect(() => cipher.decrypt(sealed, 'repo-b:KEY')).toThrow();
    expect(() => cipher.decrypt(tampered, 'repo-a:KEY')).toThrow();
    expect(() => new SecretCipher(randomBytes(32)).decrypt(sealed, 'repo-a:KEY')).toThrow();
  });

  it('fingerprints variables regardless of order, keyed so values cannot be guessed offline', () => {
    const other = new SecretCipher(randomBytes(32));

    expect(cipher.fingerprint({ A: '1', B: '2' })).toBe(cipher.fingerprint({ B: '2', A: '1' }));
    expect(cipher.fingerprint({ A: '1' })).not.toBe(cipher.fingerprint({ A: '2' }));
    expect(other.fingerprint({ A: '1' })).not.toBe(cipher.fingerprint({ A: '1' }));
  });

  it('never keys the fingerprint with the master key itself', () => {
    const withMasterKey = createHmac('sha256', masterKey)
      .update(JSON.stringify([['A', '1']]))
      .digest('hex');

    expect(cipher.fingerprint({ A: '1' })).not.toBe(withMasterKey);
  });

  it('refuses a v1 value sealed with the master key itself, asking for it to be set again', () => {
    const iv = randomBytes(12);
    const legacy = createCipheriv('aes-256-gcm', masterKey, iv);
    legacy.setAAD(Buffer.from('ctx', 'utf8'));
    const ciphertext = Buffer.concat([legacy.update('0xsecret', 'utf8'), legacy.final()]);
    const sealed = ['v1', iv, legacy.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
      .join(':');

    expect(() => cipher.decrypt(sealed, 'ctx')).toThrow('set the variable again');
  });
});

describe('loadSecretKey', () => {
  let dir: string;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-key-'));
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('creates an owner-only key file once and reuses it without a warning', () => {
    const file = path.join(dir, 'secrets.key');
    const first = loadSecretKey(undefined, file);

    expect(first).toHaveLength(32);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(loadSecretKey(undefined, file).equals(first)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === 'win32')(
    'warns, without the key, when other users can read the key file',
    () => {
      const file = path.join(dir, 'secrets.key');
      const key = randomBytes(32);
      fs.writeFileSync(file, key, { mode: 0o600 });
      fs.chmodSync(file, 0o644);

      expect(loadSecretKey(undefined, file).equals(key)).toBe(true);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('chmod 600'), {
        keyFile: file,
        mode: '644',
      });
    },
  );

  it('prefers the configured key', () => {
    const key = randomBytes(32);

    expect(loadSecretKey(key.toString('base64'), '/nonexistent/key').equals(key)).toBe(true);
  });
});
