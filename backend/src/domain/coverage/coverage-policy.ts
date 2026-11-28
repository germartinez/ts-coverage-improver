import { isCoverable } from './coverable.js';
import type { FileCoverage, Percentage } from './coverage.js';

export const DEFAULT_COVERAGE_THRESHOLD = 80;

export class CoveragePolicy {
  constructor(readonly threshold: Percentage) {}

  needsImprovement(file: FileCoverage): boolean {
    return file.metrics.lines.isBelow(this.threshold);
  }

  untestedNeedsImprovement(): boolean {
    return this.threshold.hundredths > 0;
  }

  coverableFiles(measured: readonly FileCoverage[]): FileCoverage[] {
    return measured.filter((file) => isCoverable(file.path));
  }
}
