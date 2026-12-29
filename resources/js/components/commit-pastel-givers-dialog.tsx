import { Link } from '@inertiajs/react';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { index } from '@/actions/App/Http/Controllers/CommitPastelController';
import { PastelBreakdown } from '@/components/pastel-collection';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { UserAvatar } from '@/components/user-avatar';
import { UserPreview } from '@/components/user-preview';
import { exactCountTitle, formatCount, formatExactCount } from '@/lib/numbers';
import { show } from '@/routes/user';
import type { Commit, CursorPaginated, User } from '@/types';

type PastelGiver = Pick<User, 'id' | 'name' | 'handle' | 'avatar_url'> & {
    pasteis: number;
};

/**
 * Who gave one of the viewer's own commits pastéis and how many each, latest first, opened from the pastel count.
 *
 * Pastéis given before givers were recorded, or by people across a block, only count, so the list can name fewer.
 */
export function CommitPastelGiversDialog({
    commit,
    count,
    diamond,
    frosted,
    children,
}: {
    commit: Pick<Commit, 'id'>;
    count: number;
    diamond: number;
    frosted: number;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const [givers, setGivers] = useState<PastelGiver[]>([]);
    const [cursor, setCursor] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    // Counts the openings, so a page still loading when the dialog closed can't land in a later opening's list.
    const opening = useRef(0);

    const load = async (next: string | null = null) => {
        const current = opening.current;
        setLoading(true);
        setFailed(false);
        try {
            const response = await fetch(
                index(commit, { query: { cursor: next } }).url,
                { headers: { Accept: 'application/json' } },
            );
            if (!response.ok) throw new Error('Unable to load pastéis');
            const data =
                (await response.json()) as CursorPaginated<PastelGiver>;
            if (current !== opening.current) return;
            setGivers((previous) =>
                next ? [...previous, ...data.data] : data.data,
            );
            setCursor(data.next_cursor);
        } catch {
            if (current === opening.current) setFailed(true);
        } finally {
            if (current === opening.current) setLoading(false);
        }
    };

    // Loads again each time it opens, so pastéis given in the meantime show up.
    const onOpenChange = (next: boolean) => {
        opening.current += 1;
        setOpen(next);
        if (next) {
            setGivers([]);
            setCursor(null);
            void load();
        }
    };

    const listed = givers.reduce((sum, giver) => sum + giver.pasteis, 0);
    const unlisted =
        !loading && !failed && cursor === null ? count - listed : 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>{children}</DialogTrigger>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-sm">
                <DialogHeader className="text-left">
                    <DialogTitle className="text-base font-semibold">
                        Pastéis from
                    </DialogTitle>
                    <DialogDescription>
                        This commit got{' '}
                        <span title={exactCountTitle(count)}>
                            {formatCount(count)}
                        </span>{' '}
                        {count === 1 ? 'pastel' : 'pastéis'}.
                    </DialogDescription>
                </DialogHeader>

                <PastelBreakdown
                    total={count}
                    diamond={diamond}
                    frosted={frosted}
                    animated={open}
                />

                <ul data-test="pastel-givers" className="-mx-2">
                    {givers.map((giver) => (
                        <li key={giver.id}>
                            <UserPreview
                                user={{ handle: giver.handle }}
                                className="block"
                            >
                                <Link
                                    prefetch
                                    href={show(giver)}
                                    onClick={() => setOpen(false)}
                                    className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-accent"
                                >
                                    <UserAvatar
                                        user={giver}
                                        className="size-9"
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium">
                                            {giver.name}
                                        </span>
                                        <span className="block truncate font-mono text-[13px] text-muted-foreground">
                                            @{giver.handle}
                                        </span>
                                    </span>
                                    <span
                                        aria-label={`${formatExactCount(giver.pasteis)} ${giver.pasteis === 1 ? 'pastel' : 'pastéis'}`}
                                        className="inline-flex shrink-0 items-center gap-1 font-mono text-[13px] text-muted-foreground tabular-nums"
                                    >
                                        <img
                                            src="/pastel-de-nata.svg"
                                            alt=""
                                            width={16}
                                            height={16}
                                            className="size-4 object-contain"
                                        />
                                        {formatCount(giver.pasteis)}
                                    </span>
                                </Link>
                            </UserPreview>
                        </li>
                    ))}
                    {loading &&
                        Array.from(
                            {
                                length: Math.max(
                                    1,
                                    Math.min(count - listed, 3),
                                ),
                            },
                            (_, row) => (
                                <li
                                    key={row}
                                    aria-hidden
                                    className="flex items-center gap-3 px-2 py-2 motion-safe:animate-pulse"
                                >
                                    <span className="size-9 rounded-full bg-muted" />
                                    <span className="h-3 w-2/5 rounded bg-muted" />
                                </li>
                            ),
                        )}
                </ul>

                {unlisted > 0 && (
                    <p
                        data-test="pastel-givers-unlisted"
                        className="font-mono text-[13px] text-muted-foreground"
                    >
                        +{formatCount(unlisted)} more from people not listed
                    </p>
                )}
                {loading && (
                    <p role="status" className="sr-only">
                        Loading pastéis…
                    </p>
                )}
                {failed && (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center gap-3"
                    >
                        <p className="font-mono text-[13px] text-muted-foreground">
                            fatal: could not load pastéis
                        </p>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void load(cursor)}
                        >
                            Try again
                        </Button>
                    </div>
                )}
                {!loading && !failed && cursor && (
                    <button
                        type="button"
                        onClick={() => void load(cursor)}
                        className="-ml-2 flex items-center self-start rounded-md px-2 py-0.5 text-[13px] font-medium text-primary transition-colors hover:bg-primary-soft"
                    >
                        Show more
                    </button>
                )}
            </DialogContent>
        </Dialog>
    );
}
