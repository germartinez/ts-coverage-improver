import { describeError } from '@/shared/api/http';
import { formatDateTime } from '@/shared/lib/format';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { Loader2, RefreshCw } from 'lucide-react';
import type { Sync } from '../hooks/useSync';
import { isActive } from '../model/job';
import { STATUS_TONES as TONES } from '../model/tones';

export function SyncButton({ sync, running = false }: { sync: Sync; running?: boolean }) {
  const { latest, start } = sync;
  const error = start.error ? describeError(start.error) : null;
  const busy = running || start.isPending || isActive(latest.data);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={latest.isPending || busy}
          onClick={() => start.mutate()}
          className={error ? 'text-destructive' : undefined}
        >
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Sync
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-sm">
        {error ?? 'Sync with the latest commit and measure its coverage'}
      </TooltipContent>
    </Tooltip>
  );
}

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
          <Badge variant="outline" className={TONES.done}>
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
          <Badge variant="destructive" className="relative cursor-help">
            Sync failed
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          {state.failure?.message ?? 'Unknown error'}
        </TooltipContent>
      </Tooltip>
    );
  }

  const queued = state.status === 'queued';
  return (
    <Badge variant="outline" className={queued ? TONES.queued : TONES.running}>
      <Loader2 className="animate-spin" />
      {queued ? 'Queued' : 'Syncing'}
    </Badge>
  );
}
