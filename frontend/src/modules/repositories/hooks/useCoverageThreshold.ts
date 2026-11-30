import { useQuery } from '@tanstack/react-query';
import { repositoryQueries } from '../api/queries';

export function useCoverageThreshold(): number | undefined {
  return useQuery(repositoryQueries.settings()).data?.coverageThreshold;
}
