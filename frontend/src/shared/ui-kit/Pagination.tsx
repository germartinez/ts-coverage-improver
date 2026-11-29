import { lastPage } from '@/shared/hooks/usePageParam';
import { Button } from '@/shared/ui/button';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

const count = new Intl.NumberFormat();

export function Pagination({
  page,
  limit,
  total,
  loading = false,
  noun = 'items',
  onPageChange,
}: {
  page: number;
  limit: number;
  total: number;
  loading?: boolean;
  noun?: string;
  onPageChange: (page: number) => void;
}) {
  const last = lastPage(total, limit);
  if (total <= limit) return null;
  const first = Math.min((page - 1) * limit + 1, total);
  const end = Math.min(page * limit, total);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted-foreground"
    >
      <p className="flex items-center gap-2" aria-live="polite">
        {count.format(first)}–{count.format(end)} of {count.format(total)} {noun}
        {loading && <Loader2 className="size-4 animate-spin" aria-label="Loading" />}
      </p>
      <div className="flex items-center gap-2">
        <span>
          Page {count.format(page)} of {count.format(last)}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next page"
          disabled={page >= last}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </nav>
  );
}
