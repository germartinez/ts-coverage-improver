import { cn } from '@/shared/lib/cn';
import { LINKED_ROW, ROW_LINK, TableCard } from '@/shared/ui-kit/TableCard';
import { Skeleton } from '@/shared/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { File, FileCode2 } from 'lucide-react';
import { Link } from 'react-router';
import type { Repository, RepositoryFile } from '../api/api';
import { filePagePath } from '../lib/paths';
import { COVERAGE_METRICS, coverageTone } from '../model/files';
import { useCoverageThreshold } from '../hooks/useCoverageThreshold';
import { CoverageValue } from './CoverageCounts';

export function FilesTable({
  repository,
  files,
}: {
  repository: Repository;
  files: readonly RepositoryFile[];
}) {
  return (
    <TableCard>
      <FilesHeader />
      <TableBody>
        {files.map((file) => (
          <FileRow key={file.path} repository={repository} file={file} />
        ))}
      </TableBody>
    </TableCard>
  );
}

const PATH_WIDTHS = ['w-40', 'w-72', 'w-56', 'w-64', 'w-48', 'w-80', 'w-36', 'w-60'];

export function FilesTableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <TableCard>
      <FilesHeader />
      <TableBody>
        {Array.from({ length: rows }, (_, row) => (
          <TableRow key={row}>
            <TableCell>
              <div className="flex items-center gap-2">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className={`h-3.5 ${PATH_WIDTHS[row % PATH_WIDTHS.length]}`} />
              </div>
            </TableCell>
            {COVERAGE_METRICS.map(({ key }) => (
              <TableCell key={key} />
            ))}
          </TableRow>
        ))}
      </TableBody>
    </TableCard>
  );
}

function FilesHeader() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>File</TableHead>
        {COVERAGE_METRICS.map(({ key, label }) => (
          <TableHead key={key} className="w-36 text-right">
            {label}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
  );
}

function FileRow({ repository, file }: { repository: Repository; file: RepositoryFile }) {
  const threshold = useCoverageThreshold();
  const { coverable } = file;
  const Icon = coverable ? FileCode2 : File;
  return (
    <TableRow className={cn(coverable && LINKED_ROW)}>
      <TableCell className="max-w-md">
        {coverable ? (
          <Link
            to={filePagePath(repository.id, file.path)}
            className={cn('flex w-fit max-w-full items-center gap-2 font-mono text-xs', ROW_LINK)}
          >
            <Icon className="size-4 shrink-0 text-blue-500" />
            <span className="truncate" title={file.path}>
              {file.path}
            </span>
          </Link>
        ) : (
          <span className="flex w-fit max-w-full items-center gap-2 font-mono text-xs text-muted-foreground">
            <Icon className="size-4 shrink-0" />
            <span className="truncate" title={file.path}>
              {file.path}
            </span>
          </span>
        )}
      </TableCell>
      {COVERAGE_METRICS.map(({ key }) => (
        <TableCell key={key} className="text-right whitespace-nowrap">
          {file.coverage ? (
            <CoverageValue
              percent={file.coverage[key]}
              count={file.counts?.[key]}
              percentClassName={coverageTone(file.coverage[key], threshold)}
            />
          ) : (
            coverable && (
              <span className="text-muted-foreground" title="Not measured">
                —
              </span>
            )
          )}
        </TableCell>
      ))}
    </TableRow>
  );
}
