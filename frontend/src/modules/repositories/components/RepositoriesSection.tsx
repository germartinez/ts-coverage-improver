import { describeError } from '@/shared/api/http';
import { usePageParam } from '@/shared/hooks/usePageParam';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Pagination } from '@/shared/ui-kit/Pagination';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { repositoryQueries } from '../api/queries';
import { AddRepositoryForm } from './AddRepositoryForm';
import { NoRepositories } from './NoRepositories';
import { RepositoriesTable, RepositoriesTableSkeleton } from './RepositoriesTable';

const PAGE_SIZE = 25;

export function RepositoriesSection() {
  const [total, setTotal] = useState<number>();
  const { page, offset, setPage } = usePageParam(PAGE_SIZE, total);
  const query = useQuery(repositoryQueries.list({ limit: PAGE_SIZE, offset }));
  const { data, error, isPlaceholderData } = query;
  if (data && !isPlaceholderData && data.total !== total) setTotal(data.total);

  return (
    <>
      <AddRepositoryForm />
      {error && <ErrorAlert title="Could not load repositories" message={describeError(error)} />}
      {!data && !error && <RepositoriesTableSkeleton />}
      {data && data.total === 0 && <NoRepositories />}
      {data && data.total > 0 && (
        <>
          <RepositoriesTable repositories={data.items} />
          <Pagination
            page={page}
            limit={PAGE_SIZE}
            total={data.total}
            loading={isPlaceholderData}
            noun="repositories"
            onPageChange={(next) => void setPage(next)}
          />
        </>
      )}
    </>
  );
}
