import { Plus } from 'lucide-react';
import { LiveAvatarMarker } from '@/components/live-stream-card';
import type { OrbitRailSlotProps } from '@/components/orbit-rail/orbit-rail-item';
import {
    liveLabel,
    OrbitRailSlot,
} from '@/components/orbit-rail/orbit-rail-item';
import { UserAvatar } from '@/components/user-avatar';
import { cn, laneColor } from '@/lib/utils';
import type { LiveStream, User } from '@/types';

/**
 * The always-first "You" slot that keeps the rail from popping in: a dashed ring with a plus that opens
 * `GoLiveDialog`, or your own live ring whose card offers End stream.
 */
export function OrbitRailYou({
    user,
    stream,
    ...slot
}: OrbitRailSlotProps & {
    user: Pick<User, 'name' | 'avatar_url' | 'lane'>;
    stream: LiveStream | null;
}) {
    if (stream) {
        return (
            <OrbitRailSlot
                {...slot}
                label={liveLabel('You are', stream)}
                handle="you"
                data-test="orbit-rail-you"
            >
                <UserAvatar user={user} pixels={72} className="size-9" />
                <LiveAvatarMarker
                    laneColor={laneColor(user.lane)}
                    glow={slot.isActive}
                    className="px-1 text-[8px] leading-3"
                />
            </OrbitRailSlot>
        );
    }

    return (
        <OrbitRailSlot
            {...slot}
            label="Go live: add your stream link"
            handle="you"
            data-test="orbit-rail-go-live"
        >
            <svg
                viewBox="0 0 44 44"
                aria-hidden
                className={cn(
                    'absolute inset-0 size-11',
                    slot.isActive
                        ? 'text-primary motion-safe:animate-[spin_6s_linear_infinite_reverse]'
                        : 'text-rail motion-safe:animate-[spin_22s_linear_infinite_reverse]',
                )}
            >
                <circle
                    cx="22"
                    cy="22"
                    r="21"
                    className="fill-card"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray="3 4"
                    strokeLinecap="round"
                />
            </svg>
            <UserAvatar user={user} pixels={72} className="relative size-9" />
            <span
                aria-hidden
                className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-card"
            >
                <Plus className="size-2.5" strokeWidth={3.5} />
            </span>
        </OrbitRailSlot>
    );
}
