import assert from 'node:assert/strict';
import { App } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vite-plus/test';
import {
    CommitBody,
    CommitBodyExcerpt,
} from '../../resources/js/components/commit-body';
import type { ShownImage } from '../../resources/js/components/commit-images';
import type { BodySegment } from '../../resources/js/types';

function renderBody(
    segments: BodySegment[],
    images: ShownImage[] = [],
    onImageOpen?: (index: number) => void,
    pasteis: unknown = null,
) {
    return renderToStaticMarkup(
        <App
            initialComponent={() => (
                <CommitBody
                    segments={segments}
                    mentions={null}
                    images={images}
                    onImageOpen={onImageOpen}
                />
            )}
            initialPage={
                {
                    component: 'Preview',
                    url: '/',
                    version: null,
                    props: {
                        errors: {},
                        auth: { user: null, pasteis, isAdmin: false },
                    },
                    clearHistory: false,
                    encryptHistory: false,
                } as unknown as ComponentProps<typeof App>['initialPage']
            }
        />,
    );
}

function renderExcerpt(segments: BodySegment[]) {
    return renderToStaticMarkup(
        <App
            initialComponent={() => <CommitBodyExcerpt segments={segments} />}
            initialPage={
                {
                    component: 'Preview',
                    url: '/',
                    version: null,
                    props: {
                        errors: {},
                        auth: { user: null, pasteis: null, isAdmin: false },
                    },
                    clearHistory: false,
                    encryptHistory: false,
                } as unknown as ComponentProps<typeof App>['initialPage']
            }
        />,
    );
}

const images: ShownImage[] = [
    { id: 'first', url: '/images/first.webp', description: null },
    { id: 'second', url: '/images/second.webp', description: null },
];

test('renders an inline image where the body places it', () => {
    const markup = renderBody(
        [
            { type: 'text', text: 'Coffee ' },
            { type: 'image', index: 1, alt: 'Woke up to Coffee' },
            { type: 'text', text: ' then code.' },
        ],
        images,
    );

    assert.match(markup, /<figure/);
    assert.match(markup, /alt="Woke up to Coffee"/);
    assert.match(markup, /src="\/images\/first\.webp"/);
    assert.match(markup, /Woke up to Coffee<\/figcaption>/);
});

test('uses a generic alt and no caption when the reference has no text', () => {
    const markup = renderBody([{ type: 'image', index: 2, alt: null }], images);

    assert.match(markup, /alt="Attached image 2"/);
    assert.match(markup, /src="\/images\/second\.webp"/);
    assert.doesNotMatch(markup, /<figcaption/);
});

test('formats emoji, pasteis and the wordmark in an image caption', () => {
    const markup = renderBody(
        [{ type: 'image', index: 1, alt: ':smile: pasteis /dev/null' }],
        images,
        undefined,
        { remaining: 1, day: '2026-11-26' },
    );

    assert.match(markup, /alt="😄 pasteis \/dev\/null"/);
    assert.match(markup, /😄/);
    assert.match(markup, /pastel-de-nata\.svg/);
    assert.match(markup, /title="\/dev\/null"/);
    assert.match(markup, /text-transparent/);
});

test('keeps an unresolved reference as literal text', () => {
    const markup = renderBody([
        { type: 'text', text: 'Before ' },
        { type: 'image', index: 1, alt: 'Later' },
    ]);

    assert.match(markup, /Before/);
    assert.match(markup, /!\(1\)\[Later\]/);
    assert.doesNotMatch(markup, /<figure/);
});

test('keeps escaped brackets and backslashes in an unresolved reference', () => {
    const markup = renderBody([{ type: 'image', index: 1, alt: 'a]b\\c' }]);

    assert.match(markup, /!\(1\)\[a\\\]b\\\\c\]/);
});

test('clips, shades, and expands a partly shown feed image in place', () => {
    const markup = renderBody(
        [{ type: 'image', index: 1, alt: 'Tall', visibleHeight: 280 }],
        [{ ...images[0], width: 530, height: 600 }],
        () => {},
    );

    assert.match(markup, /data-image-crop/);
    assert.match(markup, /data-image-scrim/);
    assert.match(markup, /feed-image-scrim pointer-events-none/);
    assert.match(markup, /data-image-expand-surface/);
    assert.match(markup, /data-image-expand/);
    assert.match(markup, /border-foreground\/20 bg-card\/95/);
    assert.doesNotMatch(markup, /mask-b-from-/);
    assert.match(markup, /aspect-ratio:530 \/ 304/);
    assert.match(markup, /max-width:530px/);
    assert.doesNotMatch(markup, /style="[^"]*height:\d+px/);
    assert.doesNotMatch(markup, /<a href="\/images\/first\.webp"/);
    assert.equal(
        markup.match(/<button type="button" data-image-expand-surface/g)
            ?.length,
        1,
    );
    assert.match(
        markup,
        /data-image-expand="true" aria-label="Expand image: Tall"/,
    );
    assert.match(markup, /data-image-chevron/);
    assert.match(markup, /<button[^>]*group[^>]*>[\s\S]*data-image-chevron/);
    assert.doesNotMatch(markup, /<figcaption/);
});

test('never leaves empty space below a wide cropped image', () => {
    const markup = renderBody(
        [
            {
                type: 'image',
                index: 1,
                alt: 'Beyond the sea',
                visibleHeight: 209,
            },
        ],
        [{ ...images[0], width: 1100, height: 461 }],
        () => {},
    );

    assert.match(markup, /data-image-crop/);
    assert.match(markup, /aspect-ratio:530 \/ 222/);
    assert.match(markup, /max-width:530px/);
    assert.doesNotMatch(markup, /style="[^"]*height:\d+px/);
});

test('leaves a whole body image uncropped and captioned', () => {
    const markup = renderBody(
        [{ type: 'image', index: 1, alt: 'Whole' }],
        [{ ...images[0], width: 530, height: 600 }],
    );

    assert.doesNotMatch(markup, /data-image-crop/);
    assert.doesNotMatch(markup, /data-image-scrim/);
    assert.doesNotMatch(markup, /data-image-expand/);
    assert.match(markup, /Whole<\/figcaption>/);
});

test('hides image references from clamped excerpts', () => {
    const markup = renderExcerpt([
        { type: 'text', text: 'Coffee ' },
        { type: 'image', index: 1, alt: 'Woke up to Coffee' },
        { type: 'text', text: ' then code.' },
    ]);

    assert.match(markup, /Coffee/);
    assert.match(markup, /then code\./);
    assert.doesNotMatch(markup, /!\[Woke up to Coffee\]\(1\)/);
    assert.doesNotMatch(markup, /!\(1\)\[Woke up to Coffee\]/);
    assert.doesNotMatch(markup, /<figure/);
});
