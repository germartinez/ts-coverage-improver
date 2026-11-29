import type { Job } from '../api/api';

export const isActive = (job: Job | null | undefined): boolean =>
  job?.status === 'queued' || job?.status === 'running';
