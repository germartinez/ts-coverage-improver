import type { Repository } from '../api/api';

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function filePagePath(repositoryId: string, path: string): string {
  return `/repositories/${repositoryId}/files/${encodePath(path)}`;
}

export function fileUrl(repository: Repository, path: string): string {
  return `${repository.htmlUrl}/blob/HEAD/${encodePath(path)}`;
}
