import { describeError } from '@/shared/api/http';
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue';
import { usePageParam } from '@/shared/hooks/usePageParam';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Pagination } from '@/shared/ui-kit/Pagination';
import { SegmentedControl } from '@/shared/ui-kit/SegmentedControl';
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert';
import { Input } from '@/shared/ui/input';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { FileKind, Repository, RepositoryFiles } from '../api/api';
import { repositoryQueries } from '../api/queries';
import { FilesTable, FilesTableSkeleton } from './FilesTable';

const PAGE_SIZE = 100;
const FILTER_DELAY_MS = 250;
const SHOW_PARAM = 'show';
type ShownKind = Exclude<FileKind, 'coverable'>;
const KINDS: readonly ShownKind[] = ['measured', 'all'];
const KIND_LABELS: Record<ShownKind, string> = {
  measured: 'With coverage',
  all: 'All files',
};
const MEASURED_HINT = 'Only packages whose tests run with Jest or Vitest are measured';
const EMPTY_MESSAGES: Record<ShownKind, string> = {
  measured: 'No file has coverage yet.',
  all: 'The repository has no files.',
};

const readKind = (value: string | null): ShownKind | null =>
  KINDS.find((kind) => kind === value) ?? null;

export function RepositoryFilesSection({ repository }: { repository: Repository }) {
  const [filter, setFilter] = useState('');
  const search = useDebouncedValue(filter.trim(), FILTER_DELAY_MS);
  const [total, setTotal] = useState<number>();
  const { page, offset, setPage } = usePageParam(PAGE_SIZE, total);
  const [params, setParams] = useSearchParams();
  const requested = readKind(params.get(SHOW_PARAM));
  const [fallback, setFallback] = useState<ShownKind>('measured');
  const show = requested ?? fallback;
  const {
    data: listing,
    error,
    isPlaceholderData,
  } = useQuery(repositoryQueries.files(repository.id, { limit: PAGE_SIZE, offset, search, show }));
  if (listing && !isPlaceholderData) {
    if (listing.total !== total) setTotal(listing.total);
    if (!requested && !search && fallback === 'measured' && listing.summary.measured === 0) {
      setFallback('all');
    }
  }

  const changeKind = (kind: ShownKind) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        updated.set(SHOW_PARAM, kind);
        updated.delete('page');
        return updated;
      },
      { replace: true },
    );

  const shown = listing?.items ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              if (page > 1) void setPage(1, { replace: true });
            }}
            placeholder="Filter by path"
            aria-label="Filter files by path"
            className="pl-8"
          />
        </div>
        {listing && (
          <SegmentedControl
            label="Files to show"
            value={show}
            onChange={changeKind}
            segments={KINDS.map((kind) => ({
              value: kind,
              title: kind === 'measured' ? MEASURED_HINT : undefined,
              label: (
                <>
                  {KIND_LABELS[kind]}
                  <span className="text-muted-foreground tabular-nums">
                    {countOf(listing.summary, kind).toLocaleString()}
                  </span>
                </>
              ),
            }))}
          />
        )}
      </div>
      {error && <ErrorAlert title="Could not list files" message={describeError(error)} />}
      {!listing && !error && <FilesTableSkeleton />}
      {listing?.truncated && (
        <Alert>
          <AlertTitle>Partial listing</AlertTitle>
          <AlertDescription>GitHub returned only part of this repository's files.</AlertDescription>
        </Alert>
      )}
      {listing && listing.total === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {search ? 'No files match the filter.' : EMPTY_MESSAGES[show]}
        </p>
      )}
      {shown.length > 0 && (
        <>
          <FilesTable repository={repository} files={shown} />
          <Pagination
            page={page}
            limit={PAGE_SIZE}
            total={listing?.total ?? 0}
            loading={isPlaceholderData}
            noun="files"
            onPageChange={(next) => void setPage(next)}
          />
        </>
      )}
    </>
  );
}

function countOf(summary: RepositoryFiles['summary'], kind: ShownKind): number {
  return kind === 'measured' ? summary.measured : summary.files;
}
