import { cn } from '@/shared/lib/cn';
import { formatPercent } from '@/shared/lib/format';
import type { ReactNode } from 'react';

export interface CoveredTotal {
  readonly covered: number;
  readonly total: number;
}

export function CoverageValue({
  percent,
  count,
  className,
  percentClassName,
  countRequired = false,
}: {
  percent: number | null | undefined;
  count?: CoveredTotal | null;
  className?: string;
  percentClassName?: string;
  countRequired?: boolean;
}) {
  return (
    <span className={cn('inline-flex flex-col items-end tabular-nums', className)}>
      <span className={percentClassName}>
        {percent === null || percent === undefined ? '—' : formatPercent(percent)}
      </span>
      {(count || countRequired) && (
        <span
          className="text-xs font-normal text-muted-foreground"
          title={count ? 'Covered of total' : 'Not measured'}
        >
          {count ? `${count.covered}/${count.total}` : '—'}
        </span>
      )}
    </span>
  );
}

export function CoverageChange({
  before,
  after,
  className,
  title,
}: {
  before: ReactNode;
  after: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={title}>
      {before}
      <span className="text-muted-foreground" aria-label="becomes">
        →
      </span>
      {after}
    </span>
  );
}
