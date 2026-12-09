import { useNow } from '@/hooks/use-now';
import type { Streaks } from '@/types';

/** Streak days end at midnight UTC, like the activity graph. */
function timeLeftToday(now: Date): [number, string] {
    const midnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
    );
    const minutes = Math.max(
        1,
        Math.floor((midnight - now.getTime()) / 60_000),
    );

    if (minutes < 60) {
        return [minutes, minutes === 1 ? 'minute' : 'minutes'];
    }

    const hours = Math.floor(minutes / 60);

    return [hours, hours === 1 ? 'hour' : 'hours'];
}

export function ActivityStreaks({
    streaks,
    lane,
}: {
    streaks: Streaks;
    lane: string;
}) {
    const [left, unit] = timeLeftToday(useNow());

    if (streaks.longest === 0) {
        return null;
    }

    return (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-3 font-mono text-[13px] text-muted-foreground sm:px-6">
            <span>
                longest streak{' '}
                <span className="font-medium text-foreground">
                    {streaks.longest}
                </span>{' '}
                {streaks.longest === 1 ? 'day' : 'days'}
            </span>

            {streaks.current > 0 && (
                <>
                    <span aria-hidden>·</span>
                    <span className="flex items-center gap-1.5">
                        <span
                            aria-hidden
                            className="size-2 rounded-full"
                            style={{ background: lane }}
                        />
                        <span>
                            current{' '}
                            <span className="font-medium text-foreground">
                                {streaks.current}
                            </span>
                        </span>
                    </span>
                    <span aria-hidden>·</span>
                    {streaks.today > 0 ? (
                        <span>
                            <span className="font-medium text-foreground">
                                {streaks.today}
                            </span>{' '}
                            {streaks.today === 1 ? 'commit' : 'commits'} today
                        </span>
                    ) : (
                        <span>
                            no commits today,{' '}
                            <span className="font-medium text-foreground">
                                {left}
                            </span>{' '}
                            {unit} left
                        </span>
                    )}
                </>
            )}
        </p>
    );
}
