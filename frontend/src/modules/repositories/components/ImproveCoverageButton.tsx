import { Button } from '@/shared/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { Sparkles } from 'lucide-react';

export function ImproveCoverageButton({ path, size = 'xs' }: { path: string; size?: 'xs' | 'sm' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex">
          <Button size={size} variant="outline" disabled aria-label={`Improve coverage of ${path}`}>
            <Sparkles />
            Improve coverage
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>Available once coverage scanning and test generation exist</TooltipContent>
    </Tooltip>
  );
}
