import { candidateFileKind } from '../../domain/improvement/candidate.js';
import type { RepairableRejectionError } from '../../domain/improvement/improvement.errors.js';
import type { TestRun } from '../coverage/coverage-runner.js';
import { redact } from '../shared/redact.js';
import type { RepairFeedback, TestGenerationResult } from './test-generator.js';

export function repairFeedback(
  error: RepairableRejectionError,
  targetPath: string,
  generated: TestGenerationResult,
  run: TestRun | null,
  secrets: readonly string[],
): RepairFeedback {
  const target = run?.files.find((file) => file.path === targetPath)?.metrics.lines;
  const results = new Map(run?.testFiles.map((file) => [file.path, file]));
  return {
    problem: redact(error.message, secrets),
    targetLines: target ? { covered: target.covered, total: target.total } : null,
    files: run
      ? generated.files
          .filter(({ path }) => candidateFileKind(path) === 'test')
          .map(({ path }) => {
            const result = results.get(path);
            return {
              path,
              ran: !!result && result.tests > 0 && !result.suiteFailed,
              tests: result?.tests ?? 0,
              failed: result?.failed ?? 0,
              failures: (result?.failures ?? []).map((failure) => redact(failure, secrets)),
            };
          })
      : [],
  };
}
