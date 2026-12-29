import { Link, usePage } from '@inertiajs/react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Square } from 'lucide-react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { endStream, GoLiveDialog } from '@/components/go-live-dialog';
import { LiveStreamSheet } from '@/components/live-stream-card';
import { LivePreviewCard } from '@/components/live/live-preview-card';
import { OrbitRailCard } from '@/components/orbit-rail/orbit-rail-card';
import { OrbitRailItem } from '@/components/orbit-rail/orbit-rail-item';
import { OrbitRailYou } from '@/components/orbit-rail/orbit-rail-you';
import { Button } from '@/components/ui/button';
import { useHoverIntent } from '@/hooks/use-hover-intent';
import { useListedLiveStreams, useLiveStream } from '@/hooks/use-live-stream';
import { useMountAnimations } from '@/hooks/use-mount-animations';
import { restoreFocus } from '@/lib/focus';
import { isModifiedClick } from '@/lib/keyboard';
import type { CardPlacement } from '@/lib/orbit-rail';
import { cardPlacement, nextIndex } from '@/lib/orbit-rail';
import { laneColor } from '@/lib/utils';
import { show } from '@/routes/user';
import type { LiveFollowed, LiveStream, Profile } from '@/types';

/** The You slot's id among the people's ids; user ids are UUIDs, so it never collides. */
const you = 'you';

type OpenCard = {
    id: string;
    /** The slot it hangs from, measured for `placement` and given focus back on Escape. */
    anchor: HTMLElement;
    placement: CardPlacement;
    /** Pinned by a click, Enter or play: hovering away no longer closes it. */
    pinned: boolean;
    /** A stream plays in it, so hovering another ring leaves it be. */
    playing: boolean;
    /** Bumped by each click or Enter, which moves focus into the card; null when hover opened it. */
    focusRequest: number | null;
};

/**
 * Where the card goes under `anchor`, clamped inside the feed column the rail sits in.
 */
function place(anchor: HTMLElement): CardPlacement {
    const column = (
        anchor.closest('[data-main]') ?? anchor.closest('section')
    )?.getBoundingClientRect();

    return cardPlacement({
        slot: anchor.getBoundingClientRect(),
        column: column ?? { left: 0, width: window.innerWidth },
    });
}

/**
 * The live-now rail between the log tabs and the composer: you first, then the people you follow who are live from
 * the shared `liveFollowing` prop, soonest-ending first, with one floating `LivePreviewCard` for whichever is open.
 * Like every live list, it keeps who it showed while the page is read: a stream that ends stays in place, still, until
 * the next page. Someone who goes live meanwhile joins at the end while the rail has room (24), as `liveFollowing` is
 * read again, so no ring moves. Signed-in only, and a fixed 84px tall so it never shifts the feed.
 */
export function OrbitRail() {
    const {
        auth: { user },
        liveFollowing = [],
    } = usePage().props;

    if (user === null) {
        return null;
    }

    return <Rail me={user} liveFollowing={liveFollowing} />;
}

