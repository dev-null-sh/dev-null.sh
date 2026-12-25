import { usePage } from '@inertiajs/react';
import { ArrowUpRight } from 'lucide-react';
import { LiveAvatarMarker } from '@/components/live-stream-card';
import { UserAvatar } from '@/components/user-avatar';
import { useListedLiveStreams } from '@/hooks/use-live-stream';
import { formatClockTime, laneColor } from '@/lib/utils';

/** The side column has room for a handful; the Orbit Rail on the logs shows everyone. */
const limit = 5;

/**
 * The aside's "Live now" list: the five streams ending soonest, in the order the server sends them. Log pages leave it
 * out because the Orbit Rail above the feed already shows the same people.
 */
export function LiveFollowing() {
    const { component, props, url } = usePage();
    const listed = useListedLiveStreams(props.liveFollowing ?? [], url).slice(
        0,
        limit,
    );

    if (component === 'log/show' || listed.length === 0) return null;

    return (
        <section
            aria-labelledby="aside-live-following"
            className="-mt-4 rounded-lg border bg-card p-3"
            data-test="live-following"
        >
            <h2
                id="aside-live-following"
                className="mb-1.5 flex items-center justify-between text-sm font-semibold"
            >
                Live now
            </h2>
            <ul className="space-y-0.5">
                {listed.map(({ user, live }) => (
                    <li key={user.id}>
                        {live ? (
                            <a
                                href={live.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group -mx-2 flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
                                aria-label={
                                    live.ends_at
                                        ? `Watch ${user.name} live until ${formatClockTime(live.ends_at)}`
                                        : `Watch ${user.name} live`
                                }
                            >
                                {/* The live ring and its gap hang over the row's spacing, so a live row is as tall as any other. */}
                                <span className="relative -mx-1 -mt-1 mb-0.5 flex shrink-0 rounded-full p-1">
                                    <UserAvatar
                                        user={user}
                                        className="size-7"
                                    />
                                    <LiveAvatarMarker
                                        laneColor={laneColor(user.lane)}
                                        className="px-1 text-[8px] leading-3"
                                    />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold">
                                        {user.name}
                                    </span>
                                    <span className="block truncate font-mono text-xs text-muted-foreground tabular-nums">
                                        @{user.handle}
                                        {live.ends_at &&
                                            ` · until ${formatClockTime(live.ends_at)}`}
                                    </span>
                                </span>
                                <ArrowUpRight
                                    aria-hidden
                                    className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                                />
                            </a>
                        ) : (
                            // Ended while the page is open: it stays, in place, until the next page.
                            <div className="-mx-2 flex items-center gap-2.5 px-2 py-2 text-muted-foreground">
                                <span className="-mx-1 -mt-1 mb-0.5 flex shrink-0 p-1">
                                    <UserAvatar
                                        user={user}
                                        className="size-7"
                                    />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold">
                                        {user.name}
                                    </span>
                                    <span className="block truncate font-mono text-xs">
                                        @{user.handle} · stream ended
                                    </span>
                                </span>
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
