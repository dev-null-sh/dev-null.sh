import { Link } from '@inertiajs/react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { CSSProperties, ReactNode } from 'react';
import { useRef, useState } from 'react';
import { LiveBadge } from '@/components/live-badge';
import { LiveUntil } from '@/components/live/live-preview-card';
import { PlatformGlyph } from '@/components/live/platform-glyph';
import {
    StreamPlayer,
    usePlayingStream,
    WatchStreamButton,
} from '@/components/live/stream-player';
import { Button } from '@/components/ui/button';
import { DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from '@/components/ui/popover';
import { UserAvatar } from '@/components/user-avatar';
import { useHoverIntent } from '@/hooks/use-hover-intent';
import { useLiveStream } from '@/hooks/use-live-stream';
import { restoreFocus } from '@/lib/focus';
import { isModifiedClick } from '@/lib/keyboard';
import { platformName } from '@/lib/live';
import { cn, laneColor } from '@/lib/utils';
import { show } from '@/routes/user';
import type { Lane, LiveStream, User } from '@/types';

/**
 * What is on and where, with the provider's link-out. With `canPlay` the thumbnail plays the stream in place, so
 * only turn it on where the card stays put while it plays (a sheet, or a popover that pins itself through
 * `onPlayingChange`); elsewhere the thumbnail links out like the button.
 */
export function LiveStreamCard({
    user,
    stream,
    canPlay = false,
    onPlayingChange,
}: {
    user: Pick<User, 'name'>;
    stream: LiveStream;
    canPlay?: boolean;
    onPlayingChange?: (isPlaying: boolean) => void;
}) {
    const [isPlaying, setIsPlaying] = usePlayingStream(stream, onPlayingChange);

    return (
        <div data-test="live-stream-card">
            <StreamPlayer
                user={user}
                stream={canPlay ? stream : { ...stream, embed: null }}
                isPlaying={isPlaying}
                onPlayingChange={setIsPlaying}
            />
            <p className="mt-3 line-clamp-2 font-semibold text-pretty">
                {user.name} is live
            </p>
            <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <PlatformGlyph platform={stream.platform} />
                {platformName(stream.platform)}
            </p>
            {stream.ends_at && (
                <LiveUntil endsAt={stream.ends_at} className="mt-1" />
            )}
            <WatchStreamButton stream={stream} className="mt-3 w-full" />
        </div>
    );
}

// The lanes in the order the ring passes them, so neighbours never share a hue family.
const ringLanes = [0, 5, 1, 3, 2, 4].map((lane) => `var(--lane-${lane})`);

/**
 * The person's own color holds the first fifth of the ring, then the six lanes follow it round, back into theirs.
 */
function ringGradient(color: string): string {
    const stops = ringLanes.map(
        (lane, index) => `${lane} ${110 + index * 44}deg`,
    );

    return `conic-gradient(${color} 0deg 70deg, ${stops.join(', ')}, ${color} 360deg)`;
}

let offscreen: IntersectionObserver | undefined;

/**
 * Marks a ring `data-offscreen` while it is out of view, through one observer for the whole page. Chrome can't hand an
 * unpainted element's animation to the compositor, so a ring spinning below the fold would otherwise restyle the page
 * on the main thread every frame.
 */
function observeOffscreen(element: HTMLElement): () => void {
    offscreen ??= new IntersectionObserver((entries) => {
        for (const entry of entries) {
            entry.target.toggleAttribute(
                'data-offscreen',
                !entry.isIntersecting,
            );
        }
    });
    offscreen.observe(element);

    return () => offscreen?.unobserve(element);
}

/**
 * Marks a round avatar as live, inside its nearest positioned parent. With `laneColor` (any CSS color, usually the
 * person's lane) it draws the live ring over that parent's edge: a 2px conic ring led by that color through the other
 * lanes, turning once every 9s and still under reduced motion. Pad the parent 4px around the avatar for the 2px
 * see-through gap. The LIVE pill always hangs on the bottom edge; `className` sizes it to the avatar. `glow` adds a
 * soft halo for the one whose stream is open. Without `laneColor` only the pill shows, for a parent that draws its
 * own ring.
 */
export function LiveAvatarMarker({
    laneColor,
    glow = false,
    className,
}: {
    laneColor?: string;
    glow?: boolean;
    className?: string;
}) {
    const ring =
        laneColor === undefined
            ? undefined
            : ({ '--live-ring': ringGradient(laneColor) } as CSSProperties);

    return (
        <>
            {ring && glow && (
                <span
                    aria-hidden
                    style={ring}
                    className="pointer-events-none absolute -inset-0.5 rounded-full bg-(image:--live-ring) opacity-50 blur-md motion-safe:animate-live-ring"
                />
            )}
            {ring && (
                <span
                    ref={observeOffscreen}
                    aria-hidden
                    style={ring}
                    className="pointer-events-none absolute inset-0 live-ring data-offscreen:[animation-play-state:paused] motion-safe:animate-live-ring"
                    data-test="live-ring"
                />
            )}
            <LiveBadge
                className={cn(
                    'absolute -bottom-1.5 left-1/2 -translate-x-1/2 ring-2 ring-card',
                    className,
                )}
                // On a graph node, it hangs below the ring: the lines go round it and its 2px ring.
                data-graph-overhang="2"
            />
        </>
    );
}

/**
 * Wraps whatever marks a user as live. With a mouse, hovering it shows the stream's card, unless `hoverCard` is off
 * because a user preview already shows it there; pressing play pins that card open until it is dismissed. On touch,
 * where nothing hovers, tapping it opens the card as a sheet instead of following the link it wraps.
 */
export function LiveStreamTrigger({
    user,
    hoverCard = true,
    showProfile = true,
    className,
    children,
}: {
    // A commit's author may be an organization, whose lane can be unset; organizations never stream.
    user: Pick<User, 'id' | 'name' | 'handle' | 'avatar_url' | 'live'> & {
        lane: Lane | null;
    };
    hoverCard?: boolean;
    showProfile?: boolean;
    className?: string;
    children: ReactNode;
}) {
    const [isHoverOpen, setIsHoverOpen] = useState(false);
    const [isPinned, setIsPinned] = useState(false);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const stream = useLiveStream(user);
    // The stream as last shown, so a sheet closing because it ended keeps its card while it slides out.
    const [lastStream, setLastStream] = useState(stream);
    const anchor = useRef<HTMLSpanElement>(null);
    const leftForProfile = useRef(false);
    // Whether the hover card held focus as it left the page, and whether a click or focus outside closed it.
    const cardHeldFocus = useRef(false);
    const interactedOutside = useRef(false);
    const hover = useHoverIntent({
        openDelay: 300,
        onChange: (isHovering) => {
            if (stream !== null && (isHovering || !isPinned)) {
                setIsHoverOpen(isHovering);
            }
        },
    });

    if (stream !== null && stream !== lastStream) {
        setLastStream(stream);
    }

    const shownStream = stream ?? lastStream;

    // Their stream ended: whatever was open closes, so a stream they start later waits for another hover or tap.
    if (stream === null && (isHoverOpen || isPinned || isSheetOpen)) {
        setIsHoverOpen(false);
        setIsPinned(false);
        setIsSheetOpen(false);
    }

    // Someone who has not streamed while this was shown gets no popover or sheet, which keeps a long feed light.
    if (shownStream === null) {
        return <span className={className}>{children}</span>;
    }

    // What was tapped or hovered, or the wrapper standing in for it once it holds no control, such as the profile
    // picture of someone with no avatar that replaces their live link when the stream ends.
    const opener = () => [
        anchor.current?.querySelector<HTMLElement>('a[href], button'),
        anchor.current,
    ];

    // From their first stream on, the same tree with or without one, so the sheet can close and hand focus back when
    // it ends.
    return (
        <Popover
            open={hoverCard && isHoverOpen}
            onOpenChange={(open) => {
                setIsHoverOpen(open);

                if (!open) {
                    setIsPinned(false);
                }
            }}
        >
            <PopoverAnchor asChild>
                <span
                    ref={anchor}
                    className={className}
                    onPointerEnter={hover.onPointerEnter}
                    onPointerLeave={hover.onPointerLeave}
                    onClickCapture={(event) => {
                        if (
                            stream === null ||
                            window.matchMedia('(hover: hover)').matches
                        ) {
                            return;
                        }

                        event.preventDefault();
                        event.stopPropagation();
                        setIsSheetOpen(true);
                    }}
                >
                    {children}
                </span>
            </PopoverAnchor>

            {stream && (
                <PopoverContent
                    ref={(element) => () => {
                        cardHeldFocus.current =
                            element?.contains(document.activeElement) ?? false;
                    }}
                    align="start"
                    sideOffset={8}
                    // Capped to the room on whichever side it opens, scrolling inside on a short or zoomed screen.
                    className="max-h-(--radix-popover-content-available-height) w-76 overflow-y-auto overscroll-contain rounded-lg p-3"
                    onOpenAutoFocus={(event) => event.preventDefault()}
                    // Escape or the stream ending with focus in the card, as after pressing play, hands it back; a click
                    // or focus outside already put it elsewhere.
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();

                        if (
                            cardHeldFocus.current &&
                            !interactedOutside.current
                        ) {
                            restoreFocus(opener());
                        }

                        cardHeldFocus.current = false;
                        interactedOutside.current = false;
                    }}
                    onInteractOutside={() => {
                        interactedOutside.current = true;
                    }}
                    onPointerEnter={hover.onPointerEnter}
                    onPointerLeave={hover.onPointerLeave}
                    data-test="live-stream-popover"
                >
                    <LiveStreamCard
                        user={user}
                        stream={stream}
                        canPlay
                        onPlayingChange={setIsPinned}
                    />
                </PopoverContent>
            )}

            <LiveStreamSheet
                title={`${user.name} is live`}
                open={isSheetOpen}
                onOpenChange={setIsSheetOpen}
                returnFocus={() => {
                    // Not when the sheet closed to open the profile in place, which replaces the page.
                    const targets = leftForProfile.current ? [] : opener();
                    leftForProfile.current = false;

                    return targets;
                }}
            >
                {shownStream && (
                    <LiveStreamCard user={user} stream={shownStream} canPlay />
                )}

                {shownStream && showProfile && (
                    <div className="mt-4 flex items-center gap-3 border-t pt-4">
                        <span className="relative flex shrink-0 rounded-full p-1">
                            <UserAvatar user={user} className="size-11" />
                            <LiveAvatarMarker
                                laneColor={
                                    user.lane === null
                                        ? undefined
                                        : laneColor(user.lane)
                                }
                                className="px-1 text-[9px] leading-3.5 ring-popover"
                            />
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold">
                                {user.name}
                            </p>
                            <p className="truncate font-mono text-[13px] text-muted-foreground">
                                @{user.handle}
                            </p>
                        </div>
                        <Button variant="secondary" asChild>
                            <Link
                                href={show(user)}
                                prefetch
                                onClick={(event) => {
                                    // Opened in a new tab, the profile leaves this page as it was.
                                    leftForProfile.current =
                                        !isModifiedClick(event);
                                    setIsSheetOpen(false);
                                }}
                            >
                                Open profile
                            </Link>
                        </Button>
                    </div>
                )}
            </LiveStreamSheet>
        </Popover>
    );
}

