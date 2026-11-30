import { Button } from '@/shared/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { Loader2, Sparkles } from 'lucide-react';

export function ImproveCoverageButton({
  path,
  size = 'xs',
  disabled = false,
  busy = false,
  error = null,
  onClick,
}: {
  path: string;
  size?: 'xs' | 'sm';
  disabled?: boolean;
  busy?: boolean;
  error?: string | null;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size={size}
          variant="outline"
          disabled={disabled || busy}
          onClick={onClick}
          aria-label={`Improve coverage of ${path}`}
          className={error ? 'text-destructive' : undefined}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
          Improve coverage
        </Button>
      </TooltipTrigger>
      {error && <TooltipContent className="max-w-sm">{error}</TooltipContent>}
    </Tooltip>
  );
}