function Rail({
    me,
    liveFollowing,
}: {
    me: Profile;
    liveFollowing: LiveFollowed[];
}) {
    const { url } = usePage();
    const people = useListedLiveStreams(liveFollowing, url, {
        addsJoining: true,
    });
    const myStream = useLiveStream(me);
    const ids = [you, ...people.map(({ user }) => user.id)];

    const scroller = useRef<HTMLDivElement>(null);
    const slots = useRef(new Map<string, HTMLButtonElement>());
    const hovered = useRef<string | null>(null);
    const content = useRef<HTMLDivElement>(null);
    const escapeFocus = useRef<HTMLElement | null>(null);
    // The slot of a card that took keyboard focus away with it, and whether a click or focus outside closed it.
    const focusReturn = useRef<HTMLElement | null>(null);
    const interactedOutside = useRef(false);
    const [card, setCard] = useState<OpenCard | null>(null);
    // A card closed to open a profile in place, which replaces the page, hands focus back to no slot; one opened in a new
    // tab leaves the page as it was.
    const [cardLeftForProfile, setCardLeftForProfile] = useState(false);
    // `leftForProfile`: it closed to open a profile in place, which replaces the page, so focus goes back to no slot.
    const [sheet, setSheet] = useState<{
        id: string;
        open: boolean;
        leftForProfile?: boolean;
    } | null>(null);
    // The sheet's stream as last shown, so a sheet closing because the stream ended keeps its card while it slides out.
    const [lastSheetStream, setLastSheetStream] = useState<LiveStream | null>(
        null,
    );
    const [isGoingLive, setIsGoingLive] = useState(false);
    const [focusIndex, setFocusIndex] = useState(0);
    const [edges, setEdges] = useState({ start: true, end: true });

    const personOf = (id: string) => people.find(({ user }) => user.id === id);
    const streamOf = (id: string): LiveStream | null =>
        id === you ? myStream : (personOf(id)?.live ?? null);

    // Whoever's card was open stopped streaming.
    if (card !== null && streamOf(card.id) === null) {
        setCard(null);
    }

    // Whoever's sheet was open stopped streaming, so a stream they start later waits for another tap.
    if (sheet?.open && streamOf(sheet.id) === null) {
        setSheet({ ...sheet, open: false });
    }

    const cardStream = card && streamOf(card.id);
    const openPerson = card && personOf(card.id);
    const rovingIndex = Math.min(focusIndex, ids.length - 1);
    const activeId =
        card?.id ??
        (sheet?.open ? sheet.id : null) ??
        (isGoingLive ? you : null);

    const close = () => setCard(null);
    const leaveCardForProfile = (event: MouseEvent) => {
        setCardLeftForProfile(!isModifiedClick(event));
        close();
    };

    const open = (
        id: string,
        options: Pick<OpenCard, 'pinned' | 'playing' | 'focusRequest'>,
    ) => {
        const anchor = slots.current.get(id);

        if (anchor) {
            setCard({ id, anchor, placement: place(anchor), ...options });
        }
    };

    // One hover intent for every slot and the card, so moving between them shares the open delay and the close grace.
    const hover = useHoverIntent({
        onChange: (isHovering) => {
            if (!isHovering) {
                setCard((current) => (current?.pinned ? current : null));

                return;
            }

            const id = hovered.current;

            if (card === null && id !== null && streamOf(id) !== null) {
                open(id, { pinned: false, playing: false, focusRequest: null });
            }
        },
    });

    const slot = (id: string, index: number) => ({
        ref: (element: HTMLButtonElement) => {
            slots.current.set(id, element);

            return () => {
                slots.current.delete(id);
            };
        },
        isActive: activeId === id,
        tabIndex: rovingIndex === index ? (0 as const) : (-1 as const),
        onPointerEnter: (event: PointerEvent<HTMLButtonElement>) => {
            if (event.pointerType !== 'mouse') {
                return;
            }

            hovered.current = id;

            if (streamOf(id) === null) {
                return;
            }

            // Once a card is open, the next ring takes it over at once, unless a stream is playing in it. Keyboard focus in
            // the card moves into the next one, so it never drops to the page; a card only hovered leaves focus be.
            if (card !== null && card.id !== id && !card.playing) {
                open(id, {
                    pinned: card.pinned,
                    playing: false,
                    focusRequest: content.current?.contains(
                        document.activeElement,
                    )
                        ? (card.focusRequest ?? 0) + 1
                        : null,
                });
            }

            hover.onPointerEnter(event);
        },
        onPointerLeave: (event: PointerEvent<HTMLButtonElement>) => {
            if (hovered.current === id) {
                hovered.current = null;
            }

            hover.onPointerLeave(event);
        },
        onClick: () => {
            hover.cancel();

            if (id === you && myStream === null) {
                close();
                setIsGoingLive(true);

                return;
            }

            if (streamOf(id) === null) {
                return;
            }

            // Touch screens have nothing to hover, so the card opens as a sheet instead.
            if (!window.matchMedia('(hover: hover)').matches) {
                close();
                setSheet({ id, open: true });

                return;
            }

            if (card?.id === id && card.pinned) {
                close();

                return;
            }

            open(id, {
                pinned: true,
                playing: card?.id === id && card.playing,
                focusRequest: (card?.focusRequest ?? 0) + 1,
            });
        },
        onFocus: () => setFocusIndex(index),
    });

    // Scrolling the rail or resizing the page fades the edges there is more rail behind, and moves the open card along.
    useLayoutEffect(() => {
        const element = scroller.current;

        if (!element) {
            return;
        }

        let frame = 0;
        const sync = () => {
            const start = element.scrollLeft <= 1;
            const end =
                element.scrollLeft + element.clientWidth >=
                element.scrollWidth - 1;

            setEdges((current) =>
                current.start === start && current.end === end
                    ? current
                    : { start, end },
            );
            setCard(
                (current) =>
                    current && {
                        ...current,
                        placement: place(current.anchor),
                    },
            );
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(sync);
        };
        const observer = new ResizeObserver(schedule);

        observer.observe(element);
        if (element.firstElementChild) {
            observer.observe(element.firstElementChild);
        }
        element.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);

        return () => {
            observer.disconnect();
            element.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
            cancelAnimationFrame(frame);
        };
    }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const current = ids.findIndex(
            (id) => slots.current.get(id) === event.target,
        );
        const next = nextIndex(
            current === -1 ? rovingIndex : current,
            event.key,
            ids.length,
        );

        if (next === null) {
            return;
        }

        event.preventDefault();
        setFocusIndex(next);
        slots.current.get(ids[next])?.focus();
    };

    const sheetPerson = sheet ? personOf(sheet.id) : undefined;
    const sheetStream = sheet ? streamOf(sheet.id) : null;

    if (sheetStream !== null && sheetStream !== lastSheetStream) {
        setLastSheetStream(sheetStream);
    }

    const shownSheetStream = sheetStream ?? lastSheetStream;
    const leaveSheetForProfile = (event: MouseEvent) =>
        setSheet(
            (current) =>
                current && {
                    ...current,
                    open: false,
                    leftForProfile: !isModifiedClick(event),
                },
        );
    const lane = laneColor(openPerson ? openPerson.user.lane : me.lane);

    const cardFor = (
        id: string,
        stream: LiveStream,
        onNavigate: (event: MouseEvent) => void,
        onPlayingChange?: (playing: boolean) => void,
    ) => {
        const person = personOf(id);

        return person ? (
            <LivePreviewCard
                user={person.user}
                stream={stream}
                latestCommit={person.user.latest_commit}
                onPlayingChange={onPlayingChange}
                actions={
                    <Button variant="outline" asChild>
                        <Link
                            href={show(person.user)}
                            prefetch
                            onClick={onNavigate}
                            data-test="orbit-rail-profile"
                        >
                            View profile
                        </Link>
                    </Button>
                }
            />
        ) : (
            <MyCard me={me} stream={stream} onPlayingChange={onPlayingChange} />
        );
    };

    return (
        <section
            aria-label="Live now from people you follow"
            className="border-b"
            data-test="orbit-rail"
        >
            <div
                ref={scroller}
                className="h-21 snap-x snap-mandatory scroll-px-4 scrollbar-none overflow-x-auto overflow-y-hidden"
                // The edges fade only on a side there is more rail to scroll to, so a row that fits has no fade at all.
                style={
                    edges.start && edges.end
                        ? undefined
                        : {
                              maskImage: `linear-gradient(to right, ${edges.start ? 'black' : 'transparent'}, black 24px, black calc(100% - 24px), ${edges.end ? 'black' : 'transparent'})`,
                          }
                }
            >
                <div className="relative w-max">
                    {people.length > 0 && (
                        <LaneLine
                            color={
                                activeId === null
                                    ? 'var(--muted-foreground)'
                                    : lane
                            }
                        />
                    )}
                    <ul
                        onKeyDown={onKeyDown}
                        className="flex h-21 w-max gap-1 px-4 pt-2.5"
                    >
                        <OrbitRailYou
                            user={me}
                            stream={myStream}
                            {...slot(you, 0)}
                        />
                        {people.map(({ user, live }, index) => (
                            <OrbitRailItem
                                key={user.id}
                                user={user}
                                stream={live}
                                {...slot(user.id, index + 1)}
                            />
                        ))}
                    </ul>
                </div>
            </div>

            <PopoverPrimitive.Root
                open={cardStream !== null}
                onOpenChange={(isOpen) => !isOpen && close()}
            >
                {card && cardStream && (
                    <PopoverPrimitive.Anchor
                        virtualRef={{ current: card.anchor }}
                    />
                )}
                <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                        ref={content}
                        side="bottom"
                        align="start"
                        sideOffset={10}
                        alignOffset={card?.placement.alignOffset}
                        // The card is clamped inside the feed column by `cardPlacement` and never flips above the rail.
                        avoidCollisions={false}
                        aria-label={
                            openPerson
                                ? `${openPerson.user.name} is live`
                                : 'Your stream'
                        }
                        onOpenAutoFocus={(event) => event.preventDefault()}
                        onCloseAutoFocus={(event) => {
                            event.preventDefault();
                            // Escape from a card holding focus returns it to the slot, and so does a card closing with focus in
                            // it, such as when its stream ends, unless a click or focus outside closed it and so already put
                            // focus elsewhere.
                            restoreFocus(
                                cardLeftForProfile
                                    ? []
                                    : [
                                          escapeFocus.current ??
                                              (interactedOutside.current
                                                  ? null
                                                  : focusReturn.current),
                                      ],
                            );
                            escapeFocus.current = null;
                            focusReturn.current = null;
                            interactedOutside.current = false;
                            setCardLeftForProfile(false);
                        }}
                        onEscapeKeyDown={() => {
                            // Radix hears Escape anywhere on the page, so one pressed with focus elsewhere, as in the
                            // composer under a hovered card, leaves it there.
                            escapeFocus.current = content.current?.contains(
                                document.activeElement,
                            )
                                ? (card?.anchor ?? null)
                                : null;
                        }}
                        onInteractOutside={(event) => {
                            // A ring takes the card over on its own click, so pressing one must not close it first.
                            if (
                                event.target instanceof Node &&
                                scroller.current?.contains(event.target)
                            ) {
                                event.preventDefault();
                            } else {
                                interactedOutside.current = true;
                            }
                        }}
                        onPointerEnter={hover.onPointerEnter}
                        onPointerLeave={hover.onPointerLeave}
                        // Capped to the room below the rail; the card scrolls inside, under the stem and node above it.
                        className="relative z-40 flex max-h-(--radix-popover-content-available-height) flex-col pt-3.5 outline-none"
                        style={{ width: card?.placement.width }}
                        data-test="orbit-rail-card"
                    >
                        {card && cardStream && (
                            <OrbitRailCard
                                key={card.id}
                                lane={lane}
                                originX={card.placement.originX}
                                focusRequest={card.focusRequest}
                                onRemove={(heldFocus) => {
                                    focusReturn.current = heldFocus
                                        ? card.anchor
                                        : null;
                                }}
                            >
                                {cardFor(
                                    card.id,
                                    cardStream,
                                    leaveCardForProfile,
                                    (playing) =>
                                        setCard(
                                            (current) =>
                                                current && {
                                                    ...current,
                                                    playing,
                                                    pinned:
                                                        current.pinned ||
                                                        playing,
                                                },
                                        ),
                                )}
                            </OrbitRailCard>
                        )}
                    </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            <LiveStreamSheet
                title={
                    sheetPerson
                        ? `${sheetPerson.user.name} is live`
                        : 'Your stream'
                }
                open={(sheet?.open ?? false) && sheetStream !== null}
                onOpenChange={(isOpen) =>
                    setSheet(
                        (current) => current && { ...current, open: isOpen },
                    )
                }
                // Escape, a tap outside or the stream ending hand focus back to the slot, which stays in place.
                returnFocus={() =>
                    sheet && !sheet.leftForProfile
                        ? [slots.current.get(sheet.id)]
                        : []
                }
            >
                {sheet &&
                    shownSheetStream &&
                    cardFor(sheet.id, shownSheetStream, leaveSheetForProfile)}
            </LiveStreamSheet>

            <GoLiveDialog
                open={isGoingLive}
                onOpenChange={setIsGoingLive}
                returnFocus={() => [slots.current.get(you)]}
            />
        </section>
    );
}

