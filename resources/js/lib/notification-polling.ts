export type LiveNotificationPollingContext = {
    signedIn: boolean;
    liveNotificationsEnabled: boolean;
    liveSoundEnabled: boolean;
    isHearingCounts: boolean;
};

/**
 * Reverb updates the live-notification ID directly. Without it, the sound needs the same kind of polling fallback
 * remotes use, while readers who cannot hear live alerts do not need the extra requests.
 */
export function shouldPollLiveNotifications({
    signedIn,
    liveNotificationsEnabled,
    liveSoundEnabled,
    isHearingCounts,
}: LiveNotificationPollingContext): boolean {
    return (
        signedIn &&
        liveNotificationsEnabled &&
        liveSoundEnabled &&
        !isHearingCounts
    );
}

export function liveNotificationPollInterval(): number {
    return 15_000;
}
