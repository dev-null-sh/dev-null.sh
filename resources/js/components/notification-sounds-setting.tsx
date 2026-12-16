import { usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { RemoteSoundIcon } from '@/components/remote-sound-icon';
import { Button } from '@/components/ui/button';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useRemoteAlertsEnabled } from '@/hooks/use-chat';
import type {
    RemoteAlertChannel,
    RemoteSound,
} from '@/lib/remote-notifications';
import {
    liveNotificationSound,
    liveNotificationSoundChosen,
    REMOTE_SOUNDS,
    remoteSound,
    remoteSoundSource,
    setLiveNotificationSound,
    setRemoteAlerts,
    setRemoteSound,
    subscribeRemoteAlerts,
} from '@/lib/remote-notifications';
import { cn } from '@/lib/utils';

function SoundSwitch({
    checked,
    disabled,
    onClick,
    testId,
    labelId,
    descriptionId,
}: {
    checked: boolean;
    disabled: boolean;
    onClick: () => void;
    testId: string;
    labelId: string;
    descriptionId: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-labelledby={labelId}
            aria-describedby={descriptionId}
            disabled={disabled}
            onClick={onClick}
            className={cn(
                'mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
                checked ? 'bg-primary' : 'bg-muted-foreground/30',
            )}
            data-test={testId}
        >
            <span
                className={cn(
                    'size-4.5 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none',
                    checked && 'translate-x-5',
                )}
            />
        </button>
    );
}

