import { describeError } from '@/shared/api/http';
import { TableCard } from '@/shared/ui-kit/TableCard';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { FolderGit2, Loader2, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import type { Repository } from '../api/api';
import { useRemoveRepository } from '../hooks/useRemoveRepository';
import { useSync } from '../hooks/useSync';
import {
  CommitSha,
  CommitShaSkeleton,
  SyncButton,
  SyncStatus,
  SyncStatusSkeleton,
} from './SyncStatus';

const NAME_WIDTHS = ['w-64', 'w-40', 'w-56', 'w-48', 'w-52'];

export function RepositoriesTable({ repositories }: { repositories: readonly Repository[] }) {
  return (
    <TableCard>
      <RepositoriesHeader />
      <TableBody>
        {repositories.map((repository) => (
          <RepositoryRow key={repository.id} repository={repository} />
        ))}
      </TableBody>
    </TableCard>
  );
}

export function RepositoriesTableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <TableCard>
      <RepositoriesHeader />
      <TableBody>
        {Array.from({ length: rows }, (_, row) => (
          <TableRow key={row}>
            <TableCell>
              <div className="flex items-center gap-2">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className={`h-4 ${NAME_WIDTHS[row % NAME_WIDTHS.length]}`} />
              </div>
            </TableCell>
            <TableCell className="w-px">
              <CommitShaSkeleton />
            </TableCell>
            <TableCell className="w-px">
              <SyncStatusSkeleton />
            </TableCell>
            <TableCell className="w-px">
              <div className="flex justify-end">
                <Skeleton className="m-2 size-4" />
                <Skeleton className="m-2 size-4" />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </TableCard>
  );
}

function RepositoriesHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Repository</TableHead>
        <TableHead className="w-px">Current commit</TableHead>
        <TableHead className="w-px">Status</TableHead>
        <TableHead className="w-px">
          <span className="sr-only">Actions</span>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

function RepositoryRow({ repository }: { repository: Repository }) {
  const sync = useSync(repository.id);
  const remove = useRemoveRepository();
  const busy = remove.isPending || remove.isSuccess;

  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/repositories/${repository.id}`}
          className="flex w-fit max-w-full items-center gap-2 font-medium hover:underline"
        >
          <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{repository.fullName}</span>
        </Link>
        {remove.error && (
          <p className="mt-1 text-xs text-destructive">
            Could not remove: {describeError(remove.error)}
          </p>
        )}
      </TableCell>
      <TableCell className="w-px">
        <CommitSha sync={sync} />
      </TableCell>
      <TableCell className="w-px">
        <SyncStatus sync={sync} />
      </TableCell>
      <TableCell className="w-px text-right">
        <SyncButton sync={sync} />
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={`Remove ${repository.fullName}`}
              className="text-muted-foreground hover:text-destructive"
            >
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {repository.fullName}?</AlertDialogTitle>
              <AlertDialogDescription>
                It stops being tracked here. Nothing changes on GitHub.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => remove.mutate(repository.id)}>
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TableCell>
    </TableRow>
  );
}
