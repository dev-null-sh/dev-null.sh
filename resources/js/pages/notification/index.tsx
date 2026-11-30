import type { CancelToken } from '@inertiajs/core';
import {
    Head,
    InfiniteScroll,
    Link,
    router,
    useHttp,
    usePage,
    usePoll,
} from '@inertiajs/react';
import {
    ArrowUp,
    AtSign,
    Check,
    ChevronDown,
    ChevronsUp,
    GitCommitVertical,
    Hourglass,
    MessageSquareReply,
    Quote,
    Radio,
    Star,
    UserPlus,
    X,
} from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import {
    Fragment,
    useEffect,
    useEffectEvent,
    useId,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import CommitController from '@/actions/App/Http/Controllers/CommitController';
import { index } from '@/actions/App/Http/Controllers/NotificationController';
import { show as groupShow } from '@/actions/App/Http/Controllers/NotificationGroupController';
import NotificationReadAtController from '@/actions/App/Http/Controllers/NotificationReadAtController';
import { AuthorAvatar } from '@/components/author-avatar';
import { CommitBodyExcerpt } from '@/components/commit-body';
import { EmptyFeed } from '@/components/commit-feed';
import { replaceFailedImage } from '@/components/commit-images';
import { FollowIconButton } from '@/components/follow-button';
import { GraphCanvas } from '@/components/graph-canvas';
import { GraphRail, RailSegment } from '@/components/graph-rail';
import { NotificationFilters } from '@/components/notification-filters';
import { QuotedCommit } from '@/components/quoted-commit';
import { Button } from '@/components/ui/button';
import { UserPreview } from '@/components/user-preview';
import { useNow } from '@/hooks/use-now';
import { useIsListening } from '@/hooks/use-realtime';
import { useUser } from '@/hooks/use-user';
import AppLayout from '@/layouts/app-layout';
import {
    backgroundPollOptions,
    reloadInBackground,
} from '@/lib/background-poll';
import { exactCountTitle, formatCount } from '@/lib/numbers';
import { coalesce, isListening, listen, userChannel } from '@/lib/realtime';
import {
    cn,
    formatDayLabel,
    formatFullDateTime,
    formatRelativeTime,
    isDeleted,
    authorLaneColor,
    localDayKey,
} from '@/lib/utils';
import { show } from '@/routes/user';
import type {
    Actor,
    BodySegment,
    Commit,
    CursorPaginated,
    DeletedCommit,
    Notification,
    NotificationGroup,
} from '@/types';

type Filters = { type: string };

const filterOptions: {
    type: Filters['type'];
    label: string;
    empty: string;
}[] = [
    {
        type: 'all',
        label: 'All',
        empty: 'Nothing here yet. Follows, live alerts, stars, replies, quotes, mentions, level-ups, and moderation updates for your commits will show up here.',
    },
    {
        type: 'replies',
        label: 'Replies',
        empty: 'No replies yet. When someone replies to one of your commits, it shows up here.',
    },
    {
        type: 'quotes',
        label: 'Quotes',
        empty: 'No quotes yet. When someone quotes one of your commits, it shows up here.',
    },
    {
        type: 'stars',
        label: 'Stars',
        empty: 'No stars yet. When someone stars one of your commits, it shows up here.',
    },
    {
        type: 'mentions',
        label: 'Mentions',
        empty: 'No mentions yet. When someone mentions you in a commit, it shows up here.',
    },
    {
        type: 'follows',
        label: 'Follows',
        empty: 'No followers yet. When someone follows you, it shows up here.',
    },
    {
        type: 'moderation',
        label: 'Moderation',
        empty: 'No moderation updates. Approved, rejected, and timeout notices show up here.',
    },
];

const isNewSince = (
    notification: Notification | NotificationGroup,
    readAt: string,
): boolean =>
    notification.read_at === null ||
    Date.parse(notification.read_at) >= Date.parse(readAt);

type PollAnchor = {
    id: string;
    top: number;
    position: number;
    member: string | null;
};

/**
 * The first member of an open group shown below the given line, which is where the reader is reading in it.
 */
function firstVisibleMember(
    group: HTMLElement,
    below: number,
): { id: string; top: number } | null {
    for (const element of group.querySelectorAll<HTMLElement>(
        '[data-notification-member]',
    )) {
        const { top } = element.getBoundingClientRect();

        if (top >= below) {
            return { id: element.dataset.notificationMember ?? '', top };
        }
    }

    return null;
}

/**
 * Where the reader is reading: the first member shown of an open group, or else the first group that starts below the
 * header. A group only its end is still shown of isn't, so it moving doesn't move the reader.
 */
function firstVisibleGroup(
    header: HTMLElement | null,
    groups: NotificationGroup[],
): PollAnchor | null {
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    let partial: PollAnchor | null = null;

    for (const element of document.querySelectorAll<HTMLElement>(
        '[data-notification-group]',
    )) {
        const { top, bottom } = element.getBoundingClientRect();
        const id = element.dataset.notificationGroup ?? '';
        const position = groups.findIndex((group) => group.group_id === id);

        if (bottom <= headerBottom) {
            continue;
        }

        const member = firstVisibleMember(element, headerBottom);

        if (member !== null && member.top < window.innerHeight) {
            return { id, top: member.top, position, member: member.id };
        }

        if (top >= headerBottom) {
            return { id, top, position, member: null };
        }

        partial ??= { id, top, position, member: null };
    }

    return partial;
}

type ShownGroup = { group: NotificationGroup; placement: NotificationGroup };

/**
 * The groups read again, with each one the reader has open kept where it was among them, next to the group it
 * followed (or else preceded): what they are reading doesn't move while it is read again. It is placed, and its day
 * and last-visit markers drawn, as it was when it was shown there, until it is closed and the groups are read again.
 */
function keepOpenInPlace(
    previous: ShownGroup[],
    next: NotificationGroup[],
    open: ReadonlySet<string>,
): ShownGroup[] {
    const before = new Map(
        previous.map((shown, index) => [shown.group.group_id, index]),
    );
    const isHeld = (group: NotificationGroup) =>
        open.has(group.group_id) && before.has(group.group_id);
    const placed: ShownGroup[] = next
        .filter((group) => !isHeld(group))
        .map((group) => ({ group, placement: group }));
    const at = (id: string) =>
        placed.findIndex((shown) => shown.group.group_id === id);

    for (const group of next
        .filter(isHeld)
        .sort((a, b) => before.get(a.group_id)! - before.get(b.group_id)!)) {
        const index = before.get(group.group_id)!;
        const preceding = previous
            .slice(0, index)
            .reverse()
            .find((shown) => at(shown.group.group_id) !== -1);
        const following = previous
            .slice(index + 1)
            .find((shown) => at(shown.group.group_id) !== -1);
        const position = preceding
            ? at(preceding.group.group_id) + 1
            : following
              ? at(following.group.group_id)
              : placed.length;

        placed.splice(position, 0, {
            group,
            placement: previous[index].placement,
        });
    }

    return placed;
}

export default function Index({
    notifications,
    filters,
    readAt,
}: {
    notifications: CursorPaginated<NotificationGroup>;
    filters: Filters;
    readAt: string;
}) {
    const now = useNow();
    const pollRequest = useRef<CancelToken | null>(null);
    const header = useRef<HTMLDivElement>(null);
    const pollAnchor = useRef<PollAnchor | null>(null);
    const [arrivals, setArrivals] = useState(0);
    const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(
        () => new Set(),
    );
    const [placed, setPlaced] = useState(() => ({
        data: notifications.data,
        shown: keepOpenInPlace([], notifications.data, new Set()),
    }));

    if (placed.data !== notifications.data) {
        setPlaced({
            data: notifications.data,
            shown: keepOpenInPlace(
                placed.shown,
                notifications.data,
                openGroups,
            ),
        });
    }

    const shownGroups = placed.shown;
    const setGroupOpen = (groupId: string, isOpen: boolean) =>
        setOpenGroups((current) => {
            const next = new Set(current);

            if (isOpen) {
                next.add(groupId);
            } else {
                next.delete(groupId);
            }

            return next;
        });
    const { auth } = usePage().props;
    const channel = auth.user === null ? null : userChannel(auth.user.id);
    const reloadOptions = backgroundPollOptions(() => ({
        only: ['notifications', 'auth.unreadNotificationsCount'],
        reset: ['notifications'],
        data: {
            cursor: '',
            through: notifications.data.at(-1)?.created_at,
        },
        preserveUrl: true,
        preserveErrors: true,
        onStart: () => {
            pollAnchor.current = firstVisibleGroup(
                header.current,
                shownGroups.map((shown) => shown.group),
            );
        },
        onCancelToken: (token) => {
            pollRequest.current = token;
        },
        onFinish: () => {
            pollRequest.current = null;
        },
    }));
    const { start, stop } = usePoll(30_000, reloadOptions, {
        mode: 'rest',
        background: 'pause',
        autoStart: false,
    });
    const isHearing = useIsListening(channel);
    const pollUnlessHearing = () =>
        channel !== null && isListening(channel) ? stop() : start();

    useEffect(() => {
        if (isHearing) {
            stop();
        } else {
            start();
        }
    }, [isHearing, start, stop]);

    // What the user is notified about changes as it happens, also when something stops being relevant. The loaded
    // groups are read again down to the oldest one shown, like a poll, and a hidden tab waits until it is shown, so
    // nothing arrives where it would be marked read unseen.
    const [pendingTypes, setPendingTypes] = useState<string[] | null>(null);
    const hasMissed = useRef(false);
    const refreshGroups = useRef<(() => void) | null>(null);
    // Settles once the reload does, so the next one waits for it rather than racing it. Changing the filter cancels
    // it, and reads the groups afresh anyway.
    const reloadGroups = useEffectEvent(async (signal: AbortSignal) => {
        if (document.visibilityState !== 'visible' || pendingTypes !== null) {
            hasMissed.current = true;

            return;
        }

        hasMissed.current = false;
        await reloadInBackground(reloadOptions(), signal);
    });
    const channelName = channel?.name ?? null;

    useEffect(() => {
        if (channelName === null) {
            return;
        }

        const controller = new AbortController();
        const refresh = coalesce(() => reloadGroups(controller.signal), 500);
        refreshGroups.current = refresh.request;
        const onVisible = () => {
            if (hasMissed.current) {
                refresh.request();
            }
        };
        const stopListening = listen(
            { name: channelName, type: 'private' },
            { notifications: refresh.request },
            refresh.request,
        );

        document.addEventListener('visibilitychange', onVisible);

        return () => {
            refreshGroups.current = null;
            stopListening();
            refresh.cancel();
            controller.abort();
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [channelName]);
    const filterVisit = useRef(0);
    const selected = filterOptions
        .filter((option) => option.type !== 'all')
        .filter(
            (option) =>
                filters.type === 'all' ||
                filters.type.split(',').includes(option.type),
        )
        .map((option) => option.type);
    const enabled = pendingTypes ?? selected;
    const changeFilters = (types: string[]) => {
        const type =
            types.length === filterOptions.length - 1
                ? 'all'
                : types.join(',') || 'none';
        const visit = ++filterVisit.current;
        setPendingTypes(types);
        stop();
        pollRequest.current?.cancel();
        pollAnchor.current = null;
        setArrivals(0);
        router.visit(index({ query: { type } }), {
            only: ['notifications', 'filters', 'auth'],
            reset: ['notifications'],
            preserveState: true,
            preserveScroll: true,
            onFinish: () => {
                if (visit === filterVisit.current) {
                    setPendingTypes(null);
                    pollUnlessHearing();

                    // What changed while the filter loaded, after it read the groups, is read once it has, with it.
                    if (hasMissed.current) {
                        refreshGroups.current?.();
                    }
                }
            },
        });
    };
    const allEnabled = selected.length === filterOptions.length - 1;
    const active =
        selected.length === 1
            ? filterOptions.find((option) => option.type === selected[0])!
            : filterOptions[0];

    useLayoutEffect(() => {
        const anchor = pollAnchor.current;
        pollAnchor.current = null;
        const group =
            anchor &&
            document.querySelector(`[data-notification-group="${anchor.id}"]`);

        if (!anchor || !group) {
            return;
        }

        const member =
            anchor.member === null
                ? null
                : group.querySelector(
                      `[data-notification-member="${anchor.member}"]`,
                  );

        if (anchor.member === null || member !== null) {
            window.scrollBy(
                0,
                (member ?? group).getBoundingClientRect().top - anchor.top,
            );
        }

        const arrived =
            shownGroups.findIndex(
                (shown) => shown.group.group_id === anchor.id,
            ) - anchor.position;

        if (anchor.position >= 0 && arrived > 0) {
            setArrivals((count) => count + arrived);
        }
    }, [shownGroups]);

    const markRead = useHttp<{ through: string }>({ through: '' });
    const newestAt = notifications.data[0]?.created_at;
    const hasUnread = notifications.data.some(
        (group) => group.unread_count > 0,
    );

    const markReadThrough = useEffectEvent((through: string) => {
        markRead.transform(() => ({ through }));
        void markRead
            .put(NotificationReadAtController.update.url())
            .then(() => {
                router.flushAll();
                router.reload({ only: ['auth.unreadNotificationsCount'] });
            });
    });

    // Only a reader looking at the page acknowledges what it shows: arrivals in a hidden or unfocused tab wait for them.
    useEffect(() => {
        if (newestAt === undefined || !hasUnread) {
            return;
        }

        const acknowledge = () => {
            if (document.visibilityState === 'visible' && document.hasFocus()) {
                stopWaiting();
                markReadThrough(newestAt);
            }
        };
        const stopWaiting = () => {
            window.removeEventListener('focus', acknowledge);
            document.removeEventListener('visibilitychange', acknowledge);
        };

        window.addEventListener('focus', acknowledge);
        document.addEventListener('visibilitychange', acknowledge);
        acknowledge();

        return stopWaiting;
    }, [newestAt, hasUnread]);

    useEffect(() => {
        if (arrivals === 0) {
            return;
        }

        const clearAtTop = () => {
            if (window.scrollY === 0) {
                setArrivals(0);
            }
        };

        window.addEventListener('scroll', clearAtTop, { passive: true });

        return () => window.removeEventListener('scroll', clearAtTop);
    }, [arrivals]);

    return (
        <>
            <Head title="Notifications" />
            <div ref={header} className="sticky top-0 z-10 border-b bg-card">
                <div className="flex h-14 items-center px-4 sm:px-6">
                    <h1 className="font-semibold">Notifications</h1>
                </div>
                <NotificationFilters
                    options={filterOptions.filter(
                        (option) => option.type !== 'all',
                    )}
                    enabled={enabled}
                    onChange={changeFilters}
                />
                {arrivals > 0 && (
                    <div className="pointer-events-none absolute inset-x-0 top-full flex justify-center pt-3">
                        <button
                            type="button"
                            onClick={() => {
                                setArrivals(0);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="pointer-events-auto flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground shadow-[0_4px_14px_-4px_rgb(0_0_0/0.35)] transition-colors hover:bg-primary-hover motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2"
                        >
                            <ArrowUp aria-hidden className="size-4" />
                            <span className="tabular-nums">
                                {arrivals}
                            </span>{' '}
                            {arrivals === 1
                                ? 'new notification'
                                : 'new notifications'}
                        </button>
                    </div>
                )}
            </div>
            {notifications.data.length === 0 ? (
                <div className="px-6 py-16 text-center sm:px-12">
                    <EmptyFeed
                        command={
                            allEnabled
                                ? '$ cat /dev/notifications'
                                : `$ cat /dev/notifications | grep -E '${selected.join('|') || '^$'}'`
                        }
                    >
                        {selected.length === 0
                            ? 'All categories are turned off. Enable a category to see notifications.'
                            : allEnabled || selected.length === 1
                              ? active.empty
                              : 'No notifications in the selected categories yet.'}
                        {!allEnabled && (
                            <button
                                type="button"
                                onClick={() =>
                                    changeFilters(
                                        filterOptions
                                            .filter(
                                                (option) =>
                                                    option.type !== 'all',
                                            )
                                            .map((option) => option.type),
                                    )
                                }
                                className="mx-auto mt-3 block text-primary hover:underline"
                            >
                                Show all notifications
                            </button>
                        )}
                    </EmptyFeed>
                </div>
            ) : (
                <GraphCanvas>
                    <InfiniteScroll
                        data="notifications"
                        onlyNext
                        preserveUrl
                        loading={
                            <div
                                role="status"
                                aria-label="Loading more notifications"
                                className="animate-in opacity-0 delay-300 fill-mode-forwards fade-in"
                            >
                                <NotificationSkeleton hasPrevious />
                                <NotificationSkeleton hasPrevious />
                            </div>
                        }
                    >
                        {shownGroups.map(
                            ({ group: notification, placement }, position) => {
                                const previous =
                                    shownGroups[position - 1]?.placement;
                                const next =
                                    shownGroups[position + 1]?.placement;
                                const isNew = isNewSince(notification, readAt);
                                const isPlacedNew = isNewSince(
                                    placement,
                                    readAt,
                                );
                                const beforeLastVisit =
                                    isPlacedNew &&
                                    next &&
                                    !isNewSince(next, readAt);
                                const startsDay =
                                    !previous ||
                                    localDayKey(previous.created_at) !==
                                        localDayKey(placement.created_at);

                                return (
                                    <Fragment key={notification.group_id}>
                                        {previous &&
                                            isNewSince(previous, readAt) &&
                                            !isPlacedNew && <LastVisitMarker />}
                                        {startsDay && (
                                            <DayMarker
                                                label={formatDayLabel(
                                                    placement.created_at,
                                                    now,
                                                )}
                                            />
                                        )}
                                        <NotificationGroupItem
                                            key={
                                                filters.type +
                                                '-' +
                                                notification.group_id
                                            }
                                            notification={notification}
                                            type={filters.type}
                                            readAt={readAt}
                                            isNew={isNew}
                                            withoutBottomBorder={Boolean(
                                                beforeLastVisit,
                                            )}
                                            onOpenChange={(isOpen) =>
                                                setGroupOpen(
                                                    notification.group_id,
                                                    isOpen,
                                                )
                                            }
                                        />
                                    </Fragment>
                                );
                            },
                        )}
                    </InfiniteScroll>
                    {notifications.next_cursor === null && (
                        <div className="flex">
                            <GraphRail
                                lane={authorLaneColor(
                                    notifications.data.at(-1)!.actor,
                                )}
                                variant="root"
                                hasTail={false}
                            />
                            <p className="pt-[1.3rem] pr-4 pb-10 text-sm text-muted-foreground">
                                That's the oldest notification. There's nothing
                                before it.
                            </p>
                        </div>
                    )}
                </GraphCanvas>
            )}
        </>
    );
}

function DayMarker({ label }: { label: string }) {
    return (
        <div className="flex">
            <RailSegment />
            <div className="flex flex-1 items-center border-b py-2 pr-4">
                <h2 className="font-mono text-xs text-muted-foreground">
                    {label}
                </h2>
            </div>
        </div>
    );
}

function LastVisitMarker() {
    return (
        <div
            role="separator"
            aria-label="Notifications above are new since your last visit"
            className="my-3 flex bg-muted/40"
        >
            <RailSegment />
            <div className="flex flex-1 items-center py-4 pr-4">
                <span className="font-mono text-xs font-semibold text-muted-foreground">
                    HEAD@{'{last visit}'}
                </span>
            </div>
        </div>
    );
}

function NotificationSkeleton({ hasPrevious }: { hasPrevious: boolean }) {
    return (
        <div aria-hidden className="flex">
            <GraphRail
                lane="var(--rail)"
                previousLane={hasPrevious ? 'var(--rail)' : undefined}
                node={
                    <span className="size-9 rounded-full border-4 border-card bg-muted motion-safe:animate-pulse" />
                }
            />
            <div className="min-w-0 flex-1 border-b py-3 pr-4 motion-safe:animate-pulse">
                <div className="flex h-10 items-center">
                    <span className="size-8 rounded-full bg-muted" />
                </div>
                <span className="mt-[9px] mb-[7px] block h-3 w-1/2 rounded bg-muted" />
                <span className="my-[7px] block h-3 w-4/5 rounded bg-muted" />
            </div>
        </div>
    );
}

function groupNoun(notification: NotificationGroup): string {
    if (notification.type === 'followed') {
        return 'followers';
    }

    if (notification.type === 'live_started') {
        return 'live alerts';
    }

    if (notification.type === 'starred') {
        return 'stars';
    }

    return 'updates';
}

function NotificationGroupItem({
    notification,
    type,
    readAt,
    isNew,
    withoutBottomBorder,
    onOpenChange,
}: {
    notification: NotificationGroup;
    type: Filters['type'];
    readAt: string;
    isNew: boolean;
    withoutBottomBorder: boolean;
    onOpenChange?: (isOpen: boolean) => void;
}) {
    const [open, setOpen] = useState(false);
    // Who the summary names while the reader has it open, so it doesn't re-wrap under them as others join: still
    // one of its latest members, or the latest again once they no longer are.
    const [lead, setLead] = useState<NotificationGroup['actor'] | null>(null);
    const isLeading =
        open &&
        lead !== null &&
        notification.actors.some((actor) => actor.id === lead.id);
    const summarized =
        isLeading && lead !== null
            ? {
                  ...notification,
                  actor: lead,
                  actors: [
                      lead,
                      ...notification.actors.filter(
                          (actor) => actor.id !== lead.id,
                      ),
                  ],
              }
            : notification;
    const toggle = () => {
        setLead(open ? null : notification.actor);
        setOpen(!open);
        onOpenChange?.(!open);
    };
    const reportClosed = useEffectEvent(() => onOpenChange?.(false));

    // A group gone from the page, as after changing the filter, is no longer open there.
    useEffect(() => {
        if (!open) {
            return;
        }

        return () => reportClosed();
    }, [open]);
    const [items, setItems] = useState<Notification[]>([]);
    const [cursor, setCursor] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [isSlow, setIsSlow] = useState(false);
    const [failed, setFailed] = useState(false);
    const id = useId();
    const grouped = notification.event_count > 1;
    const noun = groupNoun(notification);

    // Members read again are put in place without moving the one the reader is at.
    const listRef = useRef<HTMLUListElement>(null);
    const membersAnchor = useRef<{ id: string; top: number } | null>(null);
    // Only the latest read of the group's members counts, so an older one coming back late never replaces it.
    const generation = useRef(0);
    // A change heard while the members load waits for that load, which may have been read before it.
    const isDirty = useRef(false);

    // The groups being read again while this one is open, as when something in it is no longer relevant, reads again
    // what it showed: as many as were loaded, from the start, even when its counts stayed the same.
    const reloadOpen = useEffectEvent(async () => {
        // Closed, the members loaded are let go, and opening again reads them afresh.
        if (!open) {
            generation.current++;
            isDirty.current = false;
            setItems([]);
            setCursor(null);

            return;
        }

        // Including the first load, which may have read the members before the change.
        if (loading) {
            isDirty.current = true;

            return;
        }

        if (items.length === 0) {
            return;
        }

        isDirty.current = false;
        const current = ++generation.current;
        let loaded: Notification[] = [];
        let next: string | null = null;

        try {
            do {
                const response = await fetch(
                    groupShow(notification, { query: { type, cursor: next } })
                        .url,
                    { headers: { Accept: 'application/json' } },
                );

                if (!response.ok) {
                    return;
                }

                const page =
                    (await response.json()) as CursorPaginated<Notification>;
                loaded = [...loaded, ...page.data];
                next = page.next_cursor;
            } while (next !== null && loaded.length < items.length);
        } catch {
            return;
        }

        if (current === generation.current) {
            const list = listRef.current;
            membersAnchor.current =
                list === null ? null : firstVisibleMember(list, 0);
            setItems(loaded);
            setCursor(next);
        }
    });

    useLayoutEffect(() => {
        const anchor = membersAnchor.current;
        membersAnchor.current = null;
        const member =
            anchor &&
            listRef.current?.querySelector(
                `[data-notification-member="${anchor.id}"]`,
            );

        if (anchor && member) {
            window.scrollBy(0, member.getBoundingClientRect().top - anchor.top);
        }
    }, [items]);
    const shown = useRef(notification);

    useEffect(() => {
        if (shown.current !== notification) {
            shown.current = notification;
            void reloadOpen();
        }
    }, [notification]);

    useEffect(() => {
        if (!loading && isDirty.current) {
            void reloadOpen();
        }
    }, [loading]);

    const load = async (next: string | null = null) => {
        const current = ++generation.current;
        setLoading(true);
        setFailed(false);
        const slow = window.setTimeout(() => setIsSlow(true), 300);
        try {
            const response = await fetch(
                groupShow(notification, { query: { type, cursor: next } }).url,
                { headers: { Accept: 'application/json' } },
            );
            if (!response.ok) throw new Error('Unable to load activity');
            const data =
                (await response.json()) as CursorPaginated<Notification>;
            if (current !== generation.current) return;
            setItems((previous) =>
                next ? [...previous, ...data.data] : data.data,
            );
            setCursor(data.next_cursor);
        } catch {
            setFailed(true);
        } finally {
            window.clearTimeout(slow);
            setIsSlow(false);
            setLoading(false);
        }
    };

    return (
        <article
            data-notification-group={notification.group_id}
            className="isolate transition-colors has-[[data-notification-link]:focus-visible]:bg-accent/50 has-[[data-notification-link]:hover]:bg-accent/40"
        >
            <NotificationContent
                notification={summarized}
                isNew={isNew}
                withoutBottomBorder={withoutBottomBorder}
                graph={{
                    id: notification.group_id,
                    endId: `${notification.group_id}:end`,
                }}
                summary
            >
                {grouped && (
                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={id}
                        onClick={() => {
                            toggle();
                            if (!open && items.length === 0) void load();
                        }}
                        className="mt-1.5 -ml-2 flex items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-medium text-primary transition-colors hover:bg-primary-soft"
                    >
                        <ChevronDown
                            aria-hidden
                            className={cn(
                                'size-4 transition-transform motion-reduce:transition-none',
                                { '-rotate-90': !open },
                            )}
                        />
                        <span className="grid">
                            <span
                                className={cn(
                                    'col-start-1 row-start-1 tabular-nums',
                                    { invisible: open },
                                )}
                                title={exactCountTitle(
                                    notification.event_count,
                                )}
                            >
                                {formatCount(notification.event_count)} {noun}
                            </span>
                            <span
                                className={cn('col-start-1 row-start-1', {
                                    invisible: !open,
                                })}
                            >
                                Hide {noun}
                            </span>
                        </span>
                    </button>
                )}
                {open && (
                    <div id={id} className="relative mt-2">
                        <span
                            aria-hidden
                            className="absolute top-0 bottom-2 left-3.5 border-l border-rail"
                        />
                        <ul ref={listRef}>
                            {items.map((item) => (
                                <li
                                    key={item.id}
                                    data-notification-member={item.id}
                                    className="py-2 pl-8"
                                >
                                    <NotificationContent
                                        notification={item}
                                        isNew={isNewSince(item, readAt)}
                                    />
                                </li>
                            ))}
                            {isSlow &&
                                Array.from(
                                    {
                                        length: Math.min(
                                            notification.event_count -
                                                items.length,
                                            3,
                                        ),
                                    },
                                    (_, row) => (
                                        <li
                                            key={row}
                                            aria-hidden
                                            className="flex h-11 items-center gap-2.5 pl-8 motion-safe:animate-pulse"
                                        >
                                            <span className="size-7 rounded-full bg-muted" />
                                            <span className="h-3 w-2/5 rounded bg-muted" />
                                        </li>
                                    ),
                                )}
                        </ul>
                        {loading && (
                            <p role="status" className="sr-only">
                                Loading {noun}…
                            </p>
                        )}
                        {failed && (
                            <div
                                role="alert"
                                className="flex flex-wrap items-center gap-3 py-2 pl-8"
                            >
                                <p className="font-mono text-[13px] text-muted-foreground">
                                    fatal: could not load {noun}
                                </p>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void load(cursor)}
                                >
                                    Try again
                                </Button>
                            </div>
                        )}
                        {!loading && !failed && cursor && (
                            <button
                                type="button"
                                onClick={() => void load(cursor)}
                                className="mt-1 ml-6 flex items-center rounded-md px-2 py-0.5 text-[13px] font-medium text-primary transition-colors hover:bg-primary-soft"
                            >
                                Show older {noun}
                            </button>
                        )}
                    </div>
                )}
            </NotificationContent>
        </article>
    );
}

function OwnCommitExcerpt({ segments }: { segments: BodySegment[] }) {
    return (
        <div className="mt-2 rounded-lg border px-3 py-2 text-muted-foreground">
            <CommitBodyExcerpt segments={segments} className="max-h-[73px]" />
        </div>
    );
}

/**
 * A quote always quotes the recipient's own commit, or their organization's, so it shows like the other commits of
 * theirs here, or as the usual tombstone once deleted.
 */
function QuotedOwnCommit({
    commit,
}: {
    commit: Pick<Commit, 'body_segments' | 'deleted_at'> | DeletedCommit | null;
}) {
    if (commit === null || isDeleted(commit)) {
        return <QuotedCommit commit={commit} />;
    }

    return <OwnCommitExcerpt segments={commit.body_segments} />;
}

export function ActorAvatar({
    user,
    anchor,
    className,
    linked = false,
}: {
    user: Actor;
    anchor: RefObject<HTMLSpanElement | null>;
    className?: string;
    linked?: boolean;
}) {
    const avatar = <AuthorAvatar author={user} className={className} />;

    return (
        <UserPreview
            user={user}
            anchor={anchor}
            className="flex shrink-0 self-start"
        >
            <span ref={anchor} className="flex">
                {linked ? (
                    <Link
                        prefetch
                        href={show(user)}
                        tabIndex={-1}
                        aria-hidden
                        className={cn(
                            'flex',
                            user.type === 'organization'
                                ? 'rounded-md'
                                : 'rounded-full',
                        )}
                    >
                        {avatar}
                    </Link>
                ) : (
                    avatar
                )}
            </span>
        </UserPreview>
    );
}

export function NotificationContent({
    notification,
    summary = false,
    isNew = false,
    withoutBottomBorder = false,
    graph,
    children,
}: {
    notification: Notification | NotificationGroup;
    summary?: boolean;
    isNew?: boolean;
    withoutBottomBorder?: boolean;
    /** The notification's node and end dot in a graph canvas. */
    graph?: { id: string; endId: string };
    children?: ReactNode;
}) {
    const now = useNow();
    const { user } = useUser();
    const actorRef = useRef<HTMLSpanElement>(null);
    const { actor } = notification;
    const liveUrl =
        notification.type === 'live_started' && actor.type === 'user'
            ? (actor.live?.url ?? null)
            : null;
    const actors =
        summary && 'actors' in notification ? notification.actors : [actor];
    const actorsCount =
        summary && 'actors_count' in notification
            ? notification.actors_count
            : 1;
    const otherActors =
        notification.type === 'followed' || notification.type === 'starred'
            ? actorsCount - 1
            : 0;
    // Two people are both named; "and N others" is kept for three or more.
    const secondActor =
        otherActors === 1 && actors[1]?.id !== actor.id ? actors[1] : undefined;
    const grouped =
        summary &&
        (actorsCount > 1 ||
            ('event_count' in notification && notification.event_count > 1));
    const moderation =
        notification.type === 'approved' ||
        notification.type === 'rejected' ||
        notification.type === 'timed_out';
    const isOwnCommit =
        notification.type === 'starred' ||
        notification.type === 'approved' ||
        notification.type === 'rejected';
    const timeout =
        notification.type === 'timed_out' ? notification.timeout : null;
    const starredImages =
        notification.type === 'starred'
            ? (notification.commit.images ?? [])
            : [];
    const isImageOnly =
        starredImages.length > 0 &&
        notification.commit?.body_segments.length === 0;
    const isActorActivity =
        notification.type === 'live_started' ||
        notification.type === 'replied' ||
        notification.type === 'quoted' ||
        notification.type === 'mentioned' ||
        notification.type === 'first_commit';
    const level = notification.type === 'leveled_up' ? notification : null;
    const Icon = {
        followed: UserPlus,
        live_started: Radio,
        leveled_up: ChevronsUp,
        replied: MessageSquareReply,
        quoted: Quote,
        starred: Star,
        mentioned: AtSign,
        first_commit: GitCommitVertical,
        approved: Check,
        rejected: X,
        timed_out: Hourglass,
    }[notification.type];
    const icon = (
        <Icon
            className={cn('size-4 shrink-0', {
                'text-muted-foreground': moderation,
                'fill-current': notification.type === 'starred',
            })}
            style={moderation ? undefined : { color: authorLaneColor(actor) }}
            aria-hidden
        />
    );
    const href =
        notification.type === 'followed' ||
        notification.type === 'live_started' ||
        notification.type === 'timed_out' ||
        notification.type === 'leveled_up' ||
        (!summary && notification.type === 'starred')
            ? show(actor)
            : CommitController.show({
                  profile: isOwnCommit
                      ? (notification.organization ?? user)
                      : actor,
                  commit: notification.commit,
              });
    // Expanded live-alert members use the same destination as the group row.
    const activityLink = (
        children: ReactNode,
        className?: string,
        tabIndex?: number,
    ) =>
        liveUrl === null ? (
            tabIndex === undefined ? (
                <Link prefetch href={href} className={className}>
                    {children}
                </Link>
            ) : (
                <Link
                    href={href}
                    prefetch
                    tabIndex={tabIndex}
                    className={className}
                >
                    {children}
                </Link>
            )
        ) : (
            <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={className}
                tabIndex={tabIndex}
            >
                {children}
            </a>
        );
    const time = (
        <time
            dateTime={notification.created_at}
            title={formatFullDateTime(notification.created_at)}
            className="ml-auto min-w-[3ch] shrink-0 text-right font-mono text-[13px] text-muted-foreground"
        >
            {formatRelativeTime(notification.created_at, now)}
        </time>
    );
    // A member hears about the organization's commits and mentions as the organization's, not their own.
    const organization = notification.organization;
    const whose = organization ? `@${organization.handle}'s` : 'your';
    const action = {
        followed: 'followed you',
        live_started: 'went live',
        replied: `replied to ${whose} commit`,
        quoted: `quoted ${whose} commit`,
        starred: isImageOnly
            ? `starred ${whose} ${starredImages.length === 1 ? 'image' : 'images'}`
            : `starred ${whose} commit`,
        mentioned: organization
            ? `mentioned @${organization.handle}`
            : 'mentioned you',
        first_commit: 'made their first commit',
        approved: `${organization ? whose : 'Your'} commit was approved`,
        rejected: `${organization ? whose : 'Your'} commit was rejected`,
        timed_out: 'You were put in timeout',
        leveled_up: level && `You reached level ${level.level}: ${level.rank}`,
    }[notification.type];
    const excerpt =
        notification.type === 'followed' ||
        notification.type === 'live_started' ||
        isImageOnly ? null : notification.type === 'leveled_up' ? (
            <p className="mt-1 text-sm text-muted-foreground">
                {notification.rank_description}
            </p>
        ) : timeout ? (
            <div className="mt-1 space-y-1 text-sm text-muted-foreground">
                <p>
                    Reason:{' '}
                    <span className="text-foreground">{timeout.reason}</span>
                    {' · '}Duration:{' '}
                    <span className="text-foreground">{timeout.duration}</span>
                </p>
                <p>Posting resumes {formatFullDateTime(timeout.ends_at)}.</p>
            </div>
        ) : notification.type === 'starred' ||
          notification.type === 'approved' ||
          notification.type === 'rejected' ? (
            <OwnCommitExcerpt segments={notification.commit.body_segments} />
        ) : (
            <CommitBodyExcerpt
                segments={notification.commit?.body_segments ?? []}
                className="mt-1 max-h-40"
            />
        );
    const quote = notification.type === 'quoted' &&
        notification.commit.quoted_commit !== undefined && (
            <QuotedOwnCommit commit={notification.commit.quoted_commit} />
        );
    const reason = notification.type === 'rejected' && (
        <div className="mt-2 text-sm text-muted-foreground">
            {notification.reason && (
                <p className="wrap-anywhere whitespace-pre-wrap text-foreground">
                    <span className="font-mono text-[13px] text-muted-foreground">
                        reason:
                    </span>{' '}
                    {notification.reason}
                </p>
            )}
            <p className="mt-1">
                {organization
                    ? `Only @${organization.handle}'s members can see this update and its rejected commit.`
                    : 'Only you can see this update and your rejected commit.'}
            </p>
        </div>
    );

    if (!summary && isActorActivity) {
        return (
            <div className="flex min-w-0 gap-2.5">
                <ActorAvatar
                    user={actor}
                    anchor={actorRef}
                    className="size-7"
                    linked
                />
                <div className="min-w-0 flex-1">
                    <div className="flex h-7 items-center gap-1.5 text-[15px]">
                        <UserPreview
                            user={actor}
                            anchor={actorRef}
                            className="relative z-10 flex min-w-0 items-center"
                        >
                            <Link
                                prefetch
                                href={show(actor)}
                                className="flex min-w-0 items-center gap-1.5 rounded-md outline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                <span
                                    className="truncate font-semibold"
                                    title={actor.name}
                                >
                                    {actor.name}
                                </span>
                                <span
                                    className="hidden shrink-4 truncate font-mono text-[13px] text-muted-foreground sm:inline"
                                    title={`@${actor.handle}`}
                                >
                                    @{actor.handle}
                                </span>
                            </Link>
                        </UserPreview>
                        <span className="sr-only">
                            {isNew && 'New. '}
                            {action}
                        </span>
                        {activityLink(
                            <>
                                {icon}
                                {time}
                            </>,
                            'ml-auto flex shrink-0 items-center gap-2 rounded-md pl-2 outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring',
                        )}
                    </div>
                    {excerpt !== null && activityLink(excerpt, 'block', -1)}
                </div>
            </div>
        );
    }

    if (!summary) {
        return (
            <div className="flex items-start gap-3">
                <Link
                    prefetch
                    href={href}
                    className="flex min-w-0 flex-1 gap-2.5 rounded-md outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
                >
                    <ActorAvatar
                        user={actor}
                        anchor={actorRef}
                        className="size-7"
                    />
                    <div className="min-w-0 flex-1">
                        <div className="flex h-7 items-center gap-1.5 text-[15px]">
                            <UserPreview
                                user={actor}
                                anchor={actorRef}
                                className="relative z-10 flex min-w-0 items-center gap-1.5"
                            >
                                <span
                                    className="truncate font-semibold"
                                    title={actor.name}
                                >
                                    {actor.name}
                                </span>
                                <span
                                    className="hidden shrink-4 truncate font-mono text-[13px] text-muted-foreground sm:inline"
                                    title={`@${actor.handle}`}
                                >
                                    @{actor.handle}
                                </span>
                            </UserPreview>
                            <span className="sr-only">
                                {isNew && 'New. '}
                                {action}
                            </span>
                            <span className="ml-auto flex shrink-0 items-center gap-2 pl-2">
                                {notification.type !== 'followed' && icon}
                                {time}
                            </span>
                        </div>
                        {notification.type !== 'starred' && excerpt}
                    </div>
                </Link>
                {notification.type === 'followed' && actor.type === 'user' && (
                    <FollowIconButton
                        user={actor}
                        isFollowing={actor.is_followed}
                        followsYou
                    />
                )}
            </div>
        );
    }

    const actorLinks = (
        <>
            <Link
                prefetch
                href={show(actor)}
                className="relative z-10 truncate font-semibold hover:underline"
                title={actor.name}
            >
                {actor.name}
            </Link>
            <Link
                prefetch
                href={show(actor)}
                tabIndex={-1}
                className="relative z-10 shrink-4 truncate font-mono text-[13px] text-muted-foreground"
                title={`@${actor.handle}`}
            >
                @{actor.handle}
            </Link>
        </>
    );

    const rowLink = liveUrl ? (
        <a
            href={liveUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-notification-link
            data-test="live-notification-link"
            className="after:absolute after:inset-0 after:z-[1] after:rounded-md after:outline-offset-4 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring"
        >
            {action}
        </a>
    ) : (
        <Link
            prefetch
            href={href}
            data-notification-link
            className="after:absolute after:inset-0 after:z-[1] after:rounded-md after:outline-offset-4 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring"
        >
            {action}
        </Link>
    );

    return (
        <div className="flex">
            <GraphRail
                lane={authorLaneColor(actor)}
                endsWithDot
                graph={graph}
                nodePosition={isActorActivity ? 'author' : 'top'}
                node={
                    isActorActivity ? (
                        <span
                            className={cn(
                                'flex bg-card',
                                actor.type === 'organization'
                                    ? 'rounded-lg'
                                    : 'rounded-full',
                            )}
                        >
                            <span
                                className={cn(
                                    'flex border-2 border-(--lane) p-0.5 transition-colors',
                                    actor.type === 'organization'
                                        ? 'rounded-lg'
                                        : 'rounded-full',
                                )}
                            >
                                {grouped ? (
                                    <AuthorAvatar
                                        author={actor}
                                        className="size-10"
                                    />
                                ) : (
                                    <ActorAvatar
                                        user={actor}
                                        anchor={actorRef}
                                        className="size-10"
                                        linked
                                    />
                                )}
                            </span>
                        </span>
                    ) : (
                        <span className="flex size-9 items-center justify-center rounded-full border-2 border-(--lane) bg-card transition-colors">
                            {icon}
                        </span>
                    )
                }
            />
            <div
                className={cn('min-w-0 flex-1 py-3 pr-4', {
                    'border-b': !withoutBottomBorder,
                })}
            >
                <div className="flex items-start gap-3">
                    <div className="relative isolate min-w-0 flex-1">
                        {isActorActivity ? (
                            <>
                                <div className="flex items-baseline gap-1.5 text-[15px]">
                                    {isNew && (
                                        <span className="sr-only">New. </span>
                                    )}
                                    {grouped ? (
                                        actorLinks
                                    ) : (
                                        <UserPreview
                                            user={actor}
                                            anchor={actorRef}
                                            className="relative z-10 flex min-w-0 items-baseline gap-1.5"
                                        >
                                            {actorLinks}
                                        </UserPreview>
                                    )}
                                    {time}
                                </div>
                                <p className="text-sm text-muted-foreground first-letter:uppercase">
                                    {rowLink}
                                </p>
                            </>
                        ) : (
                            <>
                                <div className="flex h-10 items-center gap-2">
                                    {level ? (
                                        <span
                                            className="rounded-md border px-2 py-0.5 font-mono text-xs font-medium"
                                            style={{
                                                borderColor: `${authorLaneColor(actor)}40`,
                                                backgroundColor: `${authorLaneColor(actor)}15`,
                                                color: authorLaneColor(actor),
                                            }}
                                            data-test="level-chip"
                                        >
                                            Lv. {level.level} · {level.rank}
                                        </span>
                                    ) : moderation ? (
                                        <span
                                            className={cn(
                                                'rounded-sm px-2 py-0.5 font-mono text-xs',
                                                notification.type === 'rejected'
                                                    ? 'bg-destructive/10 text-destructive'
                                                    : 'bg-muted text-muted-foreground',
                                            )}
                                        >
                                            {notification.type}
                                        </span>
                                    ) : !grouped ? (
                                        <span className="relative z-10 flex">
                                            <ActorAvatar
                                                user={actor}
                                                anchor={actorRef}
                                                className="size-8 ring-2 ring-card"
                                                linked={
                                                    notification.type !==
                                                    'followed'
                                                }
                                            />
                                        </span>
                                    ) : (
                                        <span
                                            className="isolate flex -space-x-2"
                                            aria-hidden
                                        >
                                            {actors.map((stacked, position) => (
                                                <AuthorAvatar
                                                    key={position}
                                                    author={stacked}
                                                    className="relative size-8 ring-2 ring-card"
                                                    style={{
                                                        zIndex:
                                                            actors.length -
                                                            position,
                                                    }}
                                                />
                                            ))}
                                            {actorsCount > actors.length && (
                                                <span
                                                    className="relative flex h-8 min-w-8 items-center justify-center rounded-full bg-muted px-1.5 font-mono text-xs text-muted-foreground ring-2 ring-card"
                                                    title={exactCountTitle(
                                                        actorsCount -
                                                            actors.length,
                                                    )}
                                                >
                                                    +
                                                    {formatCount(
                                                        actorsCount -
                                                            actors.length,
                                                    )}
                                                </span>
                                            )}
                                        </span>
                                    )}
                                    {time}
                                </div>
                                <div className="mt-1 flex items-center gap-3">
                                    <p className="min-w-0 flex-1 text-[15px] wrap-anywhere">
                                        {isNew && (
                                            <span className="sr-only">
                                                New.{' '}
                                            </span>
                                        )}
                                        {!moderation &&
                                            !level &&
                                            (grouped ? (
                                                <>
                                                    <Link
                                                        prefetch
                                                        href={show(actor)}
                                                        className="relative z-10 inline-block max-w-full truncate align-bottom font-semibold hover:underline"
                                                        title={actor.name}
                                                    >
                                                        {actor.name}
                                                    </Link>{' '}
                                                    {secondActor ? (
                                                        <>
                                                            and{' '}
                                                            <Link
                                                                prefetch
                                                                href={show(
                                                                    secondActor,
                                                                )}
                                                                className="relative z-10 inline-block max-w-full truncate align-bottom font-semibold hover:underline"
                                                                title={
                                                                    secondActor.name
                                                                }
                                                            >
                                                                {
                                                                    secondActor.name
                                                                }
                                                            </Link>{' '}
                                                        </>
                                                    ) : (
                                                        otherActors > 0 && (
                                                            <span
                                                                className="tabular-nums"
                                                                title={exactCountTitle(
                                                                    otherActors,
                                                                )}
                                                            >
                                                                {`and ${formatCount(otherActors)} ${otherActors === 1 ? 'other' : 'others'} `}
                                                            </span>
                                                        )
                                                    )}
                                                </>
                                            ) : (
                                                <>
                                                    <UserPreview
                                                        user={actor}
                                                        anchor={actorRef}
                                                        className="relative z-10"
                                                    >
                                                        <Link
                                                            prefetch
                                                            href={show(actor)}
                                                            className="relative z-10 inline-block max-w-full truncate align-bottom font-semibold hover:underline"
                                                            title={actor.name}
                                                        >
                                                            {actor.name}
                                                        </Link>{' '}
                                                        <Link
                                                            prefetch
                                                            href={show(actor)}
                                                            tabIndex={-1}
                                                            className="relative z-10 inline-block max-w-full truncate align-bottom font-mono text-[13px] text-muted-foreground"
                                                            title={`@${actor.handle}`}
                                                        >
                                                            @{actor.handle}
                                                        </Link>
                                                    </UserPreview>{' '}
                                                </>
                                            ))}
                                        {rowLink}
                                        {(moderation || level) && '.'}
                                    </p>
                                    {starredImages[0] && (
                                        <img
                                            src={starredImages[0].url}
                                            alt=""
                                            loading="lazy"
                                            onError={(event) =>
                                                replaceFailedImage(
                                                    event.currentTarget,
                                                )
                                            }
                                            className="size-10 shrink-0 rounded-md border bg-muted object-cover"
                                        />
                                    )}
                                </div>
                            </>
                        )}
                        {excerpt}
                        {quote}
                        {reason}
                    </div>
                    {notification.type === 'followed' &&
                        actorsCount === 1 &&
                        actor.type === 'user' && (
                            <span className="flex h-10 items-center">
                                <FollowIconButton
                                    user={actor}
                                    isFollowing={actor.is_followed}
                                    followsYou
                                />
                            </span>
                        )}
                </div>
                {children}
            </div>
        </div>
    );
}

Index.layout = AppLayout;
