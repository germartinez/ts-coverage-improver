import { TableCard } from '@/shared/ui-kit/TableCard';
import { Skeleton } from '@/shared/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { File, FileCode2 } from 'lucide-react';
import { Link } from 'react-router';
import type { Repository, RepositoryFile } from '../api/api';
import { filePagePath } from '../lib/paths';
import { COVERAGE_METRICS } from '../model/files';
import { ImproveCoverageButton } from './ImproveCoverageButton';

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
            {COVERAGE_METRICS.map((metric) => (
              <TableCell key={metric} />
            ))}
            <TableCell />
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
        {COVERAGE_METRICS.map((metric) => (
          <TableHead key={metric} className="w-28 text-right">
            {metric}
          </TableHead>
        ))}
        <TableHead className="w-px">
          <span className="sr-only">Actions</span>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

function FileRow({ repository, file }: { repository: Repository; file: RepositoryFile }) {
  const { coverable } = file;
  const Icon = coverable ? FileCode2 : File;
  return (
    <TableRow>
      <TableCell className="max-w-md">
        {coverable ? (
          <Link
            to={filePagePath(repository.id, file.path)}
            className="flex w-fit max-w-full items-center gap-2 font-mono text-xs hover:underline"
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
      {COVERAGE_METRICS.map((metric) => (
        <TableCell key={metric} className="text-right">
          {coverable && (
            <span className="text-muted-foreground" title="Not scanned yet">
              —
            </span>
          )}
        </TableCell>
      ))}
      <TableCell className="text-right">
        {coverable && <ImproveCoverageButton path={file.path} />}
      </TableCell>
    </TableRow>
  );
}
