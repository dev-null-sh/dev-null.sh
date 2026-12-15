import { router } from '@inertiajs/react';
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

/**
 * The most a list shows, as many as the server reads into `liveFollowing` ending soonest: the people a rail keeps come
 * after them, and joins never take it past them.
 */
const railLimit = 24;

/** Who a rail keeps, sent along when it reads `liveFollowing` again, so they are read again too however many joined. */
export const keptLiveHeader = 'X-Live-Following-Kept';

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
            : users.filter(isLive).slice(0, railLimit);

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
    // Someone who goes live ending sooner can take a kept person's place among the server's 24, and the rail would
    // then show what it last read of them, a deleted latest commit included, so it asks for them by name.
    const kept =
        addsJoining && listed?.url === pageUrl
            ? listed.users.map((user) => user.id).join(',')
            : '';
    useEffect(
        () =>
            kept === ''
                ? undefined
                : router.on('before', ({ detail: { visit } }) => {
                      if (visit.only.includes('liveFollowing')) {
                          visit.headers[keptLiveHeader] = kept;
                      }
                  }),
        [kept],
    );
    useEffect(() => {
        const stops =
            ids === '' ? [] : ids.split(' ').map((id) => watchLiveStream(id));

        return () => stops.forEach((stop) => stop());
    }, [ids]);

    return shown.map((listedUser) => {
        // Someone the last read leaves out, unfollowed, muted or blocked since, keeps their place, but not the latest
        // commit read before: nothing reads it again for them, and it may be deleted, hidden or theirs to not be seen.
        const user =
            users.find((candidate) => candidate.id === listedUser.id) ??
            ('latest_commit' in listedUser
                ? { ...listedUser, latest_commit: null }
                : listedUser);

        return {
            user,
            live: currentLiveStream(user.id, user.live, now),
        };
    });
}
