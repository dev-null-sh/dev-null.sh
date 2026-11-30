import { router, usePage } from '@inertiajs/react';
import { toast } from 'sonner';
import { update } from '@/actions/App/Http/Controllers/UserLiveNotificationsController';
import { usePicked } from '@/hooks/use-picked';
import { cn } from '@/lib/utils';

export function LiveNotificationsSetting() {
    const { auth } = usePage().props;
    const { picked, pick } = usePicked<boolean>();
    const processing = picked !== null;
    const enabled = picked ?? auth.liveNotificationsEnabled;

    const toggle = () => {
        if (processing) {
            return;
        }

        const next = !enabled;
        const finish = pick(next);
        const failed = 'Could not save live notifications. Please try again.';

        router.put(
            update.url(),
            { enabled: next },
            {
                preserveScroll: true,
                only: ['auth'],
                onSuccess: () => {
                    router.flushAll();
                },
                onError: () => {
                    toast.error(failed);
                },
                onNetworkError: () => {
                    toast.error(failed);
                },
                onCancel: finish,
                onFinish: finish,
            },
        );
    };

    return (
        <section className="px-4 py-6 sm:px-6">
            <div className="flex items-start justify-between gap-6">
                <div className="min-w-0 space-y-2">
                    <h2
                        id="live-notifications-label"
                        className="text-base font-semibold"
                    >
                        Live notifications
                    </h2>
                    <p
                        id="live-notifications-description"
                        className="text-sm text-muted-foreground"
                    >
                        Show in your notifications feed when someone you follow
                        goes live.
                    </p>
                    <p className="text-sm text-muted-foreground">
                        When off, live alerts are hidden from your feed and
                        their sound is paused. Your per-profile live choices are
                        kept.
                    </p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-labelledby="live-notifications-label"
                    aria-describedby="live-notifications-description"
                    aria-disabled={processing}
                    onClick={toggle}
                    className={cn(
                        'mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        enabled ? 'bg-primary' : 'bg-muted-foreground/30',
                    )}
                    data-test="live-notifications-setting"
                >
                    <span
                        className={cn(
                            'size-4.5 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none',
                            enabled && 'translate-x-5',
                        )}
                    />
                </button>
            </div>
        </section>
    );
}
