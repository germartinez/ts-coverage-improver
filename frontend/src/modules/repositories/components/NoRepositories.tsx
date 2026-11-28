import { FolderGit2 } from 'lucide-react';

export function NoRepositories() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border py-10 text-center">
      <FolderGit2 className="size-8 text-muted-foreground" />
      <p className="font-medium">No repositories yet</p>
      <p className="text-sm text-muted-foreground">Add one above to start tracking it.</p>
    </div>
  );
}
