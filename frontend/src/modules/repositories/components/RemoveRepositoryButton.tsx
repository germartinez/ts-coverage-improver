import { describeError } from '@/shared/api/http';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { Loader2, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { Repository } from '../api/api';
import { useRemoveRepository } from '../hooks/useRemoveRepository';

export function RemoveRepositoryButton({ repository }: { repository: Repository }) {
  const navigate = useNavigate();
  const remove = useRemoveRepository();
  const busy = remove.isPending || remove.isSuccess;
  const error = remove.error ? describeError(remove.error) : null;

  return (
    <AlertDialog>
      <Tooltip open={error ? undefined : false}>
        <TooltipTrigger asChild>
          <AlertDialogTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              className="text-destructive hover:text-destructive"
            >
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
              Remove
            </Button>
          </AlertDialogTrigger>
        </TooltipTrigger>
        {error && <TooltipContent className="max-w-sm">Could not remove: {error}</TooltipContent>}
      </Tooltip>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {repository.fullName}?</AlertDialogTitle>
          <AlertDialogDescription>
            It stops being tracked here. Nothing changes on GitHub.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              remove.mutate(repository.id, {
                onSuccess: () => void navigate('/', { replace: true }),
              })
            }
          >
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
