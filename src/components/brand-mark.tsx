import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight text-ink", className)}>
      <svg
        aria-hidden
        viewBox="0 0 16 22"
        className="h-5 w-3.5 shrink-0"
      >
        <circle cx="8" cy="5.5" r="4.2" fill="var(--pin)" />
        <path
          d="M8 9.2v10.2"
          stroke="var(--pin)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      Evenly
    </span>
  );
}
