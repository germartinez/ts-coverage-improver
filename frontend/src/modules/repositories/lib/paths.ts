import type { Repository } from '../api/api';

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function filePagePath(repositoryId: string, path: string): string {
  return `/repositories/${repositoryId}/files/${encodePath(path)}`;
}

export function fileUrl(repository: Repository, path: string, commitSha: string | null): string {
  return `${repository.htmlUrl}/blob/${commitSha ?? 'HEAD'}/${encodePath(path)}`;
}

export function commitUrl(repository: Repository, commitSha: string): string {
  return `${repository.htmlUrl}/tree/${commitSha}`;
}
