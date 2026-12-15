import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNow } from '@/hooks/use-now';
import {
    currentLiveStream,
    liveStreamsVersion,
    subscribeToLiveStreams,
    watchLiveStream,
} from '@/lib/live-streams';
import type { LiveStream } from '@/types';

/**
 * Re-renders when any shown person's stream is heard to start or end.
 */
export function useLiveStreamsVersion(): number {
    return useSyncExternalStore(
        subscribeToLiveStreams,
        liveStreamsVersion,
        () => 0,
    );
}

/**
 * The stream the person is on right now, wherever they show: live as soon as they go live, and no longer once the
 * stream ends or runs out. Organizations never stream.
 */
export function useLiveStream(
    user: { id?: string; live?: LiveStream | null } | null | undefined,
): LiveStream | null {
    const id = user?.id;
    const now = useNow();

    useLiveStreamsVersion();
    useEffect(() => (id === undefined ? undefined : watchLiveStream(id)), [id]);

    return id === undefined ? null : currentLiveStream(id, user?.live, now);
}

/** The most a rail lists, as many as the server reads into `liveFollowing`: joins never take it past them. */
const railLimit = 24;

/**
 * The people a live list shows: those live when the page opened, for as long as it stays open, so nobody leaving
 * moves what is around it while it is read. Each one's stream stays current, and the next page lists whoever is live
 * by then. With `addsJoining`, someone who goes live meanwhile joins at the end, where nobody listed moves, as on a
 * rail, while it has room; otherwise they wait for the next page too.
 */
export function useListedLiveStreams<
    T extends { id: string; live?: LiveStream | null },
>(
    users: T[],
    pageUrl: string,
    { addsJoining = false }: { addsJoining?: boolean } = {},
): { user: T; live: LiveStream | null }[] {
    const now = useNow();
    const [listed, setListed] = useState<{ url: string; users: T[] } | null>(
        null,
    );
    const isLive = (user: T) =>
        currentLiveStream(user.id, user.live, now) !== null;
    const unlisted =
        listed?.url === pageUrl && addsJoining
            ? users.filter(
                  (user) => !listed.users.some((shown) => shown.id === user.id),
              )
            : [];
    const room = railLimit - (listed?.users.length ?? 0);
    const joining = unlisted.filter(isLive).slice(0, Math.max(0, room));
    const shown =
        listed?.url === pageUrl
            ? [...listed.users, ...joining]
            : users.filter(isLive);

    if (listed?.url !== pageUrl || joining.length > 0) {
        setListed({ url: pageUrl, users: shown });
    }

    useLiveStreamsVersion();
    // While there is room, whoever the prop reads again as live but this tab last heard was not is asked again: what
    // was heard may be older than the prop, from a preview closed since, which stopped listening.
    const asked =
        joining.length < room
            ? unlisted.filter(
                  (user) => user.live != null && !joining.includes(user),
              )
            : [];
    const ids = [...shown, ...asked].map((user) => user.id).join(' ');
    useEffect(() => {
        const stops =
            ids === '' ? [] : ids.split(' ').map((id) => watchLiveStream(id));

        return () => stops.forEach((stop) => stop());
    }, [ids]);

    return shown.map((listedUser) => {
        const user =
            users.find((candidate) => candidate.id === listedUser.id) ??
            listedUser;

        return {
            user,
            live: currentLiveStream(user.id, user.live, now),
        };
    });
}
