import { describeError } from '@/shared/api/http';
import { formatDateTime } from '@/shared/lib/format';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { TableCard } from '@/shared/ui-kit/TableCard';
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
import { Input } from '@/shared/ui/input';
import { Skeleton } from '@/shared/ui/skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, Loader2, Save, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { repositoryQueries } from '../api/queries';
import { useTestVariableMutations } from '../hooks/useTestVariables';

export function TestVariablesPanel({ repositoryId }: { repositoryId: string }) {
  return (
    <>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Environment variables for this repository&apos;s untrusted test run, such as test-only keys
        its CI provides. The repository&apos;s code can read and disclose them, so use only
        synthetic test values, never real credentials. They are stored encrypted and never shown
        again. Changing them scans the synced commit again.
      </p>
      <VariableForm repositoryId={repositoryId} />
      <VariablesTable repositoryId={repositoryId} />
    </>
  );
}

function VariableForm({ repositoryId }: { repositoryId: string }) {
  const { set } = useTestVariableMutations(repositoryId);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    set.mutate(
      { name: name.trim(), value },
      {
        onSuccess: () => {
          setName('');
          setValue('');
        },
      },
    );
  };

  return (
    <div>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            set.reset();
          }}
          placeholder="PASSKEY_PRIVATE_KEY"
          aria-label="Variable name"
          autoComplete="off"
          spellCheck={false}
          className="font-mono sm:max-w-64"
        />
        <Input
          type="password"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            set.reset();
          }}
          placeholder="Value"
          aria-label="Variable value"
          autoComplete="new-password"
          spellCheck={false}
          className="sm:max-w-md"
        />
        <Button type="submit" disabled={set.isPending || name.trim() === '' || value === ''}>
          {set.isPending ? <Loader2 className="animate-spin" /> : <Save />}
          Save
        </Button>
      </form>
      {set.error && <p className="mt-2 text-sm text-destructive">{describeError(set.error)}</p>}
    </div>
  );
}

function VariablesTable({ repositoryId }: { repositoryId: string }) {
  const { data, error } = useQuery(repositoryQueries.testVariables(repositoryId));

  if (error) {
    return <ErrorAlert title="Could not list the variables" message={describeError(error)} />;
  }
  if (data && data.items.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No test variables yet.</p>;
  }
  return (
    <TableCard>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="w-px">Value</TableHead>
          <TableHead className="w-px whitespace-nowrap">Updated</TableHead>
          <TableHead className="w-px">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data
          ? data.items.map((variable) => (
              <VariableRow
                key={variable.name}
                repositoryId={repositoryId}
                name={variable.name}
                updatedAt={variable.updatedAt}
              />
            ))
          : Array.from({ length: 2 }, (_, row) => (
              <TableRow key={row}>
                <TableCell>
                  <Skeleton className="h-4 w-48" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-16" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="m-2 size-4" />
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
    </TableCard>
  );
}

function VariableRow({
  repositoryId,
  name,
  updatedAt,
}: {
  repositoryId: string;
  name: string;
  updatedAt: string;
}) {
  const { remove } = useTestVariableMutations(repositoryId);
  const busy = remove.isPending;
  return (
    <TableRow>
      <TableCell>
        <span className="flex items-center gap-2 font-mono text-xs">
          <KeyRound className="size-4 shrink-0 text-muted-foreground" />
          {name}
        </span>
        {remove.error && (
          <p className="mt-1 text-xs text-destructive">
            Could not remove: {describeError(remove.error)}
          </p>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground" title="Values are never shown">
        ••••••••
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(updatedAt)}
      </TableCell>
      <TableCell className="text-right">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={`Remove ${name}`}
              className="text-muted-foreground hover:text-destructive"
            >
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
              <AlertDialogDescription>
                The tests stop receiving it, and the synced commit is scanned again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => remove.mutate(name)}>
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </TableCell>
    </TableRow>
  );
}
