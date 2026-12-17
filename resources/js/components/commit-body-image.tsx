import { ChevronDown } from 'lucide-react';
import { type MouseEvent, type ReactNode, useState } from 'react';
import {
    CommitImageThumbnail,
    type ShownImage,
} from '@/components/commit-images';
import { InlineText } from '@/components/linkified-text';
import { emojify } from '@/lib/emoji';
import { imageReference } from '@/lib/image-references';
import { cn } from '@/lib/utils';
import type { BodySegment } from '@/types';

/** Keep in sync with FeedBodies::FEED_IMAGE_WIDTH. */
const feedImageWidth = 530;

/** A caption is one text line plus its margin; a cropped feed gives that room back to the image. */
const feedImageCaptionHeight = 24;

/** An image reference placed among the words of a body, with its caption and any in-feed crop. */
export function BodyImage({
    segment,
    image,
    onImageOpen,
    pasteisMode,
}: {
    segment: Extract<BodySegment, { type: 'image' }>;
    image: ShownImage | undefined;
    onImageOpen?: (index: number) => void;
    pasteisMode: boolean;
}) {
    const [isExpanded, setIsExpanded] = useState(false);

    if (!image) {
        return (
            <span className="font-mono text-muted-foreground">
                {imageReference(segment.index, segment.alt)}
            </span>
        );
    }

    const alt = segment.alt
        ? emojify(segment.alt)
        : image.description
          ? emojify(image.description)
          : `Attached image ${segment.index}`;
    const isCropped = segment.visibleHeight !== undefined && !isExpanded;

    return (
        <figure className="my-3">
            <ImageFrame
                segment={
                    isExpanded
                        ? { ...segment, visibleHeight: undefined }
                        : segment
                }
                image={image}
                alt={alt}
                onImageOpen={onImageOpen}
                onExpand={isCropped ? () => setIsExpanded(true) : undefined}
            />
            {segment.alt && !isCropped && (
                <figcaption className="mt-1 text-sm text-muted-foreground">
                    <InlineText text={alt} pasteisMode={pasteisMode} />
                </figcaption>
            )}
        </figure>
    );
}

function ImageFrame({
    segment,
    image,
    alt,
    onImageOpen,
    onExpand,
}: {
    segment: Extract<BodySegment, { type: 'image' }>;
    image: ShownImage;
    alt: string;
    onImageOpen?: (index: number) => void;
    onExpand?: () => void;
}) {
    const cropWidth =
        image.width === undefined
            ? undefined
            : Math.min(image.width, feedImageWidth);
    const naturalHeight =
        image.width !== undefined && image.height !== undefined
            ? Math.max(
                  1,
                  Math.floor(
                      (image.height / image.width) *
                          Math.min(image.width, feedImageWidth),
                  ),
              )
            : undefined;
    const height =
        segment.visibleHeight === undefined
            ? undefined
            : Math.min(
                  segment.visibleHeight +
                      (segment.alt ? feedImageCaptionHeight : 0),
                  naturalHeight ?? Number.POSITIVE_INFINITY,
              );
    const aspectRatio =
        cropWidth !== undefined && height !== undefined
            ? `${cropWidth} / ${height}`
            : undefined;

    const thumbnail = (
        <CommitImageThumbnail
            image={image}
            alt={alt}
            isSingle
            className={cn(
                height === undefined
                    ? 'max-h-[max(24rem,calc(100cqw*512/530))] w-auto max-w-full rounded-lg border object-contain'
                    : 'h-auto w-full max-w-full object-contain',
            )}
        />
    );

    if (height === undefined) {
        return (
            <span className="relative inline-block max-w-full">
                <ImageLink
                    image={image}
                    index={segment.index}
                    onImageOpen={onImageOpen}
                >
                    {thumbnail}
                </ImageLink>
            </span>
        );
    }

    const label = `Expand image${segment.alt ? `: ${segment.alt}` : ''}`;
    const expand = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onExpand?.();
    };

    return (
        <span
            data-image-crop
            style={{ aspectRatio, maxWidth: cropWidth }}
            className="relative block max-w-full overflow-hidden rounded-lg border"
        >
            {thumbnail}
            <span
                aria-hidden
                data-image-scrim
                className="feed-image-scrim pointer-events-none absolute inset-x-0 bottom-0"
            />
            {onExpand && (
                <button
                    type="button"
                    data-image-expand-surface
                    data-image-expand
                    aria-label={label}
                    onClick={expand}
                    className="group absolute inset-0 z-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                >
                    <span
                        aria-hidden
                        data-image-chevron
                        className="pointer-events-none absolute bottom-2 left-1/2 flex size-7 -translate-x-1/2 items-center justify-center rounded-full border border-foreground/20 bg-card/95 text-foreground shadow-sm transition-colors group-hover:bg-accent group-hover:text-accent-foreground"
                    >
                        <ChevronDown className="size-4" />
                    </span>
                </button>
            )}
        </span>
    );
}

function ImageLink({
    image,
    index,
    onImageOpen,
    children,
}: {
    image: ShownImage;
    index: number;
    onImageOpen?: (index: number) => void;
    children: ReactNode;
}) {
    if (!onImageOpen) {
        return children;
    }

    return (
        <a
            href={image.url}
            onClick={(event) => {
                if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                ) {
                    return;
                }

                event.preventDefault();
                onImageOpen(index - 1);
            }}
            className="relative inline-block max-w-full"
        >
            {children}
        </a>
    );
}
