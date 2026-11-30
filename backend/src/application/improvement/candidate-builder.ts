import {
  Candidate,
  CandidateFile,
  type CandidateLimits,
} from '../../domain/improvement/candidate.js';
import {
  CandidateRejectedError,
  NoTestsGeneratedError,
} from '../../domain/improvement/improvement.errors.js';
import { MANIFEST_FILE } from '../../domain/improvement/setup-change.js';
import type { Workspaces } from '../workspace/workspaces.js';
import type { TestGenerationResult } from './test-generator.js';

export class CandidateBuilder {
  constructor(
    private readonly workspaces: Workspaces,
    private readonly limits: CandidateLimits,
  ) {}

  async build(snapshotId: string, generated: TestGenerationResult): Promise<Candidate> {
    if (generated.files.length === 0) throw new NoTestsGeneratedError();
    if (generated.discardedChanges > 0) {
      throw new CandidateRejectedError(
        `the AI changed, created or deleted ${generated.discardedChanges} files that are not test files; only test files may change`,
      );
    }
    const files: CandidateFile[] = [];
    for (const file of generated.files) {
      if (!(await this.workspaces.hasFile(snapshotId, file.path))) {
        const created = CandidateFile.created(file.path, file.content);
        if (created.kind === 'config' && !(await this.hasManifestBeside(snapshotId, file.path))) {
          throw new CandidateRejectedError(
            `${file.path} must be placed next to an existing package.json`,
          );
        }
        files.push(created);
        continue;
      }
      const original = await this.workspaces.readText(snapshotId, file.path, this.limits.maxBytes);
      if (original === undefined) {
        throw new CandidateRejectedError(`the original ${file.path} could not be read as text`);
      }
      files.push(CandidateFile.modified(file.path, file.content, original));
    }
    return Candidate.of(files, this.limits);
  }

  private hasManifestBeside(snapshotId: string, path: string): Promise<boolean> {
    const folder = path.split('/').slice(0, -1);
    return this.workspaces.hasFile(snapshotId, [...folder, MANIFEST_FILE].join('/'));
  }
}
