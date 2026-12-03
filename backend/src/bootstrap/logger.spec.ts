import { describe, expect, it } from 'vitest';
import { ConsoleLogger } from '@nestjs/common';
import { enabledLogLevels } from '../infrastructure/config/app-config.js';
import { REDACTED_LOG_KEYS, createAppLogger } from './logger.js';

describe('createAppLogger', () => {
  it('returns a ConsoleLogger', () => {
    const logger = createAppLogger({ logging: { format: 'json', level: 'log' } } as never);
    expect(logger).toBeInstanceOf(ConsoleLogger);
  });

  it('uses json mode without colors for json format', () => {
    const logger = createAppLogger({ logging: { format: 'json', level: 'warn' } } as never);
    const options = (logger as unknown as { options: Record<string, unknown> }).options;
    expect(options.json).toBe(true);
    expect(options.colors).toBe(false);
    expect(options.logLevels).toEqual(enabledLogLevels('warn'));
    expect(options.redact).toEqual([...REDACTED_LOG_KEYS]);
  });

  it('uses colors and no json for other formats', () => {
    const logger = createAppLogger({ logging: { format: 'pretty', level: 'error' } } as never);
    const options = (logger as unknown as { options: Record<string, unknown> }).options;
    expect(options.json).toBe(false);
    expect(options.colors).toBe(true);
  });
});

describe('REDACTED_LOG_KEYS', () => {
  it('includes sensitive keys', () => {
    expect(REDACTED_LOG_KEYS).toContain('authorization');
    expect(REDACTED_LOG_KEYS).toContain('password');
    expect(REDACTED_LOG_KEYS).toContain('ANTHROPIC_API_KEY');
  });
});
