export const JOB_TYPES = ['sync'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_STAGES = ['resolving', 'downloading'] as const;
export type JobStage = (typeof JOB_STAGES)[number];
