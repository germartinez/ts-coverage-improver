import { describeError } from '@/shared/api/http';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { useQuery } from '@tanstack/react-query';
import { repositoryQueries } from '../api/queries';
import { AddRepositoryForm } from './AddRepositoryForm';
import { NoRepositories } from './NoRepositories';
import { RepositoriesTable, RepositoriesTableSkeleton } from './RepositoriesTable';

const PAGE = { limit: 100, offset: 0 };

export function RepositoriesSection() {
  const { data: page, error } = useQuery(repositoryQueries.list(PAGE));

  return (
    <>
      <AddRepositoryForm />
      {error && <ErrorAlert title="Could not load repositories" message={describeError(error)} />}
      {!page && !error && <RepositoriesTableSkeleton />}
      {page && page.total === 0 && <NoRepositories />}
      {page && page.total > 0 && <RepositoriesTable repositories={page.items} />}
    </>
  );
}
