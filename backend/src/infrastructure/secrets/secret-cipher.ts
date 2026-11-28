import { Logger } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const VERSION = 'v2';

function subkey(masterKey: Buffer, purpose: string): Buffer {
  const info = `ts-coverage-improver/${purpose}`;
  return Buffer.from(hkdfSync('sha256', masterKey, Buffer.alloc(0), info, KEY_BYTES));
}

export class SecretCipher {
  private readonly encryptionKey: Buffer;
  private readonly fingerprintKey: Buffer;

  constructor(masterKey: Buffer) {
    if (masterKey.length !== KEY_BYTES) {
      throw new Error(`The secrets key must be ${KEY_BYTES} bytes`);
    }
    this.encryptionKey = subkey(masterKey, 'test-variables/aes-256-gcm');
    this.fingerprintKey = subkey(masterKey, 'test-variables/hmac-sha256');
  }

  encrypt(plaintext: string, context: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.encryptionKey, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
      .join(':');
  }

  decrypt(sealed: string, context: string): string {
    const [version, iv, tag, ciphertext] = sealed.split(':');
    if (version === 'v1') {
      throw new Error('This value was encrypted by an older version; set the variable again');
    }
    if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
      throw new Error('Unreadable encrypted value');
    }
    const decipher = createDecipheriv(ALGORITHM, this.encryptionKey, Buffer.from(iv, 'base64'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  fingerprint(entries: Readonly<Record<string, string>>): string {
    const sorted = Object.keys(entries)
      .sort()
      .map((name) => [name, entries[name]]);
    return createHmac('sha256', this.fingerprintKey).update(JSON.stringify(sorted)).digest('hex');
  }
}

const logger = new Logger(SecretCipher.name);

export function loadSecretKey(configured: string | undefined, keyFile: string): Buffer {
  if (configured) return Buffer.from(configured, 'base64');
  try {
    return readKeyFile(keyFile);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  const key = randomBytes(KEY_BYTES);
  try {
    fs.writeFileSync(keyFile, key, { mode: 0o600, flag: 'wx' });
    return key;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return readKeyFile(keyFile);
    }
    throw error;
  }
}

function readKeyFile(keyFile: string): Buffer {
  const fd = fs.openSync(keyFile, 'r');
  try {
    const mode = fs.fstatSync(fd).mode & 0o777;
    if (process.platform !== 'win32' && (mode & 0o077) !== 0) {
      logger.warn('The secrets key file is accessible to other users; run chmod 600 on it', {
        keyFile,
        mode: mode.toString(8),
      });
    }
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
