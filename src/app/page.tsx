import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { BrandMark } from "@/components/brand-mark";

const rows = [
  { name: "Priya", words: "you are owed", amount: "₹420" },
  { name: "Marco", words: "you owe", amount: "₹180" },
  { name: "Lena", words: "settled", amount: "₹0" },
] as const;

export default async function HomePage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="flex min-h-dvh flex-col items-center bg-bg px-5 py-10 text-ink">
      <BrandMark className="text-lg" />
      <section className="slip mt-10 w-full max-w-md px-5 pb-3 pt-8" aria-label="Sample balance">
        <span className="pin-mark" aria-hidden>
          <svg viewBox="0 0 16 22" className="h-6 w-4">
            <circle cx="8" cy="5.5" r="4.2" fill="var(--pin)" />
            <path
              d="M8 9.2v10.2"
              stroke="var(--pin)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <p className="text-center text-[1.75rem] font-semibold leading-tight tracking-tight">
          You are owed <span className="money">₹1,240</span>
        </p>
        <ul className="mt-5 divide-y divide-border border-t border-border">
          {rows.map((row) => (
            <li key={row.name} className="flex min-h-14 items-center justify-between gap-3 py-3.5">
              <span className="font-medium">{row.name}</span>
              <span className="text-right">
                <span className="money block">{row.amount}</span>
                <span className="block text-xs text-muted">{row.words}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="py-3 text-center text-xs text-muted">Sample balances</p>
      </section>

      <Link
        href="/register"
        className="mt-8 inline-flex h-12 min-h-12 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-fg"
      >
        Create account
      </Link>
      <Link href="/login" className="mt-4 text-sm font-medium underline-offset-4 hover:underline">
        Log in
      </Link>
      <p className="mt-10 max-w-sm text-center text-sm text-muted">
        Split shared costs with a small group. The slip shows who owes what.
      </p>
    </div>
  );
}
