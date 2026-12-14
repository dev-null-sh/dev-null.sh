import type { PointerEvent, ReactNode, Ref } from 'react';
import { LiveAvatarMarker } from '@/components/live-stream-card';
import { UserAvatar } from '@/components/user-avatar';
import { platformName } from '@/lib/live';
import { cn, formatClockTime, laneColor } from '@/lib/utils';
import type { LiveStream, User } from '@/types';

/**
 * What every slot on the rail takes from `OrbitRail`, which owns the open card, the hover intent and the roving
 * tabindex (keys are handled on the rail, so slots only report focus).
 */
export type OrbitRailSlotProps = {
    ref?: Ref<HTMLButtonElement>;
    isActive: boolean;
    tabIndex: 0 | -1;
    onPointerEnter: (event: PointerEvent<HTMLButtonElement>) => void;
    onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => void;
    onClick: () => void;
    onFocus: () => void;
};

/**
 * "{who} live on YouTube until 18:00", on the reader's clock.
 */
export function liveLabel(who: string, stream: LiveStream): string {
    const on = `${who} live on ${platformName(stream.platform)}`;

    return stream.ends_at
        ? `${on} until ${formatClockTime(stream.ends_at)}`
        : on;
}

/**
 * One person on the rail: their avatar in the live ring with their @handle, opening their stream's card. Someone whose
 * stream ended while the page is open keeps their place, still and muted, until the next page.
 */
export function OrbitRailItem({
    user,
    stream,
    ...slot
}: OrbitRailSlotProps & {
    user: Pick<User, 'name' | 'handle' | 'avatar_url' | 'lane'>;
    stream: LiveStream | null;
}) {
    return (
        <OrbitRailSlot
            {...slot}
            label={
                stream
                    ? liveLabel(`${user.name} is`, stream)
                    : `${user.name}'s stream ended`
            }
            hasPopup={stream !== null}
            handle={user.handle}
            data-test="orbit-rail-item"
        >
            {stream ? (
                <>
                    <UserAvatar user={user} pixels={72} className="size-9" />
                    <LiveAvatarMarker
                        laneColor={laneColor(user.lane)}
                        glow={slot.isActive}
                        className="px-1 text-[8px] leading-3"
                    />
                </>
            ) : (
                <UserAvatar
                    user={user}
                    pixels={72}
                    className="size-9 opacity-50 grayscale"
                />
            )}
        </OrbitRailSlot>
    );
}

/**
 * The 56px-wide button every rail slot is drawn with: a 44px ring area that lifts while hovered or open, and a
 * one-line mono caption under it. The rail is a list, so each slot is its own list item.
 */
export function OrbitRailSlot({
    ref,
    isActive,
    tabIndex,
    onPointerEnter,
    onPointerLeave,
    onClick,
    onFocus,
    label,
    hasPopup = true,
    handle,
    'data-test': dataTest,
    children,
}: OrbitRailSlotProps & {
    label: string;
    hasPopup?: boolean;
    handle: string;
    'data-test'?: string;
    children: ReactNode;
}) {
    return (
        <li className="flex snap-start">
            <button
                ref={ref}
                type="button"
                tabIndex={tabIndex}
                aria-label={label}
                aria-haspopup={hasPopup ? 'dialog' : undefined}
                aria-expanded={hasPopup ? isActive : undefined}
                aria-disabled={hasPopup ? undefined : true}
                title={label}
                onPointerEnter={onPointerEnter}
                onPointerLeave={onPointerLeave}
                onClick={onClick}
                onFocus={onFocus}
                className="group relative flex w-14 shrink-0 cursor-pointer flex-col items-center rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default"
                data-test={dataTest}
            >
                <span
                    className={cn(
                        'relative flex size-11 items-center justify-center rounded-full p-1 motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.2,0.9,0.2,1)]',
                        isActive
                            ? 'scale-108'
                            : hasPopup && 'group-hover:scale-108',
                    )}
                >
                    {children}
                </span>
                {/* Clear of the LIVE pill hanging off the ring, even while the ring is lifted. */}
                <span
                    className={cn(
                        'mt-2.5 block max-w-14 truncate font-mono text-[10px] leading-3.5',
                        isActive
                            ? 'font-semibold text-foreground'
                            : 'text-muted-foreground',
                    )}
                >
                    {handle}
                </span>
            </button>
        </li>
    );
}
