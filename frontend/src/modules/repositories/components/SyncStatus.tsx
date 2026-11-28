import { describeError } from '@/shared/api/http';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { Loader2, RefreshCw } from 'lucide-react';
import type { Sync } from '../hooks/useSync';
import { isActive } from '../model/sync';

export function SyncButton({ sync }: { sync: Sync }) {
  const { latest, start } = sync;
  const error = start.error ? describeError(start.error) : null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={latest.isPending || start.isPending || isActive(latest.data)}
          onClick={() => start.mutate()}
          aria-label="Sync with the latest commit"
          className={error ? 'text-destructive' : 'text-muted-foreground'}
        >
          <RefreshCw />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{error ?? 'Sync with the latest commit'}</TooltipContent>
    </Tooltip>
  );
}

const TONES = {
  idle: 'text-muted-foreground',
  queued: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  syncing: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400',
  synced: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
};

export function CommitShaSkeleton() {
  return <Skeleton className="h-4 w-14" />;
}

export function SyncStatusSkeleton() {
  return <Skeleton className="h-5 w-32 rounded-4xl" />;
}

export function CommitSha({ sync }: { sync: Sync }) {
  if (sync.latest.isPending) return <CommitShaSkeleton />;
  if (!sync.synced?.result) return null;
  const { commitSha } = sync.synced.result;
  return (
    <code className="font-mono text-xs text-muted-foreground" title={commitSha}>
      {commitSha.slice(0, 7)}
    </code>
  );
}

export function SyncStatus({ sync }: { sync: Sync }) {
  const { latest } = sync;
  if (latest.isPending) return <SyncStatusSkeleton />;
  if (latest.isError) {
    return (
      <Badge variant="outline" className={TONES.idle}>
        Status unavailable
      </Badge>
    );
  }
  const state = latest.data;
  if (state === null) {
    return (
      <Badge variant="outline" className={TONES.idle}>
        Not synced
      </Badge>
    );
  }

  if (state.status === 'completed' && state.result && state.finishedAt) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className={TONES.synced}>
            Synced {formatDateTime(state.finishedAt)}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>{state.result.fileCount} files</TooltipContent>
      </Tooltip>
    );
  }

  if (state.status === 'failed') {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="destructive">Sync failed</Badge>
        </TooltipTrigger>
        <TooltipContent>{state.failure?.message ?? 'Unknown error'}</TooltipContent>
      </Tooltip>
    );
  }

  const queued = state.status === 'queued';
  return (
    <Badge variant="outline" className={queued ? TONES.queued : TONES.syncing}>
      <Loader2 className="animate-spin" />
      {queued ? 'Queued' : 'Syncing'}
    </Badge>
  );
}
