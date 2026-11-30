import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { auth } from "@/auth";
import { BalanceList } from "@/components/balance-list";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { db } from "@/db";
import { expensePayers, expenseSplits, expenses } from "@/db/schema";
import {
  assertGroupMember,
  getGroupBalances,
  getGroupExpenseBundle,
  getGroupMembers,
  getGroupOrThrow,
} from "@/lib/group-data";
import { buildPairHistories } from "@/lib/pair-history";
import { formatMoney } from "@/lib/utils";

function parseMonth(value: string | undefined): { year: number; month: number } {
  const now = new Date();
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    month < 1 ||
    month > 12
  ) {
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  }
  return { year, month };
}

function shiftMonth(year: number, month: number, delta: number) {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
  };
}

function monthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function GroupMonthlySummaryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  try {
    await assertGroupMember(id, session.user.id);
  } catch {
    notFound();
  }

  const { year, month } = parseMonth(sp.month);
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const userId = session.user.id;

  const [group, members, balances, bundle] = await Promise.all([
    getGroupOrThrow(id),
    getGroupMembers(id),
    getGroupBalances(id),
    getGroupExpenseBundle(id),
  ]);
  const nameById = Object.fromEntries(members.map((m) => [m.userId, m.name]));

  const monthFilter = and(
    eq(expenses.groupId, id),
    isNull(expenses.deletedAt),
    sql`strftime('%Y-%m', ${expenses.date} / 1000, 'unixepoch') = ${monthKey}`
  );

  const [totalRow, shareRow, categoryRows, paidRows] = await Promise.all([
    db
      .select({
        total: sql<number>`coalesce(sum(${expenses.amount}), 0)`.mapWith(Number),
      })
      .from(expenses)
      .where(monthFilter)
      .get(),
    db
      .select({
        total: sql<number>`coalesce(sum(${expenseSplits.amount}), 0)`.mapWith(
          Number
        ),
      })
      .from(expenseSplits)
      .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
      .where(and(monthFilter, eq(expenseSplits.userId, userId)))
      .get(),
    db
      .select({
        category: expenses.category,
        total: sql<number>`coalesce(sum(${expenses.amount}), 0)`.mapWith(Number),
      })
      .from(expenses)
      .where(monthFilter)
      .groupBy(expenses.category)
      .all(),
    db
      .select({
        userId: expensePayers.userId,
        total: sql<number>`coalesce(sum(${expensePayers.amount}), 0)`.mapWith(
          Number
        ),
      })
      .from(expensePayers)
      .innerJoin(expenses, eq(expenses.id, expensePayers.expenseId))
      .where(monthFilter)
      .groupBy(expensePayers.userId)
      .all(),
  ]);

  const groupTotal = totalRow?.total ?? 0;
  const yourShare = shareRow?.total ?? 0;
  const categories = categoryRows
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const paidById = Object.fromEntries(paidRows.map((r) => [r.userId, r.total]));
  const memberIds = new Set(members.map((m) => m.userId));
  const paidByMember = [
    ...members.map((m) => ({
      userId: m.userId,
      name: m.name,
      total: paidById[m.userId] ?? 0,
    })),
    ...paidRows
      .filter((r) => !memberIds.has(r.userId) && r.total > 0)
      .map((r) => ({
        userId: r.userId,
        name: "Former member",
        total: r.total,
      })),
  ].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const inMonth = (d: Date) =>
    d.getUTCFullYear() === year && d.getUTCMonth() + 1 === month;
  const pairHistories = buildPairHistories(
    bundle.expenses
      .filter((e) => inMonth(e.date))
      .map((e) => ({
        id: e.id,
        description: e.description,
        currency: e.currency,
        date: e.date,
        payers: bundle.payers.filter((p) => p.expenseId === e.id),
        splits: bundle.splits.filter((s) => s.expenseId === e.id),
      })),
    bundle.settlements.filter((s) => inMonth(s.date)),
    members.map((m) => m.userId)
  ).filter((p) => p.userAId === userId || p.userBId === userId);
  const myNets = balances
    .map((s) => ({
      currency: s.currency,
      net: s.netByUser[userId] ?? 0,
    }))
    .filter((n) => Math.abs(n.net) > 0.009);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Monthly summary"
        description={`${group.name} · ${monthLabel(year, month)}`}
        actions={
          <>
            <Link href={`/groups/${id}`}>
              <Button variant="outline">Back to group</Button>
            </Link>
            <div className="flex gap-2">
              <Link href={`/groups/${id}/summary?month=${prev.key}`}>
                <Button variant="ghost" size="sm">
                  ← {monthLabel(prev.year, prev.month)}
                </Button>
              </Link>
              <Link href={`/groups/${id}/summary?month=${next.key}`}>
                <Button variant="ghost" size="sm">
                  {monthLabel(next.year, next.month)} →
                </Button>
              </Link>
            </div>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Group spend</p>
          <p className="mt-1 text-2xl font-semibold text-ink">
            {formatMoney(groupTotal, group.currency)}
          </p>
        </Card>
        <Card>
          <p className="text-sm text-muted">Your share</p>
          <p className="mt-1 text-2xl font-semibold text-ink">
            {formatMoney(yourShare, group.currency)}
          </p>
          <p className="mt-1 text-xs text-muted">
            Sum of your splits this month
          </p>
        </Card>
      </div>

      <Card>
        <h2 className="mb-1 text-sm font-semibold text-muted">Paid by each</h2>
        <p className="mb-3 text-xs text-muted">
          How much of {formatMoney(groupTotal, group.currency)} each person paid.
        </p>
        {groupTotal <= 0 ? (
          <p className="text-sm text-muted">No expenses this month.</p>
        ) : (
          <ul className="divide-y divide-border">
            {paidByMember.map((m) => (
              <li
                key={m.userId}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <span className="font-medium text-ink">{m.name}</span>
                <span className="money text-ink">
                  {formatMoney(m.total, group.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-sm font-semibold text-muted">
          Between each pair
        </h2>
        <p className="mb-4 text-xs text-muted">
          Your expenses and payments with each person in{" "}
          {monthLabel(year, month)}.
        </p>
        {pairHistories.length === 0 ? (
          <p className="text-sm text-muted">Nothing between you and other members this month.</p>
        ) : (
          <div className="space-y-5">
            {pairHistories.map((pair) => {
              const nameA = nameById[pair.userAId] ?? "Someone";
              const nameB = nameById[pair.userBId] ?? "Someone";
              const nets = Object.entries(pair.netByCurrency).filter(
                ([, v]) => Math.abs(v) > 0.009
              );
              return (
                <section key={`${pair.userAId}-${pair.userBId}`}>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">
                      {nameA} &amp; {nameB}
                    </h3>
                    <p className="text-xs text-muted">
                      {nets.length === 0
                        ? "Even this month"
                        : nets
                            .map(([cur, v]) =>
                              v > 0
                                ? `${nameA} owes ${nameB} ${formatMoney(v, cur)}`
                                : `${nameB} owes ${nameA} ${formatMoney(-v, cur)}`
                            )
                            .join(" · ")}
                    </p>
                  </div>
                  <ul className="divide-y divide-border overflow-hidden rounded-sm border border-border">
                    {pair.entries.map((e) => {
                      const from = nameById[e.fromUserId] ?? "Someone";
                      const to = nameById[e.toUserId] ?? "Someone";
                      return (
                        <li
                          key={`${e.kind}-${e.id}`}
                          className="flex items-start justify-between gap-3 bg-bg px-3 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="text-ink">
                              {e.kind === "expense" ? (
                                <Link
                                  href={`/groups/${id}/expenses/${e.id}`}
                                  className="font-medium hover:text-primary"
                                >
                                  {e.label}
                                </Link>
                              ) : (
                                <span className="font-medium">
                                  Transfer{e.label !== "Payment" ? ` · ${e.label}` : ""}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted">
                              {new Date(e.date).toLocaleDateString(undefined, {
                                timeZone: "UTC",
                              })}{" "}
                              ·{" "}
                              {e.kind === "expense"
                                ? `${from} owes ${to}`
                                : `${from} paid ${to}`}
                            </p>
                          </div>
                          <p className="money shrink-0">
                            {formatMoney(e.amount, e.currency)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-muted">
          Spend by category

        </h2>
        {categories.length === 0 ? (
          <p className="text-sm text-muted">No expenses this month.</p>
        ) : (
          <ul className="divide-y divide-border">
            {categories.map((c) => (
              <li
                key={c.category}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <span className="font-medium text-ink">{c.category}</span>
                <span className="tabular-nums text-muted">
                  {formatMoney(c.total, group.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-sm font-semibold text-muted">
          Current net balances
        </h2>
        <p className="mb-3 text-xs text-muted">
          All-time balances for this group (not limited to the selected month).
        </p>
        {myNets.length > 0 && (
          <p className="mb-4 text-sm text-ink">
            Your net:{" "}
            {myNets.map((n, i) => (
              <span key={n.currency}>
                {i > 0 ? " · " : ""}
                <span className={n.net >= 0 ? "text-accent" : "text-danger"}>
                  {n.net >= 0 ? "you're owed " : "you owe "}
                  {formatMoney(Math.abs(n.net), n.currency)}
                </span>
              </span>
            ))}
          </p>
        )}
        <BalanceList
          summaries={balances}
          nameById={nameById}
          currentUserId={userId}
          memberIds={members.map((m) => m.userId)}
          groupId={id}
        />
      </Card>
    </div>
  );
}
