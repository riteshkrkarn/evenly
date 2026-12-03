"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;

/**
 * Search box that updates the `q` URL param as you type. Searches once at
 * least 3 characters are typed (debounced) and clears when emptied.
 */
export function ExpenseSearchInput({
  defaultValue = "",
  placeholder,
  className,
}: {
  defaultValue?: string;
  placeholder?: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState(defaultValue);
  const [pending, startTransition] = useTransition();
  const applied = useRef(defaultValue.trim());

  useEffect(() => {
    const term = value.trim();
    const next = term.length >= MIN_CHARS ? term : "";
    if (next === applied.current) return;
    const timer = setTimeout(() => {
      applied.current = next;
      const params = new URLSearchParams(window.location.search);
      if (next) params.set("q", next);
      else params.delete("q");
      params.delete("page");
      const qs = params.toString();
      startTransition(() => {
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, pathname, router]);

  return (
    <div className="relative w-full min-w-0">
      <Input
        name="q"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className={cn("pr-9", className)}
        autoComplete="off"
        aria-busy={pending}
      />
      {pending && (
        <Loader2
          role="status"
          aria-label="Searching"
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted"
        />
      )}
    </div>
  );
}