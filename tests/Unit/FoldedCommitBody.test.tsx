import assert from 'node:assert/strict';
import { App } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vite-plus/test';
import {
    FoldedCommitBody,
    hasHiddenProse,
} from '../../resources/js/components/commit-body';
import type { ShownImage } from '../../resources/js/components/commit-images';
import type { BodySegment } from '../../resources/js/types';
import type { GuildMentions } from '../../resources/js/types/guild';

function renderBody(
    segments: BodySegment[],
    previewSegments: BodySegment[] | null,
    guildMentions?: GuildMentions,
    images: ShownImage[] = [],
    canUnfold = true,
) {
    return renderToStaticMarkup(
        <App
            initialComponent={() => (
                <FoldedCommitBody
                    segments={segments}
                    previewSegments={previewSegments}
                    mentions={null}
                    guildMentions={guildMentions}
                    images={images}
                    canUnfold={canUnfold}
                />
            )}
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

const block = (html: string): BodySegment => ({
    type: 'block',
    language: 'bash',
    filename: null,
    html,
});

test('both folded and complete bodies keep their loaded guild badges inside quoted prose', () => {
    const segments: BodySegment[] = [{ type: 'text', text: '> #rust' }];
    const guildMentions = {
        rust: {
            handle: 'rust',
            name: 'Rustaceans',
            emoji: '🦀',
            icon_url: null,
        },
    };

    for (const preview of [null, segments]) {
        const markup = renderBody(segments, preview, guildMentions);

        assert.match(markup, /<blockquote/);
        assert.match(markup, /data-test="guild-mention"/);
        assert.match(markup, /Rustaceans/);
    }
});

test('a shortened code preview uses its continuation cue without a loose ellipsis', () => {
    const markup = renderBody(
        [block('echo before\necho after')],
        [block('echo before'), { type: 'text', text: '\n…' }],
    );
    assert.ok(markup.includes('mask-b-from-'));
    assert.ok(markup.includes('echo before'));
    assert.ok(!markup.includes('echo after'));
    assert.ok(!markup.includes('…'));
    assert.ok(markup.includes('Show more'));
    assert.ok(markup.includes('aria-label="Copy code"'));
});

test('a completed code block keeps the ellipsis when later prose is hidden', () => {
    const markup = renderBody(
        [block('echo ready'), { type: 'text', text: '\nMore explanation' }],
        [block('echo ready'), { type: 'text', text: '\n…' }],
    );
    assert.ok(!markup.includes('mask-b-from-'));
    assert.ok(markup.includes('echo ready'));
    assert.ok(markup.includes('…'));
    assert.ok(markup.includes('Show more'));
});

test('a complete body shows all its code without an expansion control', () => {
    const markup = renderBody([block('echo before\necho after')], null);
    assert.ok(!markup.includes('mask-b-from-'));
    assert.ok(markup.includes('echo after'));
    assert.ok(!markup.includes('Show more'));
});

test('a folded feed shows its first image where the body placed it', () => {
    const markup = renderBody(
        [
            { type: 'text', text: 'Coffee ' },
            { type: 'image', index: 1, alt: 'First' },
            { type: 'text', text: ' and more' },
        ],
        [
            { type: 'text', text: 'Coffee ' },
            { type: 'image', index: 1, alt: 'First' },
            { type: 'text', text: ' and more…' },
        ],
        undefined,
        [{ id: 'first', url: '/images/first.webp', description: null }],
    );

    assert.ok(markup.includes('Coffee'));
    assert.ok(markup.includes('Show more'));
    assert.match(markup, /<figure/);
    assert.match(markup, /alt="First"/);
    assert.ok(markup.indexOf('Coffee') < markup.indexOf('<figure'));
});

test('a preview identical to the whole body has no expansion control', () => {
    const segment: BodySegment = { type: 'text', text: 'All of it' };
    const markup = renderBody([segment], [segment]);
    assert.ok(markup.includes('All of it'));
    assert.ok(!markup.includes('Show more'));
});

test('a preview whose remaining images are shown elsewhere has no expansion control', () => {
    const markup = renderBody(
        [
            { type: 'text', text: 'Just noticing some things:' },
            { type: 'image', index: 2, alt: 'Second' },
            { type: 'image', index: 1, alt: 'First' },
            { type: 'image', index: 3, alt: 'Third' },
        ],
        [
            { type: 'text', text: 'Just noticing some things:' },
            { type: 'image', index: 2, alt: 'Second' },
            { type: 'image', index: 1, alt: 'First' },
        ],
        undefined,
        [
            { id: 'second', url: '/images/second.webp', description: null },
            { id: 'first', url: '/images/first.webp', description: null },
            { id: 'third', url: '/images/third.webp', description: null },
        ],
        false,
    );

    assert.ok(markup.includes('Just noticing some things:'));
    assert.ok(!markup.includes('Show more'));
});

test('a faded image preview expands in place without an unnecessary control', () => {
    const markup = renderBody(
        [
            { type: 'text', text: 'Coffee ' },
            { type: 'image', index: 1, alt: 'First' },
            { type: 'image', index: 2, alt: 'Second' },
        ],
        [
            { type: 'text', text: 'Coffee ' },
            {
                type: 'image',
                index: 1,
                alt: 'First',
                visibleHeight: 80,
            },
        ],
        undefined,
        [
            {
                id: 'first',
                url: '/images/first.webp',
                description: null,
                width: 530,
                height: 600,
            },
            { id: 'second', url: '/images/second.webp', description: null },
        ],
        false,
    );

    assert.ok(markup.includes('data-image-crop'));
    assert.ok(markup.includes('data-image-scrim'));
    assert.ok(markup.includes('feed-image-scrim'));
    assert.ok(markup.includes('data-image-expand-surface'));
    assert.ok(markup.includes('alt="First"'));
    assert.ok(!markup.includes('View full image'));
    assert.ok(!markup.includes('<figcaption'));
    assert.ok(!markup.includes('alt="Second"'));
    assert.ok(!markup.includes('Show more'));
});

test('hidden image references and alt text do not count as hidden prose', () => {
    const preview: BodySegment[] = [
        { type: 'text', text: 'Look ' },
        { type: 'image', index: 1, alt: 'one' },
    ];
    const imagesOnly: BodySegment[] = [
        ...preview,
        { type: 'image', index: 2, alt: 'two' },
        { type: 'image', index: 3, alt: 'three' },
    ];

    assert.equal(hasHiddenProse(preview, imagesOnly), false);
    assert.equal(
        hasHiddenProse(preview, [
            ...imagesOnly,
            { type: 'text', text: 'after' },
        ]),
        true,
    );
});
