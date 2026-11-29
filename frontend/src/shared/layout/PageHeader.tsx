import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          {back && <BackLink to={back} />}
          <h1 className="min-w-0 truncate text-2xl font-semibold">{title}</h1>
        </div>
        {subtitle && (
          <p className={cn('truncate text-sm text-muted-foreground', back && 'pl-8')}>{subtitle}</p>
        )}
      </div>
      {actions}
    </div>
  );
}

export function PageHeaderSkeleton({ back, actions }: { back?: string; actions?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {back && <BackLink to={back} />}
        <Skeleton className="h-7 w-full max-w-96" />
      </div>
      {actions && <Skeleton className="h-8 w-32" />}
    </div>
  );
}

function BackLink({ to }: { to: string }) {
  return (
    <Button variant="ghost" size="icon" asChild className="-ml-2 shrink-0">
      <Link to={to} aria-label="Back">
        <ChevronLeft className="size-6 translate-y-0.5" strokeWidth={2.5} />
      </Link>
    </Button>
  );
}
