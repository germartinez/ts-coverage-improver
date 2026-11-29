import { cn } from '@/shared/lib/cn';
import { LINKED_ROW, ROW_LINK, TableCard } from '@/shared/ui-kit/TableCard';
import { Skeleton } from '@/shared/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { FolderGit2 } from 'lucide-react';
import { Link } from 'react-router';
import type { Repository } from '../api/api';
import { useSync } from '../hooks/useSync';
import { CommitSha, CommitShaSkeleton, SyncStatus, SyncStatusSkeleton } from './SyncStatus';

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
      </TableRow>
    </TableHeader>
  );
}

function RepositoryRow({ repository }: { repository: Repository }) {
  const sync = useSync(repository.id);

  return (
    <TableRow className={LINKED_ROW}>
      <TableCell>
        <Link
          to={`/repositories/${repository.id}`}
          className={cn('flex w-fit max-w-full items-center gap-2 font-medium', ROW_LINK)}
        >
          <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{repository.fullName}</span>
        </Link>
      </TableCell>
      <TableCell className="w-px">
        <CommitSha sync={sync} />
      </TableCell>
      <TableCell className="w-px">
        <SyncStatus sync={sync} />
      </TableCell>
    </TableRow>
  );
}
