import { randomUUID } from 'node:crypto';
import type { IdGenerator } from '../../application/shared/id-generator.js';

export class RandomIdGenerator implements IdGenerator {
  next(): string {
    return randomUUID();
  }
}
