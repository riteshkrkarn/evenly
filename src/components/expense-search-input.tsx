"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";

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
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, pathname, router]);

  return (
    <Input
      name="q"
      type="search"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      placeholder={placeholder}
      className={className}
      autoComplete="off"
    />
  );
}