/**
 * The rail's lane from the first ring's centre to the last, with a pulse of the open card's lane travelling along it.
 */
function LaneLine({ color }: { color: string }) {
    const traveller = useRef<HTMLSpanElement>(null);

    // The traveller spans the whole line with the pulse at its end, so -100% to +pulse crosses any rail length.
    useMountAnimations(() => [
        traveller.current?.animate(
            { transform: ['translateX(-100%)', 'translateX(120px)'] },
            { duration: 5500, iterations: Infinity, easing: 'linear' },
        ),
    ]);

    return (
        <span
            aria-hidden
            className="pointer-events-none absolute inset-x-11 top-[31px] h-0.5 overflow-hidden rounded-[1px] bg-rail"
        >
            <span
                ref={traveller}
                className="absolute inset-0 hidden motion-safe:block"
            >
                <span
                    className="absolute inset-y-0 right-0 w-30"
                    style={{
                        backgroundImage: `linear-gradient(90deg, transparent, ${color}, transparent)`,
                    }}
                />
            </span>
        </span>
    );
}

function MyCard({
    me,
    stream,
    onPlayingChange,
}: {
    me: Profile;
    stream: LiveStream;
    onPlayingChange?: (playing: boolean) => void;
}) {
    const [isEnding, setIsEnding] = useState(false);

    return (
        <LivePreviewCard
            user={me}
            stream={stream}
            onPlayingChange={onPlayingChange}
            actions={
                <Button
                    variant="outline"
                    disabled={isEnding}
                    onClick={() =>
                        endStream({
                            onStart: () => setIsEnding(true),
                            onFinish: () => setIsEnding(false),
                        })
                    }
                    data-test="orbit-rail-end-stream"
                >
                    <Square />
                    End stream
                </Button>
            }
        />
    );
}