/**
 * A sheet from the bottom on phones, and a small dialog on wider touch screens such as tablets, for whatever shows a
 * stream where nothing hovers. `title` names it for screen readers; the content shows who is live. Opening moves focus
 * onto the sheet itself, not its first control, which can be End stream. The sheet has no Radix trigger, so closing it
 * any way (Escape, a tap outside, the stream ending) focuses the first of what `returnFocus` gives, read once it has
 * slid out, that is still there to take it.
 */
export function LiveStreamSheet({
    title,
    open,
    onOpenChange,
    returnFocus,
    children,
}: {
    title: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    returnFocus: () => (HTMLElement | null | undefined)[];
    children: ReactNode;
}) {
    const content = useRef<HTMLDivElement>(null);

    return (
        <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
            <DialogPortal>
                <DialogOverlay className="bg-black/50" />
                <DialogPrimitive.Content
                    ref={content}
                    aria-describedby={undefined}
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        content.current?.focus();
                    }}
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        restoreFocus(returnFocus());
                    }}
                    className="fixed inset-x-0 bottom-0 z-50 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-t-lg border-t bg-popover p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-popover-foreground shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-96 sm:-translate-1/2 sm:rounded-lg sm:border sm:data-[state=closed]:fade-out-0 sm:data-[state=closed]:slide-out-to-bottom-0 sm:data-[state=open]:fade-in-0 sm:data-[state=open]:slide-in-from-bottom-0"
                    data-test="live-stream-sheet"
                >
                    <span
                        aria-hidden
                        className="mx-auto mb-3 block h-1 w-10 rounded-full bg-muted-foreground/30 sm:hidden"
                    />
                    <DialogPrimitive.Title className="sr-only">
                        {title}
                    </DialogPrimitive.Title>

                    {children}
                </DialogPrimitive.Content>
            </DialogPortal>
        </DialogPrimitive.Root>
    );
}
