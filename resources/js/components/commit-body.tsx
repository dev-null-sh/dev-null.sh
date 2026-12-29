import { usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { CertificateText } from '@/components/certificate-text';
import { CodeBlock } from '@/components/code-block';
import { BodyImage } from '@/components/commit-body-image';
import type { ShownImage } from '@/components/commit-images';
import { LinkifiedText } from '@/components/linkified-text';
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
    images = [],
    onImageOpen,
    className,
    isStatic = false,
    linksEveryMention = true,
}: {
    segments: BodySegment[];
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    images?: ShownImage[];
    onImageOpen?: (index: number) => void;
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
                            images={images}
                            onImageOpen={onImageOpen}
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
                        images={images}
                        onImageOpen={onImageOpen}
                        isStatic={isStatic}
                        linksEveryMention={linksEveryMention}
                    />
                ),
            )}
        </div>
    );
}

export function BodySegments({
    segments,
    mentions,
    organizationMentions = null,
    guildMentions,
    images = [],
    onImageOpen,
    isStatic = false,
    linksEveryMention = true,
}: {
    segments: BodySegment[];
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    images?: ShownImage[];
    onImageOpen?: (index: number) => void;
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
                    case 'image':
                        return (
                            <BodyImage
                                key={index}
                                segment={segment}
                                image={images[segment.index - 1]}
                                onImageOpen={onImageOpen}
                                pasteisMode={Boolean(auth.pasteis)}
                            />
                        );
                    case 'block':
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
 * A body too long to show whole in a list comes with its first lines as a preview, unfolded on demand. A caller that
 * already shows the rest elsewhere, such as a feed's image footnotes, can keep the preview without the control.
 */
export function FoldedCommitBody({
    segments,
    previewSegments,
    mentions,
    organizationMentions = null,
    guildMentions,
    images = [],
    onImageOpen,
    className,
    canUnfold = true,
    onUnfoldChange,
}: {
    segments: BodySegment[];
    previewSegments: BodySegment[] | null;
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    images?: ShownImage[];
    onImageOpen?: (index: number) => void;
    className?: string;
    canUnfold?: boolean;
    onUnfoldChange?: (isUnfolded: boolean) => void;
}) {
    const [isUnfolded, setIsUnfolded] = useState(false);
    const bodyRef = useRef<HTMLDivElement>(null);

    if (!previewSegments || sameSegments(previewSegments, segments)) {
        return (
            <CommitBody
                segments={segments}
                mentions={mentions}
                organizationMentions={organizationMentions}
                guildMentions={guildMentions}
                images={images}
                onImageOpen={onImageOpen}
                className={className}
            />
        );
    }

    // The button goes away, so focus moves to what was unfolded: the commit card, which the keyboard shortcuts walk,
    // or the body itself inside a reply, which they don't.
    const unfold = (button: HTMLButtonElement) => {
        const card = button.closest<HTMLElement>('[data-reply], [data-commit]');

        setIsUnfolded(true);
        onUnfoldChange?.(true);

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
                images={images}
                onImageOpen={onImageOpen}
                className={className}
            />
            {!isUnfolded && canUnfold && (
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

/** A preview that already carries every segment must not offer a “Show more” that reveals nothing. */
function sameSegments(preview: BodySegment[], full: BodySegment[]): boolean {
    if (preview.length !== full.length) {
        return false;
    }

    for (const [index, segment] of preview.entries()) {
        const other = full[index];

        if (other === undefined || !sameSegment(segment, other)) {
            return false;
        }
    }

    return true;
}

function sameSegment(preview: BodySegment, full: BodySegment): boolean {
    if (preview.type !== full.type) {
        return false;
    }

    if (preview.type === 'text') {
        return full.type === 'text' && preview.text === full.text;
    }

    if (preview.type === 'code') {
        return full.type === 'code' && preview.code === full.code;
    }

    if (preview.type === 'image') {
        return (
            full.type === 'image' &&
            preview.index === full.index &&
            preview.alt === full.alt &&
            preview.visibleHeight === full.visibleHeight
        );
    }

    return (
        full.type === 'block' &&
        preview.language === full.language &&
        preview.filename === full.filename &&
        preview.html === full.html &&
        preview.fullHtml === full.fullHtml
    );
}

/** Image references and their alt descriptions are not prose, so leaving only more images does not merit a control. */
export function hasHiddenProse(
    preview: BodySegment[],
    full: BodySegment[],
): boolean {
    return visibleProse(preview) !== visibleProse(full);
}

function visibleProse(segments: BodySegment[]): string {
    return segments
        .flatMap((segment) => {
            if (segment.type === 'image') {
                return [];
            }

            if (segment.type === 'text') {
                return [segment.text];
            }

            if (segment.type === 'code') {
                return [segment.code];
            }

            return [segment.html];
        })
        .join('\u0000');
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

/**
 * Excerpts are clamped previews with no room for inline pictures, and the grid beside one shows every image, so an
 * image reference would only surface as its raw markdown. Drop it the same way a folded preview does.
 */
function withoutImages(segments: BodySegment[]): BodySegment[] {
    return segments.filter((segment) => segment.type !== 'image');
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
                segments={withoutImages(previewSegments ?? segments)}
                mentions={null}
                className="flow-root text-[15px]"
                isStatic
            />
        </div>
    );
}
