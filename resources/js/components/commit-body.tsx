import { usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { CertificateText } from '@/components/certificate-text';
import { CodeBlock } from '@/components/code-block';
import { LinkifiedText } from '@/components/linkified-text';
import { NataNullersCard } from '@/components/nata-nullers-card';
import { bodyBlocks } from '@/lib/code';
import { emojify } from '@/lib/emoji';
import { cn } from '@/lib/utils';
import type { BodySegment, Commit } from '@/types';
import type { GuildMentions } from '@/types/guild';

export function CommitBody({
    segments,
    mentions,
    organizationMentions = null,
    guildMentions,
    className,
    isStatic = false,
    linksEveryMention = true,
}: {
    segments: BodySegment[];
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    className?: string;
    isStatic?: boolean;
    /**
     * Whether a mention of anyone else links to their page too, as in commits, or stays text, as in remotes.
     */
    linksEveryMention?: boolean;
}) {
    return (
        <div
            data-commit-body
            className={cn(
                'overflow-clip leading-relaxed wrap-break-word whitespace-pre-wrap [overflow-clip-margin:4px]',
                className,
            )}
        >
            {bodyBlocks(segments).map((block, index) =>
                block.quoted ? (
                    <blockquote
                        key={index}
                        className="my-1 min-h-[1lh] border-l-2 border-(--lane-5) pl-3"
                    >
                        <BodySegments
                            segments={block.segments}
                            mentions={mentions}
                            organizationMentions={organizationMentions}
                            guildMentions={guildMentions}
                            isStatic={isStatic}
                            linksEveryMention={linksEveryMention}
                        />
                    </blockquote>
                ) : (
                    <BodySegments
                        key={index}
                        segments={block.segments}
                        mentions={mentions}
                        organizationMentions={organizationMentions}
                        guildMentions={guildMentions}
                        isStatic={isStatic}
                        linksEveryMention={linksEveryMention}
                    />
                ),
            )}
        </div>
    );
}

/**
 * A translation is plain text, so a verified score commit lends its mark to the translated block and stays unfolded.
 */
export function carryScore(
    own: BodySegment[],
    segments: BodySegment[],
    previewSegments: BodySegment[] | null,
): { segments: BodySegment[]; previewSegments: BodySegment[] | null } {
    const marked = own.find(
        (segment) =>
            segment.type === 'block' &&
            segment.language === 'nata-nullers' &&
            segment.score !== undefined,
    );

    if (marked?.type !== 'block') {
        return { segments, previewSegments };
    }

    return {
        segments: segments.map((segment) =>
            segment.type === 'block' && segment.language === 'nata-nullers'
                ? { ...segment, score: marked.score }
                : segment,
        ),
        previewSegments: null,
    };
}

export function BodySegments({
    segments,
    mentions,
    organizationMentions = null,
    guildMentions,
    isStatic = false,
    linksEveryMention = true,
}: {
    segments: BodySegment[];
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    isStatic?: boolean;
    linksEveryMention?: boolean;
}) {
    const { auth } = usePage().props;

    return (
        <>
            {segments.map((segment, index) => {
                switch (segment.type) {
                    case 'text':
                        return (
                            <LinkifiedText
                                key={index}
                                text={emojify(segment.text)}
                                mentions={mentions}
                                organizationMentions={organizationMentions}
                                guildMentions={guildMentions}
                                pasteisMode={Boolean(auth.pasteis)}
                                isStatic={isStatic}
                                linksEveryMention={linksEveryMention}
                            />
                        );
                    case 'code':
                        return (
                            <code
                                key={index}
                                className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.875em]"
                            >
                                <CertificateText text={segment.code} />
                            </code>
                        );
                    case 'block':
                        // Only a block the server marked with a score is a card; any other stays the code it was written as.
                        if (
                            segment.language === 'nata-nullers' &&
                            segment.score !== undefined
                        ) {
                            return (
                                <NataNullersCard
                                    key={index}
                                    score={segment.score}
                                    isStatic={isStatic}
                                />
                            );
                        }

                        return (
                            <CodeBlock
                                key={index}
                                html={segment.html}
                                fullHtml={segment.fullHtml}
                                language={segment.language}
                                filename={segment.filename}
                                isCopyable={!isStatic}
                            />
                        );
                }
            })}
        </>
    );
}

