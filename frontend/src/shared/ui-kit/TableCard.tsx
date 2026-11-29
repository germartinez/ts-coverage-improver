import { Card } from '@/shared/ui/card';
import type { ReactNode } from 'react';

export function TableCard({ children }: { children: ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <div className="overflow-x-auto">
        <table className="w-full caption-bottom text-sm [&_td]:h-14 [&_td]:px-4 [&_td]:py-0 [&_th]:h-11 [&_th]:px-4">
          {children}
        </table>
      </div>
    </Card>
  );
}

export const LINKED_ROW = 'group relative';

export const ROW_LINK =
  "outline-none group-hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