export function NotificationSoundsSetting() {
    const { auth } = usePage().props;
    const userId = auth.user?.id ?? null;
    const remotesEnabled = auth.remotes !== null;
    const liveNotificationsEnabled = auth.liveNotificationsEnabled;
    const soundsEnabled = useRemoteAlertsEnabled(userId, 'sound');
    const remoteSoundsEnabled = useRemoteAlertsEnabled(userId, 'message-sound');
    const liveSoundsEnabled = useRemoteAlertsEnabled(userId, 'live-sound');
    const [saving, setSaving] = useState(false);
    const remoteSoundSelection = useSyncExternalStore<RemoteSound>(
        subscribeRemoteAlerts,
        () => (userId === null ? 'msn' : remoteSound(userId)),
        () => 'msn',
    );
    const liveSoundSelection = useSyncExternalStore<RemoteSound>(
        subscribeRemoteAlerts,
        () => (userId === null ? 'msn' : liveNotificationSound(userId)),
        () => 'msn',
    );
    const liveSoundChosen = useSyncExternalStore(
        subscribeRemoteAlerts,
        () => userId !== null && liveNotificationSoundChosen(userId),
        () => false,
    );
    const preview = useRef<HTMLAudioElement | null>(null);

    useEffect(() => () => preview.current?.pause(), []);

    const saveSound = async (
        channel: Extract<
            RemoteAlertChannel,
            'sound' | 'message-sound' | 'live-sound'
        >,
        enabled: boolean,
        label: string,
    ) => {
        if (auth.user === null || saving) return;

        setSaving(true);

        try {
            if (!(await setRemoteAlerts(auth.user.id, enabled, channel))) {
                toast.error(
                    `Could not save ${label}. Check your browser’s storage settings.`,
                );
            }
        } finally {
            setSaving(false);
        }
    };

    const previewSound = (selected: RemoteSound) => {
        preview.current?.pause();
        preview.current ??= new Audio();
        preview.current.src = remoteSoundSource(selected);
        preview.current.currentTime = 0;
        void preview.current
            .play()
            .catch(() =>
                toast.error('Could not play the sound. Please try again.'),
            );
    };

    return (
        <section className="px-4 py-6 sm:px-6">
            <div className="flex items-start justify-between gap-6">
                <div className="min-w-0 space-y-2">
                    <h2
                        id="notification-sounds-label"
                        className="text-base font-semibold"
                    >
                        Notification sounds
                    </h2>
                    <p
                        id="notification-sounds-description"
                        className="text-sm text-muted-foreground"
                    >
                        Play sounds for remote messages and live alerts while
                        the site is open.
                    </p>
                    <p className="text-sm text-muted-foreground">
                        Sound choices are saved in this browser.
                    </p>
                </div>
                <SoundSwitch
                    checked={soundsEnabled}
                    disabled={saving}
                    onClick={() =>
                        void saveSound(
                            'sound',
                            !soundsEnabled,
                            'notification sounds',
                        )
                    }
                    testId="notification-sounds-setting"
                    labelId="notification-sounds-label"
                    descriptionId="notification-sounds-description"
                />
            </div>

            <div className="mt-6 flex items-start justify-between gap-6 border-t pt-6">
                <div className="min-w-0 space-y-2">
                    <h3
                        id="remote-message-sound-label"
                        className="text-sm font-medium"
                    >
                        Remote message sound
                    </h3>
                    <p
                        id="remote-message-sound-description"
                        className="text-sm text-muted-foreground"
                    >
                        Play a sound for new remote messages.
                    </p>
                    {!remotesEnabled && (
                        <p className="text-sm text-muted-foreground">
                            Remote messages are off, so this sound is paused.
                        </p>
                    )}
                </div>
                <SoundSwitch
                    checked={remotesEnabled && remoteSoundsEnabled}
                    disabled={!remotesEnabled || !soundsEnabled || saving}
                    onClick={() =>
                        void saveSound(
                            'message-sound',
                            !remoteSoundsEnabled,
                            'remote message sound',
                        )
                    }
                    testId="remote-message-sound-setting"
                    labelId="remote-message-sound-label"
                    descriptionId="remote-message-sound-description"
                />
            </div>
            <div className="mt-4 space-y-2">
                <div className="flex items-center gap-2">
                    <Select
                        value={remoteSoundSelection}
                        disabled={
                            !soundsEnabled ||
                            !remotesEnabled ||
                            !remoteSoundsEnabled ||
                            saving
                        }
                        onValueChange={(value) => {
                            preview.current?.pause();

                            if (
                                auth.user !== null &&
                                !setRemoteSound(
                                    auth.user.id,
                                    value as RemoteSound,
                                )
                            ) {
                                toast.error(
                                    'Could not save remote message sound. Check your browser’s storage settings.',
                                );
                            }
                        }}
                    >
                        <SelectTrigger
                            aria-label="Remote message sound"
                            className="w-52"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(REMOTE_SOUNDS).map(
                                ([value, { label }]) => (
                                    <SelectItem key={value} value={value}>
                                        <span className="flex items-center gap-2">
                                            <RemoteSoundIcon
                                                sound={value as RemoteSound}
                                                className="size-4 shrink-0"
                                            />
                                            {label}
                                        </span>
                                    </SelectItem>
                                ),
                            )}
                        </SelectContent>
                    </Select>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={
                            !soundsEnabled ||
                            !remotesEnabled ||
                            !remoteSoundsEnabled ||
                            saving
                        }
                        aria-label="Preview remote message sound"
                        onClick={() => previewSound(remoteSoundSelection)}
                    >
                        Preview
                    </Button>
                </div>
            </div>

            <div className="mt-6 flex items-start justify-between gap-6 border-t pt-6">
                <div className="min-w-0 space-y-2">
                    <h3
                        id="live-alert-sound-label"
                        className="text-sm font-medium"
                    >
                        Live alert sound
                    </h3>
                    <p
                        id="live-alert-sound-description"
                        className="text-sm text-muted-foreground"
                    >
                        Play a sound when someone you follow goes live.
                    </p>
                    {!liveSoundChosen && (
                        <p className="text-sm text-muted-foreground">
                            Until you change it, this follows the remote message
                            sound.
                        </p>
                    )}
                    {!liveNotificationsEnabled && (
                        <p className="text-sm text-muted-foreground">
                            Live notifications are off, so this sound is paused.
                        </p>
                    )}
                </div>
                <SoundSwitch
                    checked={liveSoundsEnabled}
                    disabled={
                        !soundsEnabled || !liveNotificationsEnabled || saving
                    }
                    onClick={() =>
                        void saveSound(
                            'live-sound',
                            !liveSoundsEnabled,
                            'live alert sound',
                        )
                    }
                    testId="live-alert-sound-setting"
                    labelId="live-alert-sound-label"
                    descriptionId="live-alert-sound-description"
                />
            </div>
            <div className="mt-4 space-y-2">
                <div className="flex items-center gap-2">
                    <Select
                        value={liveSoundSelection}
                        disabled={
                            !soundsEnabled ||
                            !liveNotificationsEnabled ||
                            !liveSoundsEnabled ||
                            saving
                        }
                        onValueChange={(value) => {
                            preview.current?.pause();

                            if (
                                auth.user !== null &&
                                !setLiveNotificationSound(
                                    auth.user.id,
                                    value as RemoteSound,
                                )
                            ) {
                                toast.error(
                                    'Could not save live alert sound. Check your browser’s storage settings.',
                                );
                            }
                        }}
                    >
                        <SelectTrigger
                            aria-label="Live alert sound"
                            className="w-52"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(REMOTE_SOUNDS).map(
                                ([value, { label }]) => (
                                    <SelectItem key={value} value={value}>
                                        <span className="flex items-center gap-2">
                                            <RemoteSoundIcon
                                                sound={value as RemoteSound}
                                                className="size-4 shrink-0"
                                            />
                                            {label}
                                        </span>
                                    </SelectItem>
                                ),
                            )}
                        </SelectContent>
                    </Select>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={
                            !soundsEnabled ||
                            !liveNotificationsEnabled ||
                            !liveSoundsEnabled ||
                            saving
                        }
                        aria-label="Preview live alert sound"
                        onClick={() => previewSound(liveSoundSelection)}
                    >
                        Preview
                    </Button>
                </div>
            </div>
        </section>
    );
}
