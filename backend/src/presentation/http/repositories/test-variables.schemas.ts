import { z } from 'zod';
import type {
  TestVariableListResponse,
  TestVariableResponse,
} from '@ts-coverage-improver/api-types';
import type { TestVariableSummary } from '../../../application/repository/test-variable.store.js';

export const setTestVariableSchema = z.strictObject({ value: z.string() });
export type SetTestVariableBody = z.infer<typeof setTestVariableSchema>;

export const testVariableNameSchema = z.string().min(1).max(128);

export function toTestVariableResponse(summary: TestVariableSummary): TestVariableResponse {
  return { name: summary.name, updatedAt: summary.updatedAt.toISOString() };
}

export function toTestVariableListResponse(
  summaries: readonly TestVariableSummary[],
): TestVariableListResponse {
  return { items: summaries.map(toTestVariableResponse) };
}
