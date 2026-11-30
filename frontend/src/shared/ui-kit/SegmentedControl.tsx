import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/button';
import type { ReactNode } from 'react';

export interface Segment<T extends string> {
  readonly value: T;
  readonly label: ReactNode;
  readonly title?: string;
}

export function SegmentedControl<T extends string>({
  label,
  segments,
  value,
  onChange,
}: {
  label: string;
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border bg-card p-0.5">
      {segments.map((segment) => {
        const active = segment.value === value;
        return (
          <Button
            key={segment.value}
            type="button"
            size="xs"
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            title={segment.title}
            onClick={() => onChange(segment.value)}
            className={cn(!active && 'text-muted-foreground')}
          >
            {segment.label}
          </Button>
        );
      })}
    </div>
  );
}
