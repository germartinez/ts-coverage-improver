import type {
  TestGenerationResult,
  TestGenerator,
} from '../../application/improvement/test-generator.js';
import { TestGenerationUnavailableError } from '../../domain/improvement/improvement.errors.js';

export class UnavailableTestGenerator implements TestGenerator {
  generate(): Promise<TestGenerationResult> {
    return Promise.reject(new TestGenerationUnavailableError());
  }
}
