import { describeError } from '@/shared/api/http';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert';
import { Input } from '@/shared/ui/input';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import type { Repository } from '../api/api';
import { repositoryQueries } from '../api/queries';
import { FilesTable, FilesTableSkeleton } from './FilesTable';

export function RepositoryFilesSection({ repository }: { repository: Repository }) {
  const { data: listing, error } = useQuery(repositoryQueries.files(repository.id));
  const [filter, setFilter] = useState('');

  const files = listing?.files ?? [];
  const needle = filter.trim().toLowerCase();
  const shown = needle ? files.filter((file) => file.path.toLowerCase().includes(needle)) : files;

  return (
    <>
      <div className="relative sm:max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter by path"
          aria-label="Filter files by path"
          className="pl-8"
        />
      </div>
      {error && <ErrorAlert title="Could not list files" message={describeError(error)} />}
      {!listing && !error && <FilesTableSkeleton />}
      {listing?.truncated && (
        <Alert>
          <AlertTitle>Partial listing</AlertTitle>
          <AlertDescription>GitHub returned only part of this repository's files.</AlertDescription>
        </Alert>
      )}
      {listing && shown.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {files.length === 0 ? 'The repository has no files.' : 'No files match the filter.'}
        </p>
      )}
      {shown.length > 0 && <FilesTable repository={repository} files={shown} />}
    </>
  );
}
