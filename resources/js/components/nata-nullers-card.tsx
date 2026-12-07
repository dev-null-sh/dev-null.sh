import { Link } from '@inertiajs/react';
import { BadgeCheck, Gamepad2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { WordmarkText } from '@/components/wordmark-text';
import app from '@/routes/app';

/**
 * Inside a link (a quoted commit) the pill and the line cannot be links themselves.
 */
function Action({
    isStatic,
    className,
    children,
}: {
    isStatic: boolean;
    className: string;
    children: ReactNode;
}) {
    return isStatic ? (
        <span className={className}>{children}</span>
    ) : (
        <Link href={app.index()} className={className}>
            {children}
        </Link>
    );
}

/**
 * A verified high score drawn like the card in the mobile app, so the same result looks the same wherever it is shown.
 */
export function NataNullersCard({
    score,
    isStatic = false,
}: {
    score: number;
    isStatic?: boolean;
}) {
    const formatted = score.toLocaleString('en-US');

    return (
        <div data-nata-nullers className="my-2 font-sans whitespace-normal">
            <div
                data-test="nata-nullers-card"
                className="rounded-xl border border-[#a35a12]/40 bg-[#fdf3d7] p-4 dark:border-[#f5c463]/40 dark:bg-[#2b2312]"
            >
                <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-semibold text-[#a35a12] dark:text-[#f5c463]">
                        Nata Nu/
                        <span className="text-transparent [-webkit-text-stroke:max(1px,0.035em)_#a35a12] dark:[-webkit-text-stroke:max(1px,0.035em)_#f5c463]">
                            /
                        </span>
                        ers
                    </span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <BadgeCheck className="size-3.5" aria-hidden="true" />
                        Signed by their device
                    </span>
                </div>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <div className="font-mono text-4xl leading-none font-bold tabular-nums">
                            {formatted}
                        </div>
                        <div className="mt-1 text-sm text-muted-foreground">
                            high score
                        </div>
                    </div>
                    <Action
                        isStatic={isStatic}
                        className="flex items-center gap-1.5 rounded-full bg-[#a35a12] px-4 py-2 text-sm font-semibold text-white no-underline dark:bg-[#f5c463] dark:text-[#111112]"
                    >
                        <Gamepad2 className="size-4" aria-hidden="true" />
                        Beat {formatted}
                    </Action>
                </div>
            </div>
            <Action
                isStatic={isStatic}
                className="text-sm text-muted-foreground hover:underline"
            >
                Play Nata Nu//ers in the <WordmarkText>/dev/null</WordmarkText>{' '}
                app
            </Action>
        </div>
    );
}
