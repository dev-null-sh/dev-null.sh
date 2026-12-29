import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import {
    liveNotificationSound,
    remoteAlertsEnabled,
    remoteSoundSource,
    subscribeRemoteAlerts,
} from '@/lib/remote-notifications';
import type { RemoteSound } from '@/lib/remote-notifications';
import { readStorage, writeStorage } from '@/lib/storage';

/**
 * Plays the live alert once when the newest live notification changes. The first ID is only a baseline, so opening the
 * site never replays news from while the reader was away.
 */
export function useLiveNotificationSound(
    latestNotificationId: string | null,
    userId: string | null,
    liveNotificationsEnabled: boolean,
): void {
    const soundEnabled = useSyncExternalStore(
        subscribeRemoteAlerts,
        () =>
            userId !== null &&
            liveNotificationsEnabled &&
            remoteAlertsEnabled(userId, 'live-sound'),
        () => false,
    );
    const selectedSound = useSyncExternalStore<RemoteSound>(
        subscribeRemoteAlerts,
        () => (userId === null ? 'msn' : liveNotificationSound(userId)),
        () => 'msn',
    );
    const seen = useRef({
        userId,
        notificationId: latestNotificationId,
        observedId: latestNotificationId,
        armed: soundEnabled,
    });
    const pending = useRef<string | null>(null);
    const audio = useRef<HTMLAudioElement | null>(null);

    const play = useCallback(async () => {
        const id = pending.current;

        if (id === null || userId === null || !soundEnabled) {
            return;
        }

        // One key per reader: a later alert replaces it, so the store never grows with every notification.
        const playedKey = `live-alert-played:${userId}`;
        const attempt = async () => {
            if (pending.current !== id) {
                return;
            }

            if (readStorage(playedKey) === id) {
                pending.current = null;

                return;
            }

            const element = (audio.current ??= new Audio());
            element.src = remoteSoundSource(selectedSound);
            element.currentTime = 0;
            element.muted = false;

            try {
                await element.play();
            } catch {
                // Autoplay is still blocked; keep the alert pending for the next gesture.
                return;
            }

            // A newer alert can take over while play() is pending; do not
            // clear its slot when this older attempt finishes.
            if (pending.current === id) {
                pending.current = null;
            }
            writeStorage(playedKey, id);
        };

        try {
            if (navigator.locks) {
                await navigator.locks.request(
                    `live-alert-sound:${userId}`,
                    attempt,
                );
            } else {
                await attempt();
            }
        } catch {
            // Locks or storage may be restricted; the alert stays pending for another attempt.
        }
    }, [selectedSound, soundEnabled, userId]);

    useEffect(() => {
        const previous = seen.current;
        const next = {
            userId,
            notificationId: latestNotificationId,
            observedId: previous.observedId,
            armed: soundEnabled,
        };

        if (userId === null || previous.userId !== userId) {
            next.observedId = latestNotificationId;
            pending.current = null;
            seen.current = next;

            return;
        }

        // A filtered-out alert can make the query return an older ID. Only a
        // strictly newer ID is a new stream; UUIDv7 IDs sort by time.
        const isNewer =
            latestNotificationId !== null &&
            (next.observedId === null ||
                latestNotificationId > next.observedId);

        if (isNewer) {
            next.observedId = latestNotificationId;
        }

        seen.current = next;

        if (!soundEnabled || latestNotificationId === null) {
            pending.current = null;

            return;
        }

        // A quiet browser, including one that lost the ID because live alerts were off, starts from this alert.
        if (!previous.armed || !isNewer) {
            return;
        }

        pending.current = latestNotificationId;
        void play();
    }, [latestNotificationId, play, soundEnabled, userId]);

    useEffect(() => {
        if (!soundEnabled) {
            return;
        }

        function detach() {
            window.removeEventListener('pointerdown', unlock);
            window.removeEventListener('keydown', unlock);
        }

        // Browsers only allow playback after an interaction, so unlock the audio quietly on the first one.
        function unlock() {
            const element = (audio.current ??= new Audio());
            element.muted = true;
            void element
                .play()
                .then(async () => {
                    element.pause();
                    element.currentTime = 0;
                    element.muted = false;

                    if (pending.current !== null) {
                        await play();
                    }

                    if (pending.current === null) {
                        detach();
                    }
                })
                .catch(() => {
                    element.muted = false;
                });
        }

        window.addEventListener('pointerdown', unlock);
        window.addEventListener('keydown', unlock);

        return detach;
    }, [play, soundEnabled]);
}
