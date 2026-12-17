import type { BodySegment } from '@/types';
import { maxImages } from './read-picked-images.ts';

// Keep in sync with app/Services/ImageReferences.php. Alt text escapes backslashes, brackets and line breaks.
const pattern = /!\(([1-9][0-9]*)\)\[((?:\\.|[^\\\]\r\n])*)\]/g;

function escapeAlt(alt: string): string {
    return alt
        .replace(/\\/g, '\\\\')
        .replace(/\]/g, '\\]')
        .replace(/`/g, '\\b')
        .replace(/\r\n|\r|\n/g, '\\n');
}

function unescapeAlt(alt: string): string {
    return alt.replace(/\\([nb\]\\])/g, (_match, escaped: string) =>
        escaped === 'n' ? '\n' : escaped === 'b' ? '`' : escaped,
    );
}

/** The token written into a body to place an attached image. */
export function imageReference(index: number, alt: string | null): string {
    return `!(${index})[${alt === null ? '' : escapeAlt(alt)}]`;
}

/**
 * Splits prose into text and image reference segments. References past the last image slot stay as text, so a body
 * written before its images are attached keeps exactly what the author typed.
 */
export function splitImageReferences(prose: string): BodySegment[] {
    const matches = [...prose.matchAll(pattern)];

    if (matches.length === 0) {
        return [{ type: 'text', text: prose }];
    }

    const segments: BodySegment[] = [];
    let offset = 0;

    for (const match of matches) {
        const token = match[0];
        const position = match.index ?? 0;

        if (position > offset) {
            segments.push({
                type: 'text',
                text: prose.slice(offset, position),
            });
        }

        const index = Number(match[1]);

        const alt = unescapeAlt(match[2]).trim();

        if (index > maxImages) {
            segments.push({ type: 'text', text: token });
        } else {
            segments.push({
                type: 'image',
                index,
                alt: alt === '' ? null : alt,
            });
        }

        offset = position + token.length;
    }

    if (offset < prose.length) {
        segments.push({ type: 'text', text: prose.slice(offset) });
    }

    return segments;
}

/** Applies the image reference tokenizer to prose only, leaving code and code blocks alone. */
export function imageReferences(segments: BodySegment[]): BodySegment[] {
    return segments.flatMap((segment) =>
        segment.type === 'text'
            ? splitImageReferences(segment.text)
            : [segment],
    );
}

/** The 1-based positions of the attached images a body places inline. */
export function referencedImageIndexes(segments: BodySegment[]): Set<number> {
    const indexes: number[] = [];

    for (const segment of segments) {
        if (segment.type === 'image') {
            indexes.push(segment.index);
        }
    }

    return new Set(indexes);
}
