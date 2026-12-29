import { cn } from '@/lib/utils';

/** A decision's trust score, or a dash when the backend sent none. */
export function TrustScore({ value }: { value: number | null }) {
  if (value === null) {
    return <span className="text-meta text-muted-foreground font-mono">—</span>;
  }
  return (
    <span
      className={cn(
        'tabular-nums font-mono',
        value >= 70 ? 'text-success' : value >= 40 ? 'text-warning' : 'text-danger'
      )}
    >
      {value}
    </span>
  );
}
