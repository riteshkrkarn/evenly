import Link from "next/link";
import { redirect } from "next/navigation";
import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import { auth } from "@/auth";
import { AvatarDisplay } from "@/components/avatar-display";
import { Button } from "@/components/ui/button";
import { NotificationList } from "@/components/notification-list";
import { PaginationNav } from "@/components/pagination-nav";
import { db } from "@/db";
import { friendships, groupMembers, groups, notifications } from "@/db/schema";
import {
  getGroupBalances,
  getNotificationsForUser,
  getPendingFriendIdsForUser,
  getPendingInviteIdsForEmail,
} from "@/lib/group-data";
import {
  DEFAULT_PAGE_SIZE,
  SMALL_PAGE_SIZE,
  hasNextPage,
  pageOffset,
  parsePage,
  withPageParam,
} from "@/lib/pagination";
import { formatMoney } from "@/lib/utils";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; notesPage?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const notesPage = parsePage(sp.notesPage);
  const offset = pageOffset(page, DEFAULT_PAGE_SIZE);
  const notesOffset = pageOffset(notesPage, SMALL_PAGE_SIZE);

  const membershipWhere = and(
    eq(groupMembers.userId, userId),
    isNull(groups.deletedAt)
  );

  const [
    memberships,
    membershipTotalRow,
    notes,
    notesTotalRow,
    pendingGroupInviteIds,
    pendingFriendIds,
    friendsCountRow,
  ] = await Promise.all([
    db
      .select({
        groupId: groups.id,
        name: groups.name,
        coverAvatarId: groups.coverAvatarId,
        currency: groups.currency,
      })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(membershipWhere)
      .limit(DEFAULT_PAGE_SIZE)
      .offset(offset)
      .all(),
    db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(membershipWhere)
      .get(),
    getNotificationsForUser(userId, SMALL_PAGE_SIZE, notesOffset),
    db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .get(),
    getPendingInviteIdsForEmail(session.user.email),
    getPendingFriendIdsForUser(userId),
    db
      .select({ value: count() })
      .from(friendships)
      .where(
        and(
          isNull(friendships.deletedAt),
          eq(friendships.status, "ACCEPTED"),
          or(eq(friendships.userAId, userId), eq(friendships.userBId, userId))
        )
      )
      .get(),
  ]);

  const groupCards = await Promise.all(
    memberships.map(async (m) => {
      const balances = await getGroupBalances(m.groupId);
      const nets = balances
        .map((b) => ({
          currency: b.currency,
          myNet: b.netByUser[userId] ?? 0,
        }))
        .filter((b) => Math.abs(b.myNet) > 0.009);
      const primary =
        nets.find((b) => b.currency === m.currency) ??
        nets[0] ??
        { currency: m.currency, myNet: 0 };
      return { ...m, nets, myNet: primary.myNet, currency: primary.currency };
    })
  );

  const totalGroups = membershipTotalRow?.value ?? 0;
  const totalNotes = notesTotalRow?.value ?? 0;
  const friendsCount = friendsCountRow?.value ?? 0;

  const totals = new Map<string, number>();
  for (const group of groupCards) {
    for (const net of group.nets) {
      totals.set(net.currency, (totals.get(net.currency) ?? 0) + net.myNet);
    }
  }
  const ranked = [...totals.entries()].sort(
    (a, b) => Math.abs(b[1]) - Math.abs(a[1])
  );
  const heroCurrency = ranked[0]?.[0] ?? groupCards[0]?.currency ?? "INR";
  const heroNet = ranked[0]?.[1] ?? 0;
  const heroWords =
    heroNet > 0.009 ? "You are owed" : heroNet < -0.009 ? "You owe" : "Settled";
  const billGroup = [...groupCards].sort(
    (a, b) => Math.abs(b.myNet) - Math.abs(a.myNet)
  )[0];
  const logHref = billGroup
    ? `/groups/${billGroup.groupId}/expenses/new`
    : "/groups/new";

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <section className="slip px-5 pb-2 pt-8" aria-label="Balance">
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
        <p className="text-center text-[1.65rem] font-semibold leading-tight tracking-tight text-ink">
          {heroWords}{" "}
          <span className="money">
            {formatMoney(Math.abs(heroNet), heroCurrency)}
          </span>
        </p>
        {ranked.length > 1 ? (
          <ul className="mt-2 space-y-0.5 text-center text-sm text-muted">
            {ranked.slice(1).map(([currency, net]) => (
              <li key={currency}>
                {net > 0.009 ? "You are owed" : net < -0.009 ? "You owe" : "Settled"}{" "}
                <span className="money">{formatMoney(Math.abs(net), currency)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {groupCards.length === 0 && page === 1 ? (
          <div className="mt-6 border-t border-border py-6 text-center">
            <p className="font-medium">No groups yet</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-muted">
              Create a group and invite up to four friends to start tracking shared expenses.
            </p>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-border border-t border-border">
            {groupCards.map((g) => {
              const line =
                g.nets.length === 0
                  ? { words: "settled", amount: formatMoney(0, g.currency) }
                  : g.myNet > 0.009
                    ? {
                        words: "you are owed",
                        amount: formatMoney(g.myNet, g.currency),
                      }
                    : g.myNet < -0.009
                      ? {
                          words: "you owe",
                          amount: formatMoney(Math.abs(g.myNet), g.currency),
                        }
                      : {
                          words: "settled",
                          amount: formatMoney(0, g.currency),
                        };
              return (
                <li key={g.groupId}>
                  <Link
                    href={`/groups/${g.groupId}`}
                    className="flex min-h-14 items-center gap-3 py-3.5"
                  >
                    <AvatarDisplay
                      avatarId={g.coverAvatarId}
                      name={g.name}
                      size={36}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">
                      {g.name}
                    </span>
                    <span className="text-right">
                      <span className="money block text-ink">{line.amount}</span>
                      <span className="block text-xs text-muted">{line.words}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <PaginationNav
          prevHref={
            page > 1
              ? withPageParam("/dashboard", page - 1, {
                  notesPage: notesPage > 1 ? String(notesPage) : undefined,
                })
              : null
          }
          nextHref={
            hasNextPage(page, DEFAULT_PAGE_SIZE, totalGroups)
              ? withPageParam("/dashboard", page + 1, {
                  notesPage: notesPage > 1 ? String(notesPage) : undefined,
                })
              : null
          }
        />
      </section>

      <div className="flex justify-center">
        <Link href={logHref}>
          <Button size="lg">{groupCards.length ? "Log a bill" : "Create a group"}</Button>
        </Link>
      </div>

      <section aria-label="Recent" className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Recent</h2>
          <Link href="/activity" className="text-sm font-medium text-ink underline-offset-4 hover:underline">
            Activity
          </Link>
        </div>
        <NotificationList
          notifications={notes.map((n) => ({
            id: n.id,
            type: n.type,
            title: n.title,
            body: n.body,
            href: n.href,
            read: n.read,
          }))}
          pendingGroupInviteIds={pendingGroupInviteIds}
          pendingFriendIds={pendingFriendIds}
        />
        <PaginationNav
          prevHref={
            notesPage > 1
              ? withPageParam("/dashboard", page, {
                  notesPage: String(notesPage - 1),
                })
              : null
          }
          nextHref={
            hasNextPage(notesPage, SMALL_PAGE_SIZE, totalNotes)
              ? withPageParam("/dashboard", page, {
                  notesPage: String(notesPage + 1),
                })
              : null
          }
        />
      </section>

      <p className="text-sm text-muted">
        <Link href="/friends" className="font-medium text-ink underline-offset-4 hover:underline">
          {friendsCount} {friendsCount === 1 ? "person" : "people"}
        </Link>
        {" · "}
        <Link href="/transfers" className="hover:text-ink">
          Transfers
        </Link>
        {" · "}
        <Link href="/analytics" className="hover:text-ink">
          Insights
        </Link>
      </p>
    </div>
  );
}
