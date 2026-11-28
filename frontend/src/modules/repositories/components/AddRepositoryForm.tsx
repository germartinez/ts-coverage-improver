import { Loader2, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { describeError } from '@/shared/api/http';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { useAddRepository } from '../hooks/useAddRepository';

export function AddRepositoryForm() {
  const [value, setValue] = useState('');
  const add = useAddRepository();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    add.mutate(value, { onSuccess: () => setValue('') });
  };

  const message = add.error
    ? describeError(add.error).replace(/^repository: /, '')
    : add.data?.syncError
      ? `Added, but the sync did not start: ${add.data.syncError}`
      : null;

  return (
    <div>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
        <Input
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            add.reset();
          }}
          placeholder="https://github.com/vitejs/vite"
          aria-label="GitHub repository"
          aria-invalid={add.isError}
          autoComplete="off"
          spellCheck={false}
          className="sm:max-w-md"
        />
        <Button type="submit" disabled={add.isPending || value.trim() === ''}>
          {add.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
          Add repository
        </Button>
      </form>
      {message && <p className="mt-2 text-sm text-destructive">{message}</p>}
    </div>
  );
}
