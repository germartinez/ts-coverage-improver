import { Card } from '@/shared/ui/card';
import { ScrollBar } from '@/shared/ui/scroll-area';
import { ScrollArea } from 'radix-ui';
import type { ReactNode } from 'react';

export function TableCard({ children }: { children: ReactNode }) {
  return (
    <Card className="min-h-0 gap-0 overflow-hidden py-0">
      <ScrollArea.Root type="always" className="table-scroll relative flex min-h-0 flex-col">
        <ScrollArea.Viewport className="size-full">
          <table className="w-full caption-bottom text-sm [&_td]:h-14 [&_td]:px-4 [&_td]:py-0 [&_th]:h-10 [&_th]:px-4 [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10 [&_thead]:bg-card [&_thead]:shadow-[inset_0_-1px_0_var(--color-border)] [&_thead_tr]:border-b-0">
            {children}
          </table>
        </ScrollArea.Viewport>
        <ScrollBar className="z-20" />
        <ScrollBar orientation="horizontal" className="z-20" />
        <ScrollArea.Corner />
      </ScrollArea.Root>
    </Card>
  );
}
