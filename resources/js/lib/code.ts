import type { BodySegment } from '@/types';
import { imageReferences } from './image-references.ts';

// Keep in sync with app/Services/CodeSpans.php: a fenced code block, from a line starting with ``` or more (and maybe
// a language) to a line that is only as many backticks or more, so a block can hold a shorter fence, or inline code
// between two backticks on one line.
const committedCode = String.raw`(?<![^\n])(\`{3,})[^\`\r\n]*\r?\n(?:[\s\S]*?\r?\n)?\2\`*[ \t]*(?![^\r\n])|\`[^\`\r\n]+\``;
const codePattern = new RegExp(`(${committedCode})`);
// While typing, a block or inline code that isn't closed yet also runs to the end of the text.
const typedCodePattern = new RegExp(
    `(${committedCode}|${String.raw`(?<![^\n])\`\`\`[\s\S]*$|\`[^\`\r\n]*$`})`,
);

/**
 * Splits the text into prose and code, alternating: even indexes are prose (maybe empty), odd ones are code. The
 * fence the pattern captures to close a block isn't a part.
 */
export function splitCode(text: string, pattern = codePattern): string[] {
    return text.split(pattern).filter((_, index) => index % 3 !== 2);
}

const isBlock = (part: string | undefined): boolean =>
    part?.startsWith('```') ?? false;

function escapeHtml(text: string): string {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function block(part: string): BodySegment {
    const lines = part.replaceAll('\r\n', '\n').split('\n');
    const tokens = [
        ...lines[0]
            .replace(/^`+/, '')
            .matchAll(
                /\{[^}]*\}|([A-Za-z][\w-]*)=(?:"([^"]*)"|'([^']*)')|([^ \t{]+)/g,
            ),
    ];
    const language = tokens[0]?.[4] ?? null;
    const attributes = new Map<string, string>();

    for (const [, key, double, single] of tokens) {
        const value = double ?? single;

        if (key !== undefined && value !== '' && !attributes.has(key)) {
            attributes.set(key, value);
        }
    }

    return {
        type: 'block',
        language,
        filename: attributes.get('title') ?? attributes.get('filename') ?? null,
        html: escapeHtml(lines.slice(1, -1).join('\n')),
    };
}

/**
 * Applies the callback to prose, leaving committed code as written, just like the server.
 */
export function mapProse(
    text: string,
    callback: (prose: string) => string,
): string {
    return splitCode(text)
        .map((part, index) => (index % 2 === 0 ? callback(part) : part))
        .join('');
}

function blankCode(text: string, pattern: RegExp): string {
    return splitCode(text, pattern)
        .map((part, index) =>
            index % 2 === 0 ? part : ' '.repeat(part.length),
        )
        .join('');
}

/** Replaces code with spaces to preserve prose offsets. */
export function withoutCode(text: string): string {
    return blankCode(text, codePattern);
}

/** Also blanks out unfinished code in a draft. */
export function withoutTypedCode(text: string): string {
    return blankCode(text, typedCodePattern);
}

/**
 * Applies the callback to the prose being typed only, leaving the code as written.
 */
export function mapTypedProse(
    text: string,
    callback: (prose: string) => string,
): string {
    return splitCode(text, typedCodePattern)
        .map((part, index) => (index % 2 === 0 ? callback(part) : part))
        .join('');
}

/**
 * Splits the text into segments the way the server does, with each code block escaped but not highlighted, since
 * only the server highlights code.
 */
export function bodySegments(text: string): BodySegment[] {
    const parts = splitCode(text);
    const segments: BodySegment[] = [];

    parts.forEach((part, index) => {
        if (index % 2 === 1) {
            segments.push(
                isBlock(part)
                    ? block(part)
                    : { type: 'code', code: part.slice(1, -1) },
            );

            return;
        }

        let prose = part;

        if (isBlock(parts[index - 1])) {
            prose = prose.replace(/^\r?\n/, '');
        }

        if (isBlock(parts[index + 1])) {
            prose = prose.replace(/\r?\n$/, '');
        }

        if (prose !== '') {
            segments.push({ type: 'text', text: prose });
        }
    });

    return imageReferences(segments);
}

export function hasCodeBlock(segments: BodySegment[]): boolean {
    return segments.some((segment) => segment.type === 'block');
}

/**
 * Images are block-level, so a newline immediately after one would add an empty line on top of the block break.
 * Drop that first newline; later ones stay as the blank lines the author wrote.
 */
function withoutImageBoundaryNewlines(segments: BodySegment[]): BodySegment[] {
    const flattened: BodySegment[] = [];
    let afterImage = false;

    for (const segment of segments) {
        if (segment.type !== 'text') {
            flattened.push(segment);
            afterImage = segment.type === 'image';

            continue;
        }

        for (const text of segment.text.split(/(?<=\n)/)) {
            if (!afterImage) {
                flattened.push({ type: 'text', text });

                continue;
            }

            afterImage = false;
            const trimmed = text.replace(/^\r?\n/, '');

            if (trimmed !== '') {
                flattened.push({ type: 'text', text: trimmed });
            }
        }
    }

    return flattened;
}

/**
 * Groups quoted prose lines without interpreting markers inside code or changing the stored segments.
 */
export function bodyBlocks(
    segments: BodySegment[],
): { quoted: boolean; segments: BodySegment[] }[] {
    const blocks: { quoted: boolean; segments: BodySegment[] }[] = [];
    let atLineStart = true;
    let quoted = false;

    for (const segment of withoutImageBoundaryNewlines(segments)) {
        if (
            atLineStart ||
            segment.type === 'block' ||
            segment.type === 'image'
        ) {
            quoted = segment.type === 'text' && segment.text.startsWith('>');
        }

        const content =
            atLineStart && quoted && segment.type === 'text'
                ? { ...segment, text: segment.text.replace(/^> ?/, '') }
                : segment;
        const previous = blocks.at(-1);

        if (previous?.quoted === quoted) {
            previous.segments.push(content);
        } else {
            const last = previous?.segments.at(-1);

            if (last?.type === 'text') {
                last.text = last.text.replace(/\r?\n$/, '');
            }

            blocks.push({ quoted, segments: [content] });
        }

        atLineStart =
            segment.type === 'block' ||
            segment.type === 'image' ||
            (segment.type === 'text' && segment.text.endsWith('\n'));
    }

    return blocks;
}

/**
 * The prose being typed, without the code.
 */
export function typedProse(text: string): string[] {
    return splitCode(text, typedCodePattern).filter(
        (_, index) => index % 2 === 0,
    );
}