/**
 * A body too long to show whole in a list comes with its first lines as a preview, unfolded on demand.
 */
export function FoldedCommitBody({
    segments,
    previewSegments,
    mentions,
    organizationMentions = null,
    guildMentions,
    className,
}: {
    segments: BodySegment[];
    previewSegments: BodySegment[] | null;
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    className?: string;
}) {
    const [isUnfolded, setIsUnfolded] = useState(false);
    const bodyRef = useRef<HTMLDivElement>(null);

    if (previewSegments === null) {
        return (
            <CommitBody
                segments={segments}
                mentions={mentions}
                organizationMentions={organizationMentions}
                guildMentions={guildMentions}
                className={className}
            />
        );
    }

    // The button goes away, so focus moves to what was unfolded: the commit card, which the keyboard shortcuts walk,
    // or the body itself inside a reply, which they don't.
    const unfold = (button: HTMLButtonElement) => {
        const card = button.closest<HTMLElement>('[data-reply], [data-commit]');

        setIsUnfolded(true);

        if (card?.matches('[data-commit]')) {
            card.focus({ preventScroll: true });
        } else {
            requestAnimationFrame(() =>
                bodyRef.current?.focus({ preventScroll: true }),
            );
        }
    };

    return (
        <div ref={bodyRef} tabIndex={-1} className="outline-none">
            <CommitBody
                segments={
                    isUnfolded
                        ? segments
                        : withFullBlocks(previewSegments, segments)
                }
                mentions={mentions}
                organizationMentions={organizationMentions}
                guildMentions={guildMentions}
                className={className}
            />
            {!isUnfolded && (
                <button
                    type="button"
                    onClick={(event) => unfold(event.currentTarget)}
                    className="mt-0.5 text-[15px] font-medium text-primary hover:underline"
                    data-test="show-more"
                >
                    Show more
                </button>
            )}
        </div>
    );
}

/**
 * The preview is the start of the body, so its code blocks are the body's first ones, in order. The last may be cut
 * to its first lines; each gets the whole block to copy.
 */
function withFullBlocks(
    previewSegments: BodySegment[],
    segments: BodySegment[],
): BodySegment[] {
    const blocks = segments.filter((segment) => segment.type === 'block');
    let index = 0;

    const preview = previewSegments.map((segment) =>
        segment.type === 'block'
            ? { ...segment, fullHtml: blocks[index++]?.html }
            : segment,
    );
    const last = preview.at(-1);
    const previous = preview.at(-2);

    // A faded block already shows that it continues; keep the ellipsis for completed blocks and prose.
    return last?.type === 'text' &&
        last.text.trim() === '…' &&
        previous?.type === 'block' &&
        previous.fullHtml !== undefined &&
        previous.fullHtml !== previous.html
        ? preview.slice(0, -1)
        : preview;
}

export function CommitBodyExcerpt({
    segments,
    previewSegments = null,
    className,
}: {
    segments: BodySegment[];
    previewSegments?: BodySegment[] | null;
    className?: string;
}) {
    const bodyRef = useRef<HTMLDivElement>(null);
    const [isClamped, setIsClamped] = useState(false);

    useEffect(() => {
        const body = bodyRef.current;

        if (!body) {
            return;
        }

        const observer = new ResizeObserver(() =>
            setIsClamped(body.scrollHeight > body.clientHeight),
        );
        observer.observe(body);

        return () => observer.disconnect();
    }, []);

    return (
        <div
            ref={bodyRef}
            className={cn(
                'overflow-hidden',
                className,
                previewSegments !== null
                    ? 'mask-b-from-[calc(100%-3rem)] mask-b-to-[calc(100%+0.75rem)]'
                    : isClamped && 'mask-b-from-60%',
            )}
        >
            <CommitBody
                segments={previewSegments ?? segments}
                mentions={null}
                className="flow-root text-[15px]"
                isStatic
            />
        </div>
    );
}
